package kz.sdu.feedback.review.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "teacher_analysis_snapshots")
public class TeacherAnalysisSnapshot {
    @Id
    @Column(length = 64)
    private String cacheKey;

    @Column(nullable = false, columnDefinition = "text")
    private String payload;

    protected TeacherAnalysisSnapshot() {}
}
