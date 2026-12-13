package kz.sdu.feedback.moodle;

import java.util.Optional;
import java.util.UUID;
import java.time.Instant;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;

interface MoodleCatalogJobs extends JpaRepository<MoodleCatalogJob, UUID> {
    Optional<MoodleCatalogJob> findFirstByOrderByStartedAtDesc();
    Optional<MoodleCatalogJob> findFirstBySourceAndStatusAndCandidatesJsonIsNotNullOrderByStartedAtDesc(
            AdminCatalogSource.Source source, MoodleCatalogJob.Status status);
    Optional<MoodleCatalogJob> findFirstBySourceNotOrderByStartedAtDesc(AdminCatalogSource.Source source);
    <T> Optional<T> findFirstByOrderByStartedAtDesc(Class<T> projection);
    <T> Slice<T> findAllByOrderByStartedAtDescIdDesc(Pageable pageable, Class<T> projection);

    record Current(UUID id, String ownerEmail, String academicTerm, AdminCatalogSource.Source source, MoodleCatalogJob.Status status,
                   Instant startedAt, Instant finishedAt, UUID previewId, String failureMessage, Integer snapshotPages) { }
    record HistoryRow(UUID id, AdminCatalogSource.Source source, MoodleCatalogJob.Status status,
                      Instant startedAt, Instant finishedAt, String summaryJson, String failureMessage, String academicTerm) { }
}
