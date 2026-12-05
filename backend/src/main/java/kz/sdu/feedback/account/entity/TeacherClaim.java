package kz.sdu.feedback.account.entity;

import jakarta.persistence.*;
import java.time.Instant;
import kz.sdu.feedback.teacher.entity.Teacher;
import kz.sdu.feedback.user.entity.User;

@Entity
@Table(name = "teacher_claims", indexes = {
        @Index(name = "ix_teacher_claims_applicant", columnList = "applicant_id, id"),
        @Index(name = "ix_teacher_claims_queue", columnList = "status, id")
})
public class TeacherClaim {
    public enum Status { PENDING, APPROVED, REJECTED }

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "applicant_id", nullable = false, foreignKey = @ForeignKey(name = "fk_teacher_claim_applicant"))
    private User applicant;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "teacher_id", nullable = false, foreignKey = @ForeignKey(name = "fk_teacher_claim_teacher"))
    private Teacher teacher;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Status status = Status.PENDING;
    @Column(name = "requested_at", nullable = false)
    private Instant requestedAt = Instant.now();
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "decided_by", foreignKey = @ForeignKey(name = "fk_teacher_claim_admin"))
    private User decidedBy;
    @Column(name = "decided_at")
    private Instant decidedAt;

    protected TeacherClaim() {}

    public TeacherClaim(User applicant, Teacher teacher) {
        this.applicant = applicant;
        this.teacher = teacher;
    }

    public Long getId() { return id; }
    public User getApplicant() { return applicant; }
    public Teacher getTeacher() { return teacher; }
    public Status getStatus() { return status; }
    public Instant getRequestedAt() { return requestedAt; }

    public void decide(User admin, Status decision) {
        status = decision;
        decidedBy = admin;
        decidedAt = Instant.now();
    }
}
