package kz.sdu.feedback.account.service;

import java.time.Instant;
import java.util.List;
import java.util.Locale;
import kz.sdu.feedback.account.entity.TeacherClaim;
import kz.sdu.feedback.account.entity.TeacherClaim.Status;
import kz.sdu.feedback.account.repository.TeacherClaimRepository;
import kz.sdu.feedback.review.repository.ReviewRepository;
import kz.sdu.feedback.teacher.repository.TeacherRepository;
import kz.sdu.feedback.user.entity.User;
import kz.sdu.feedback.user.entity.UserRole;
import kz.sdu.feedback.user.repository.UserRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class TeacherClaimService {
    private final UserRepository users;
    private final TeacherRepository teachers;
    private final TeacherClaimRepository claims;
    private final ReviewRepository reviews;

    public TeacherClaimService(UserRepository users, TeacherRepository teachers, TeacherClaimRepository claims, ReviewRepository reviews) {
        this.users = users;
        this.teachers = teachers;
        this.claims = claims;
        this.reviews = reviews;
    }

    public record ClaimStatus(long id, long teacherId, String teacherName, Status status) {
        static ClaimStatus from(TeacherClaim claim) {
            return new ClaimStatus(claim.getId(), claim.getTeacher().getId(), claim.getTeacher().getName(), claim.getStatus());
        }
    }

    public record PendingClaim(long id, long teacherId, String teacherName, String applicantEmail, Instant requestedAt) {
        static PendingClaim from(TeacherClaim claim) {
            return new PendingClaim(claim.getId(), claim.getTeacher().getId(), claim.getTeacher().getName(),
                    claim.getApplicant().getEmail(), claim.getRequestedAt());
        }
    }

    public record QueuePage(List<PendingClaim> items, boolean hasNext) {}

    @Transactional(readOnly = true)
    public ClaimStatus latest(String email) {
        var user = users.findByEmail(email).orElseThrow(() -> failure(HttpStatus.UNAUTHORIZED, "Sign in required."));
        requireRoleSetupAccount(user);
        return claims.findFirstByApplicantIdOrderByIdDesc(user.getId()).map(ClaimStatus::from).orElse(null);
    }

    @Transactional
    public ClaimStatus request(String email, Long teacherId) {
        var user = users.findByEmailForUpdate(email).orElseThrow(() -> failure(HttpStatus.UNAUTHORIZED, "Sign in required."));
        requireRoleSetupAccount(user);
        if (!user.isEmailVerified()) {
            throw failure(HttpStatus.FORBIDDEN, "Verify your email before requesting a teacher profile.");
        }
        if (teacherId == null || teacherId <= 0) {
            throw failure(HttpStatus.BAD_REQUEST, "Select an existing teacher profile.");
        }
        var existing = claims.findFirstByApplicantIdOrderByIdDesc(user.getId()).orElse(null);
        if (existing != null && existing.getStatus() == Status.PENDING) {
            if (existing.getTeacher().getId().equals(teacherId)) return ClaimStatus.from(existing);
            throw failure(HttpStatus.CONFLICT, "You already have a teacher profile request awaiting review.");
        }
        if (user.getLinkedTeacher() != null) {
            if (existing != null && existing.getStatus() == Status.APPROVED && existing.getTeacher().getId().equals(teacherId)) {
                return ClaimStatus.from(existing);
            }
            throw failure(HttpStatus.CONFLICT, "Your account already has a linked teacher profile.");
        }
        var teacher = teachers.findById(teacherId).orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "Teacher profile not found."));
        if (users.existsByLinkedTeacherId(teacherId)) {
            throw failure(HttpStatus.CONFLICT, "This teacher profile has already been claimed.");
        }
        return ClaimStatus.from(claims.save(new TeacherClaim(user, teacher)));
    }

    @Transactional(readOnly = true)
    public QueuePage pending(int page) {
        if (page < 0 || page > 100_000) throw failure(HttpStatus.BAD_REQUEST, "Invalid page.");
        var slice = claims.findByStatusOrderByIdAsc(Status.PENDING, PageRequest.of(page, 20));
        return new QueuePage(slice.map(PendingClaim::from).getContent(), slice.hasNext());
    }

    @Transactional
    public void decide(String adminEmail, long id, Status decision, String officialEmail) {
        var admin = users.findByEmail(adminEmail).filter(user -> user.getRoles().contains(UserRole.ADMIN))
                .orElseThrow(() -> failure(HttpStatus.FORBIDDEN, "Administrator access required."));
        String applicantEmail = claims.findApplicantEmail(id)
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "Request not found."));
        if (admin.getEmail().equals(applicantEmail)) {
            throw failure(HttpStatus.FORBIDDEN, "Another administrator must review your request.");
        }

        // Serialize requests and decisions for this applicant before checking the current claim.
        var applicant = users.findByEmailForUpdate(applicantEmail)
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "Applicant not found."));
        var claim = claims.findById(id)
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "Request not found."));
        if (claim.getStatus() != Status.PENDING) {
            throw failure(HttpStatus.CONFLICT, "This request has already been decided.");
        }
        if (decision == Status.APPROVED) {
            requireRoleSetupAccount(applicant);
            if (!applicant.isEmailVerified() || officialEmail == null || officialEmail.length() > 254
                    || !applicant.getEmail().equals(officialEmail.strip().toLowerCase(Locale.ROOT))) {
                throw failure(HttpStatus.BAD_REQUEST, "The independently verified email must match the applicant's confirmed email.");
            }
            var teacher = teachers.findByIdForUpdate(claim.getTeacher().getId())
                    .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "Teacher profile not found."));
            if (applicant.getLinkedTeacher() != null || users.existsByLinkedTeacherId(teacher.getId())) {
                throw failure(HttpStatus.CONFLICT, "The account or teacher profile is already linked.");
            }
            applicant.claimTeacher(teacher);
            var decidedAt = Instant.now();
            // Lock existing reviews before committing the link, including reviews currently being moderated.
            reviews.findByAuthorAndTeacherForUpdate(applicant.getId(), teacher.getId())
                    .forEach(review -> review.rejectSelfReview(decidedAt));
        }
        claim.decide(admin, decision);
    }

    private static void requireRoleSetupAccount(User user) {
        if (user.getRoles().contains(UserRole.ADMIN)) {
            throw failure(HttpStatus.FORBIDDEN, "Administrator accounts do not use self-service role setup.");
        }
    }

    private static ResponseStatusException failure(HttpStatus status, String message) {
        return new ResponseStatusException(status, message);
    }
}
