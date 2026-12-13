package kz.sdu.feedback.schedule.service;

import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import kz.sdu.feedback.offering.entity.CourseOffering;
import kz.sdu.feedback.offering.repository.CourseOfferingRepository;
import kz.sdu.feedback.schedule.entity.CatalogVerificationDecision;
import kz.sdu.feedback.schedule.entity.PendingCatalogVerification;
import kz.sdu.feedback.schedule.entity.ScheduleUpload;
import kz.sdu.feedback.schedule.entity.VerifiedCourse;
import kz.sdu.feedback.schedule.repository.CatalogVerificationDecisionRepository;
import kz.sdu.feedback.schedule.repository.PendingCatalogVerificationRepository;
import kz.sdu.feedback.schedule.repository.ScheduleUploadRepository;
import kz.sdu.feedback.schedule.repository.VerifiedCourseRepository;
import kz.sdu.feedback.user.entity.UserRole;
import kz.sdu.feedback.user.entity.User;
import kz.sdu.feedback.user.repository.UserRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AdminScheduleVerificationService {
    private final PendingCatalogVerificationRepository pending;
    private final ScheduleUploadRepository uploads;
    private final CourseOfferingRepository offerings;
    private final VerifiedCourseRepository verified;
    private final CatalogVerificationDecisionRepository decisions;
    private final UserRepository users;

    public AdminScheduleVerificationService(PendingCatalogVerificationRepository pending, ScheduleUploadRepository uploads,
            CourseOfferingRepository offerings, VerifiedCourseRepository verified,
            CatalogVerificationDecisionRepository decisions, UserRepository users) {
        this.pending = pending;
        this.uploads = uploads;
        this.offerings = offerings;
        this.verified = verified;
        this.decisions = decisions;
        this.users = users;
    }

    @Transactional(readOnly = true)
    public QueuePage list(int page) {
        if (page < 0 || page > Integer.MAX_VALUE / 25) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid queue page.");
        }
        var rows = pending.findQueue(ScheduleUpload.Status.VALID, PageRequest.of(page, 25));
        return new QueuePage(rows.getContent().stream().map(this::toItem).toList(), rows.hasNext());
    }

    @Transactional(readOnly = true)
    public List<OfferingOption> options(Long id) {
        var entry = requirePending(id).getSourceEntry();
        // Query the existing catalog; use the same normalization as student eligibility.
        return offerings.findAll().stream().filter(o -> VerifiedCourseService.compatible(entry, o))
                .sorted(Comparator.comparing(CourseOffering::getSemester).thenComparing(CourseOffering::getId))
                .map(o -> new OfferingOption(o.getId(), o.getTeacher().getId(), o.getTeacher().getDepartment(),
                        o.getCourse().getCode(), o.getCourse().getName(), o.getTeacher().getName(),
                        o.getSemester(), o.getSection(), o.getMoodleCourseId())).toList();
    }

    @Transactional
    public void decide(String authenticatedEmail, Long id, Long offeringId) {
        var admin = requireAdmin(authenticatedEmail);
        var uploadId = pending.findUploadId(id).orElseThrow(AdminScheduleVerificationService::stale);
        // Same lock as extraction and automatic reconciliation.
        lockValidUpload(uploadId);
        decideEntry(requirePending(id), offeringId, admin);
    }

    @Transactional(readOnly = true)
    public List<Long> matchingIds(Long id) {
        return matchingEntries(id).stream().map(PendingCatalogVerificationRepository.MatchingEntry::getId).toList();
    }

    @Transactional
    public int rejectMatching(String authenticatedEmail, Long id, List<Long> expectedIds) {
        var admin = requireAdmin(authenticatedEmail);
        var matches = matchingEntries(id);
        var ids = matches.stream().map(PendingCatalogVerificationRepository.MatchingEntry::getId).toList();
        if (ids.size() < 2 || !ids.equals(expectedIds)) throw stale();
        // Lock uploads in the same order as automatic reconciliation.
        matches.stream().map(PendingCatalogVerificationRepository.MatchingEntry::getUploadId)
                .distinct().forEach(this::lockValidUpload);
        if (!matchingIds(id).equals(ids)) throw stale();
        ids.forEach(match -> decideEntry(requirePending(match), null, admin));
        return ids.size();
    }

    private List<PendingCatalogVerificationRepository.MatchingEntry> matchingEntries(Long id) {
        return pending.findMatching(requirePending(id).getSourceEntry().getId(), ScheduleUpload.Status.VALID);
    }

    private User requireAdmin(String authenticatedEmail) {
        return users.findByEmail(authenticatedEmail).filter(u -> u.isEmailVerified()
                && u.getRoles().contains(UserRole.ADMIN)).orElseThrow(() ->
                        new ResponseStatusException(HttpStatus.FORBIDDEN, "Administrator access is required."));
    }

    private void lockValidUpload(Long id) {
        var upload = uploads.findForExtraction(id).orElseThrow(AdminScheduleVerificationService::stale);
        if (upload.getStatus() != ScheduleUpload.Status.VALID) throw stale();
    }

    private void decideEntry(PendingCatalogVerification row, Long offeringId, User admin) {
        var entry = row.getSourceEntry();
        if (decisions.existsById(entry.getId())) throw stale();
        CourseOffering selected = null;
        if (offeringId != null) {
            selected = offerings.findById(offeringId).filter(o -> VerifiedCourseService.compatible(entry, o))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                            "Choose a catalog offering that matches this course and teacher."));
        }
        verified.findBySourceEntryId(entry.getId()).ifPresent(verified::delete);
        verified.flush();
        if (selected != null) verified.save(new VerifiedCourse(entry, selected));
        decisions.save(new CatalogVerificationDecision(entry, selected, admin));
        pending.delete(row);
    }

    private PendingCatalogVerification requirePending(Long id) {
        return pending.findById(id).filter(p -> p.getSourceEntry().getScheduleUpload().getStatus() == ScheduleUpload.Status.VALID)
                .orElseThrow(AdminScheduleVerificationService::stale);
    }

    private static ResponseStatusException stale() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "This entry is no longer pending. Refresh the queue.");
    }

    private QueueItem toItem(PendingCatalogVerification row) {
        var entry = row.getSourceEntry();
        return new QueueItem(row.getId(), entry.getCourseCode(), entry.getCourseName(), entry.getTeacherName(),
                entry.getAcademicTerm(), entry.getGroupSection(), row.getReason(), row.getCreatedAt());
    }

    public record QueueItem(Long id, String courseCode, String courseName, String teacherName, String academicTerm,
                            String groupSection, PendingCatalogVerification.Reason reason, Instant createdAt) {}
    public record QueuePage(List<QueueItem> items, boolean hasNext) {}
    public record OfferingOption(Long id, Long teacherId, String department, String courseCode, String courseName,
                                 String teacherName, String semester, String section, Long moodleCourseId) {}
}
