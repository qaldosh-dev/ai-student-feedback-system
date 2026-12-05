package kz.sdu.feedback.review.entity;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;
import kz.sdu.feedback.review.moderation.ModerationCategory;
import kz.sdu.feedback.user.entity.User;

/** One record per administrator decision, including later decisions after an edit. */
@Entity
@Table(name = "admin_review_decisions")
public class AdminReviewDecision {
    @Id @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "review_id", nullable = false, foreignKey = @ForeignKey(name = "fk_admin_review_decision_review"))
    private Review review;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "decided_by", nullable = false, foreignKey = @ForeignKey(name = "fk_admin_review_decision_admin"))
    private User decidedBy;

    // Keep the existing database column for reasons on negative decisions.
    @Enumerated(EnumType.STRING)
    @Column(name = "rejection_category", length = 40)
    private ModerationCategory reason;

    @Enumerated(EnumType.STRING)
    @Column(length = 32)
    private ReviewStatus resultingStatus;

    @Column(nullable = false)
    private Instant decidedAt;

    protected AdminReviewDecision() {}

    public AdminReviewDecision(Review review, User admin, ModerationCategory reason, Instant decidedAt) {
        this.review = review;
        this.decidedBy = admin;
        this.reason = reason;
        this.resultingStatus = review.getStatus();
        this.decidedAt = decidedAt;
    }

    public ModerationCategory getRejectionCategory() { return reason; }
}
