package kz.sdu.feedback.moodle;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

interface MoodleCatalogJobs extends JpaRepository<MoodleCatalogJob, UUID> {
    Optional<MoodleCatalogJob> findFirstByOrderByStartedAtDesc();
    <T> Optional<T> findFirstByOrderByStartedAtDesc(Class<T> projection);
    List<MoodleCatalogJob> findTop20ByStatusInOrderByFinishedAtDesc(Collection<MoodleCatalogJob.Status> statuses);

    record Current(UUID id, String ownerEmail, String academicTerm, AdminCatalogSource.Source source, MoodleCatalogJob.Status status,
                   java.time.Instant startedAt, UUID previewId, String failureMessage) { }
}
