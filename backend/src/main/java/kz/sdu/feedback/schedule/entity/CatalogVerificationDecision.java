package kz.sdu.feedback.schedule.entity;

import jakarta.persistence.*;
import java.time.Instant;
import kz.sdu.feedback.offering.entity.CourseOffering;
import kz.sdu.feedback.user.entity.User;

@Entity
@Table(name = "catalog_verification_decisions")
public class CatalogVerificationDecision {
    @Id
    private Long sourceEntryId;

    @MapsId
    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "source_entry_id", foreignKey = @ForeignKey(name = "fk_catalog_decision_source"))
    private ExtractedScheduleEntry sourceEntry;

    // A rejected entry has no approved offering.
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "course_offering_id", foreignKey = @ForeignKey(name = "fk_catalog_decision_offering"))
    private CourseOffering courseOffering;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "decided_by", nullable = false, foreignKey = @ForeignKey(name = "fk_catalog_decision_admin"))
    private User decidedBy;

    @Column(nullable = false)
    private Instant decidedAt;

    protected CatalogVerificationDecision() {}

    public CatalogVerificationDecision(ExtractedScheduleEntry entry, CourseOffering offering, User admin) {
        sourceEntry = entry;
        courseOffering = offering;
        decidedBy = admin;
        decidedAt = Instant.now();
    }

    public Long getSourceEntryId() { return sourceEntryId; }
    public CourseOffering getCourseOffering() { return courseOffering; }
}
