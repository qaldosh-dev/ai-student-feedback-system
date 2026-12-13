package kz.sdu.feedback.moodle;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "moodle_catalog_jobs")
class MoodleCatalogJob {
    enum Status { RUNNING, READY, APPLIED, FAILED, SUPERSEDED, SAVED }

    @Id UUID id;
    @Version Long version;
    @Column(nullable = false, length = 254) String ownerEmail;
    @Column(nullable = false, length = 40) String academicTerm;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16) AdminCatalogSource.Source source;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16) Status status;
    @Column(nullable = false) Instant startedAt;
    Instant finishedAt;
    Integer snapshotPages;
    @Column(unique = true) Integer activeSlot;
    UUID previewId;
    @Column(columnDefinition = "text") String previewJson;
    @Column(columnDefinition = "text") String originalPreviewJson;
    @Column(columnDefinition = "text") String summaryJson;
    @Column(columnDefinition = "text") String candidatesJson;
    @Column(columnDefinition = "text") String failureMessage;

    protected MoodleCatalogJob() { }

    MoodleCatalogJob(String ownerEmail, AdminCatalogSource.Source source, Instant startedAt, String academicTerm) {
        id = UUID.randomUUID();
        this.ownerEmail = ownerEmail;
        this.academicTerm = academicTerm;
        this.source = source;
        this.startedAt = startedAt;
        status = Status.RUNNING;
        activeSlot = 1;
    }

    void ready(Instant now) {
        status = Status.READY;
        activeSlot = null;
        finishedAt = now;
    }

    void fail(String message, Instant now) {
        status = Status.FAILED;
        activeSlot = null;
        failureMessage = message;
        finishedAt = now;
    }
}
