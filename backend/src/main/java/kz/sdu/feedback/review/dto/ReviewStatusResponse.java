package kz.sdu.feedback.review.dto;

import java.time.Instant;
import java.util.List;
import kz.sdu.feedback.review.moderation.ModerationCategory;
import kz.sdu.feedback.review.entity.Review;
import kz.sdu.feedback.review.entity.ReviewStatus;

/** Owner-facing review details without author or schedule identifiers. */
public record ReviewStatusResponse(Long reviewId, ReviewStatus status, Instant submittedAt,
        Long courseOfferingId, String courseCode, String courseName, String teacherName,
        String academicTerm, int rating, Instant moderatedAt, List<ModerationReason> moderationReasons, String text,
        boolean retryModerationAvailable, long retryAfterSeconds, Instant publishedEditAvailableAt,
        int correctionAttemptsRemaining, Instant correctionsAvailableAt) {
    public record ModerationReason(ModerationCategory category, String message) { }
    public static ModerationReason reason(ModerationCategory category) {
        return new ModerationReason(category, category.message());
    }
    public static ReviewStatusResponse from(Review review) {
        var offering = review.getCourseOffering();
        var now = Instant.now();
        long wait = review.moderationRetryAfterSeconds(now);
        return new ReviewStatusResponse(review.getId(), review.getStatus(), review.getCreatedAt(),
                offering.getId(), offering.getCourse().getCode(), offering.getCourse().getName(),
                offering.getTeacher().getName(), review.getAcademicTerm(), review.getRating(), review.getModeratedAt(),
                review.getModerationCategories().stream().sorted()
                        .map(ReviewStatusResponse::reason).toList(),
                review.getText(),
                review.getStatus() == ReviewStatus.SUBMITTED && wait == 0, wait, review.publishedEditAvailableAt(now),
                review.correctionAttemptsRemaining(now), review.correctionsAvailableAt(now));
    }
}
