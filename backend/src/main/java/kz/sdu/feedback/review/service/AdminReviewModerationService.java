package kz.sdu.feedback.review.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import kz.sdu.feedback.review.dto.ReviewStatusResponse;
import kz.sdu.feedback.review.dto.ReviewStatusResponse.ModerationReason;
import kz.sdu.feedback.review.entity.AdminReviewDecision;
import kz.sdu.feedback.review.entity.Review;
import kz.sdu.feedback.review.entity.ReviewStatus;
import kz.sdu.feedback.review.moderation.ModerationCategory;
import kz.sdu.feedback.review.repository.AdminReviewDecisionRepository;
import kz.sdu.feedback.review.repository.ReviewRepository;
import kz.sdu.feedback.user.entity.UserRole;
import kz.sdu.feedback.user.repository.UserRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AdminReviewModerationService {
    private static final int PAGE_SIZE = 25;
    private static final Duration PENDING_GRACE = Duration.ofMinutes(1);
    private final ReviewRepository reviews;
    private final AdminReviewDecisionRepository decisions;
    private final UserRepository users;

    public AdminReviewModerationService(ReviewRepository reviews, AdminReviewDecisionRepository decisions, UserRepository users) {
        this.reviews = reviews;
        this.decisions = decisions;
        this.users = users;
    }

    @Transactional(readOnly = true)
    public QueuePage queue(int page) {
        return response(reviews.findModerationQueue(Instant.now().minus(PENDING_GRACE), pageRequest(page)));
    }

    @Transactional(readOnly = true)
    public QueuePage all(int page, ReviewStatus status, String course, String teacher) {
        return response(reviews.findAdminReviews(status, filter(course), filter(teacher), pageRequest(page)));
    }

    private PageRequest pageRequest(int page) {
        if (page < 0 || page > Integer.MAX_VALUE / PAGE_SIZE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid review page.");
        }
        return PageRequest.of(page, PAGE_SIZE);
    }

    private String filter(String value) {
        if (value.length() > 200) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Filter is too long.");
        return value.strip().toLowerCase(Locale.ROOT);
    }

    private QueuePage response(Slice<Review> slice) {
        return new QueuePage(slice.getContent().stream().map(FlaggedReview::from).toList(), slice.hasNext(),
                Arrays.stream(ModerationCategory.values()).filter(category -> category != ModerationCategory.SELF_REVIEW)
                        .map(ReviewStatusResponse::reason).toList());
    }

    @Transactional
    public void decide(String authenticatedEmail, Long reviewId, String expectedRevision, ModerationCategory rejection) {
        var outcome = rejection == null ? ReviewStatus.PUBLISHED : ReviewStatus.REJECTED;
        decide(authenticatedEmail, reviewId, expectedRevision, outcome, rejection, true);
    }

    @Transactional
    public void decide(String authenticatedEmail, Long reviewId, String revision, ReviewStatus outcome, ModerationCategory reason) {
        decide(authenticatedEmail, reviewId, revision, outcome, reason, false);
    }

    private void decide(String authenticatedEmail, Long reviewId, String expectedRevision, ReviewStatus outcome,
                        ModerationCategory reason, boolean flaggedOnly) {
        var admin = users.findByEmail(authenticatedEmail).filter(u -> u.isEmailVerified()
                && u.getRoles().contains(UserRole.ADMIN)).orElseThrow(() ->
                        new ResponseStatusException(HttpStatus.FORBIDDEN, "Administrator access is required."));
        var review = reviews.findForModerationUpdate(reviewId).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "Review not found."));
        if (review.isSelfReview()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A review of the author's own teaching cannot be published or reopened.");
        }
        if (outcome == null || outcome == ReviewStatus.SUBMITTED || reason == ModerationCategory.SELF_REVIEW
                || (outcome == ReviewStatus.PUBLISHED) != (reason == null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select a valid decision and provide a reason when required.");
        }
        if ((flaggedOnly && review.getStatus() != ReviewStatus.NEEDS_CORRECTION)
                || review.getStatus() == outcome || !revision(review).equals(expectedRevision)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This review changed. Refresh the list and check the latest version.");
        }
        var decidedAt = Instant.now();
        review.applyAdminDecision(outcome, reason, decidedAt);
        decisions.save(new AdminReviewDecision(review, admin, reason, decidedAt));
    }

    private static String revision(Review review) {
        // Two updates can share the same timestamp on a coarse clock.
        var snapshot = review.getId() + "\n" + review.getStatus() + "\n" + review.getModeratedAt() + "\n" + review.getLastModerationAttemptAt()
                + "\n" + review.getRating() + "\n" + review.getModerationCategories().stream().sorted().toList()
                + "\n" + review.getText();
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(snapshot.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 is required by Java.", impossible);
        }
    }

    public record QueuePage(List<FlaggedReview> items, boolean hasNext, List<ModerationReason> rejectionReasons) {}

    public record FlaggedReview(Long id, String revision, String courseCode, String courseName, String teacherName,
                                String academicTerm, int rating, String text, Instant submittedAt,
                                List<ModerationReason> flags, ReviewStatus status) {
        static FlaggedReview from(Review review) {
            var offering = review.getCourseOffering();
            return new FlaggedReview(review.getId(), AdminReviewModerationService.revision(review),
                    offering.getCourse().getCode(), offering.getCourse().getName(), offering.getTeacher().getName(),
                    review.getAcademicTerm(), review.getRating(), review.getText(), review.getCreatedAt(),
                    review.getModerationCategories().stream().sorted().map(ReviewStatusResponse::reason).toList(), review.getStatus());
        }
    }
}
