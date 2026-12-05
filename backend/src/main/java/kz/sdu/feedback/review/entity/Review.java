package kz.sdu.feedback.review.entity;

import jakarta.persistence.*;
import java.time.Instant;
import java.time.Duration;
import java.util.HashSet;
import java.util.Set;
import kz.sdu.feedback.review.moderation.ModerationCategory;
import kz.sdu.feedback.review.moderation.ModerationResult;
import kz.sdu.feedback.user.entity.User;
import kz.sdu.feedback.offering.entity.CourseOffering;

@Entity
@Table(name = "reviews")
public class Review {
    private static final int MAX_FAILED_CORRECTIONS = 3;
    private static final Duration CORRECTION_LOCK = Duration.ofDays(7);
    private static final Duration PUBLISHED_EDIT_COOLDOWN = Duration.ofMinutes(1);
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "author_id", nullable = false)
    private User author;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "course_offering_id", nullable = false)
    private CourseOffering courseOffering;
    @Column(nullable = false)
    private String academicTerm;
    @Column(nullable = false)
    private int rating;
    @Column(nullable = false, length = 2000)
    private String text;
    @Column(nullable = false, updatable = false)
    private Instant createdAt;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    @org.hibernate.annotations.ColumnDefault("'SUBMITTED'")
    private ReviewStatus status = ReviewStatus.SUBMITTED;

    private Instant moderatedAt;
    @Column(name = "last_moderation_attempt_at")
    private Instant lastModerationAttemptAt;
    private Instant lastPublishedEditAt;
    @Column(nullable = false)
    @org.hibernate.annotations.ColumnDefault("0")
    private int failedCorrections;
    @Column(nullable = false)
    @org.hibernate.annotations.ColumnDefault("false")
    private boolean correctionAwaitingModeration;
    private Instant correctionsLockedUntil;
    @ElementCollection
    @org.hibernate.annotations.BatchSize(size = 25)
    @CollectionTable(name = "review_moderation_categories", joinColumns = @JoinColumn(name = "review_id"),
            uniqueConstraints = @UniqueConstraint(columnNames = {"review_id", "category"}))
    @Enumerated(EnumType.STRING)
    @Column(name = "category", nullable = false, length = 40)
    private Set<ModerationCategory> moderationCategories = new HashSet<>();

    protected Review() { }
    public Review(User author, CourseOffering offering, String academicTerm, int rating, String text) {
        this.author = author;
        this.courseOffering = offering;
        this.academicTerm = academicTerm;
        this.rating = rating;
        this.text = text;
        this.createdAt = Instant.now();
    }
    public Long getId() { return id; }
    public User getAuthor() { return author; }
    public CourseOffering getCourseOffering() { return courseOffering; }
    public String getAcademicTerm() { return academicTerm; }
    public int getRating() { return rating; }
    public String getText() { return text; }
    public Instant getCreatedAt() { return createdAt; }
    public ReviewStatus getStatus() { return status; }
    public Instant getModeratedAt() { return moderatedAt; }
    public Instant getLastModerationAttemptAt() { return lastModerationAttemptAt; }
    public long moderationRetryAfterSeconds(Instant now) {
        if (status != ReviewStatus.SUBMITTED || lastModerationAttemptAt == null) return 0;
        var remaining = java.time.Duration.between(now, lastModerationAttemptAt.plusSeconds(60));
        if (remaining.isNegative() || remaining.isZero()) return 0;
        return remaining.getSeconds() + (remaining.getNano() > 0 ? 1 : 0);
    }
    public Instant beginModerationAttempt() {
        if (status != ReviewStatus.SUBMITTED) throw new IllegalStateException("Review is not submitted.");
        // PostgreSQL timestamps have microsecond precision; the event token must round-trip exactly.
        lastModerationAttemptAt = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS);
        return lastModerationAttemptAt;
    }
    public Set<ModerationCategory> getModerationCategories() { return Set.copyOf(moderationCategories); }

    public Instant publishedEditAvailableAt(Instant now) {
        if (status != ReviewStatus.PUBLISHED || lastPublishedEditAt == null) return null;
        var availableAt = lastPublishedEditAt.plus(PUBLISHED_EDIT_COOLDOWN);
        return availableAt.isAfter(now) ? availableAt : null;
    }

    public int correctionAttemptsRemaining(Instant now) {
        if (correctionsLockedUntil != null && !correctionsLockedUntil.isAfter(now)) return MAX_FAILED_CORRECTIONS;
        return MAX_FAILED_CORRECTIONS - failedCorrections;
    }

    public Instant correctionsAvailableAt(Instant now) {
        return correctionsLockedUntil != null && correctionsLockedUntil.isAfter(now) ? correctionsLockedUntil : null;
    }

    public void submitCorrection(String correctedText) {
        submitCorrection(rating, correctedText);
    }

    public void submitCorrection(int correctedRating, String correctedText) {
        if (status != ReviewStatus.NEEDS_CORRECTION) throw new IllegalStateException("Review is not editable.");
        if (correctionsLockedUntil != null) {
            if (correctionsAvailableAt(Instant.now()) != null) throw new IllegalStateException("Correction limit reached.");
            resetCorrectionLimits();
        }
        correctionAwaitingModeration = true;
        rating = correctedRating;
        text = correctedText;
        resetModeration();
    }

    public void submitPublishedUpdate(int updatedRating, String updatedText) {
        if (status != ReviewStatus.PUBLISHED) throw new IllegalStateException("Review is not published.");
        lastPublishedEditAt = Instant.now();
        rating = updatedRating;
        text = updatedText;
        resetModeration();
    }

    public void editSubmitted(int updatedRating, String updatedText) {
        if (status != ReviewStatus.SUBMITTED) throw new IllegalStateException("Review is not awaiting moderation.");
        rating = updatedRating;
        text = updatedText;
    }

    private void resetModeration() {
        status = ReviewStatus.SUBMITTED;
        moderationCategories.clear();
        moderatedAt = null;
    }

    public void completeModeration(ModerationResult result) {
        if (status != ReviewStatus.SUBMITTED) return;
        if (isSelfReview()) {
            rejectSelfReview(Instant.now());
            return;
        }
        moderationCategories.clear();
        moderationCategories.addAll(result.categories());
        status = result.decision() == ModerationResult.Decision.ACCEPT
                ? ReviewStatus.PUBLISHED : ReviewStatus.NEEDS_CORRECTION;
        moderatedAt = Instant.now();
        recordModerationOutcome();
    }

    public boolean isSelfReview() {
        var linkedTeacher = author.getLinkedTeacher();
        return linkedTeacher != null && linkedTeacher.getId().equals(courseOffering.getTeacher().getId());
    }

    public void rejectSelfReview(Instant decidedAt) {
        status = ReviewStatus.REJECTED;
        moderationCategories.clear();
        moderationCategories.add(ModerationCategory.SELF_REVIEW);
        moderatedAt = decidedAt;
        lastModerationAttemptAt = null;
        resetCorrectionLimits();
    }

    public void applyAdminDecision(ReviewStatus outcome, ModerationCategory reason, Instant decidedAt) {
        if (outcome == null || outcome == ReviewStatus.SUBMITTED || outcome == status
                || (outcome == ReviewStatus.PUBLISHED) != (reason == null)) {
            throw new IllegalArgumentException("Invalid review decision.");
        }
        if (status == ReviewStatus.REJECTED) resetCorrectionLimits();
        moderationCategories.clear();
        if (reason != null) moderationCategories.add(reason);
        status = outcome;
        moderatedAt = decidedAt;
        recordModerationOutcome();
    }

    private void recordModerationOutcome() {
        if (status == ReviewStatus.PUBLISHED) {
            resetCorrectionLimits();
        } else if (status == ReviewStatus.NEEDS_CORRECTION && correctionAwaitingModeration) {
            failedCorrections++;
            if (failedCorrections == MAX_FAILED_CORRECTIONS) correctionsLockedUntil = moderatedAt.plus(CORRECTION_LOCK);
        }
        correctionAwaitingModeration = false;
    }

    private void resetCorrectionLimits() {
        failedCorrections = 0;
        correctionsLockedUntil = null;
        correctionAwaitingModeration = false;
    }
}
