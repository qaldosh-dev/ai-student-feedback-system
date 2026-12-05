package kz.sdu.feedback.moodle;

import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.time.Instant;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import org.slf4j.LoggerFactory;
import org.springframework.dao.ConcurrencyFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;
import static kz.sdu.feedback.moodle.MoodleCatalogJob.Status.*;

@Service
class AdminCatalogService {
    private static final org.slf4j.Logger log = LoggerFactory.getLogger(AdminCatalogService.class);
    private static final Duration CHECK_LIMIT = Duration.ofMinutes(10);
    private static final String INTERRUPTED = "The Moodle check was interrupted. Check for updates again.";
    private final MoodleCatalogJobs jobs;
    private final AdminCatalogSource source;
    private final MoodleCatalogImportService importer;
    private final ObjectMapper json;
    private final TransactionTemplate transaction;
    private final ExecutorService worker = Executors.newSingleThreadExecutor(Thread.ofVirtual().name("moodle-catalog").factory());

    AdminCatalogService(MoodleCatalogJobs jobs, AdminCatalogSource source, MoodleCatalogImportService importer,
                        ObjectMapper json, PlatformTransactionManager manager) {
        this.jobs = jobs;
        this.source = source;
        this.importer = importer;
        this.json = json;
        transaction = new TransactionTemplate(manager);
        transaction.setIsolationLevel(TransactionDefinition.ISOLATION_SERIALIZABLE);
    }

    State start(AdminCatalogSource.Source from, String owner) {
        MoodleCatalogJob job;
        try {
            job = transaction.execute(status -> {
                var now = Instant.now();
                jobs.findFirstByOrderByStartedAtDesc().ifPresent(previous -> {
                    if (previous.status == RUNNING) {
                        if (!overdue(previous.status, previous.startedAt, now)) throw conflict("A Moodle check is already in progress.");
                        previous.fail(INTERRUPTED, now);
                        jobs.saveAndFlush(previous);
                    } else if (previous.status == READY) {
                        previous.status = SUPERSEDED;
                        previous.candidatesJson = null;
                        jobs.saveAndFlush(previous);
                    }
                });
                return jobs.saveAndFlush(new MoodleCatalogJob(owner, from, now));
            });
        } catch (ConcurrencyFailureException | DataIntegrityViolationException race) {
            throw conflict("Another catalog operation is in progress. Try again when it finishes.");
        }
        worker.execute(() -> check(job.id, from));
        return new State(job.id, job.source, RUNNING, null, null);
    }

    private void check(UUID id, AdminCatalogSource.Source from) {
        try {
            var snapshot = source.load(from);
            var candidates = snapshot.candidates();
            var preview = new Preview(UUID.randomUUID(), from, snapshot.asOf(), snapshot.pages(), snapshot.cards(),
                    snapshot.skippedCards(), candidates.reviews().size(), List.of(), importer.previewChanges(candidates));
            completeCheck(id, job -> {
                savePreview(job, preview, candidates);
                job.ready(Instant.now());
            });
        } catch (InterruptedException interrupted) {
            completeCheck(id, job -> job.fail(INTERRUPTED, Instant.now()));
            Thread.currentThread().interrupt();
        } catch (IOException | IllegalArgumentException invalid) {
            String message = from == AdminCatalogSource.Source.CACHE
                    ? "A complete saved Fall 2026 catalog is unavailable. Choose live Moodle or configure a saved snapshot."
                    : "Could not read the complete Fall 2026 catalog from Moodle. Try again.";
            if (from == AdminCatalogSource.Source.LIVE
                    && (invalid instanceof HttpTimeoutException || invalid.getCause() instanceof HttpTimeoutException)) {
                message = "The connection to public SDU Moodle timed out. Try again when the site is reachable.";
            }
            String failure = message;
            completeCheck(id, job -> job.fail(failure, Instant.now()));
        } catch (RuntimeException error) {
            log.error("Moodle catalog check failed", error);
            completeCheck(id, job -> job.fail("The Moodle check could not finish. Try again.", Instant.now()));
        }
    }

    private void completeCheck(UUID id, Consumer<MoodleCatalogJob> complete) {
        transaction.executeWithoutResult(status -> jobs.findById(id).filter(job -> job.status == RUNNING).ifPresent(complete));
    }

    State state(String owner) {
        return jobs.findFirstByOrderByStartedAtDesc(MoodleCatalogJobs.Current.class).map(job -> {
            boolean interrupted = overdue(job.status(), job.startedAt(), Instant.now());
            return new State(job.id(), job.source(), interrupted ? FAILED : job.status(),
                    job.ownerEmail().equals(owner) ? job.previewId() : null,
                    interrupted ? INTERRUPTED : job.failureMessage());
        }).orElse(null);
    }

    private static boolean overdue(MoodleCatalogJob.Status status, Instant startedAt, Instant now) {
        return status == RUNNING && !now.isBefore(startedAt.plus(CHECK_LIMIT));
    }

    Preview preview(UUID previewId, String owner) { return readPreview(requireLatest(previewId, owner, true)); }

    Preview skipConflicts(UUID previewId, String owner) {
        try {
            return transaction.execute(status -> {
                var job = requireLatest(previewId, owner, false);
                var previous = readPreview(job);
                var codes = previous.changes().conflictingCourseCodes();
                if (codes.isEmpty()) throw conflict("This preview has no course conflicts to skip.");
                var skipped = new TreeSet<>(previous.skippedCourseCodes());
                skipped.addAll(codes);
                var original = readCandidates(job);
                var candidates = original.withoutCourses(Set.copyOf(codes));
                int excluded = previous.excludedRelationships() + original.offerings().size() - candidates.offerings().size();
                var preview = new Preview(UUID.randomUUID(), previous.source(), previous.asOf(), previous.pages(),
                        previous.cards(), previous.skippedCards(), excluded, List.copyOf(skipped), importer.previewChanges(candidates));
                savePreview(job, preview, candidates);
                return preview;
            });
        } catch (ConcurrencyFailureException stale) {
            throw conflict("This preview changed. Refresh the catalog page.");
        }
    }

    MoodleCatalogImportService.Changes apply(UUID previewId, String owner) {
        try {
            return transaction.execute(status -> {
                var job = requireLatest(previewId, owner, false);
                var preview = readPreview(job);
                if (!preview.changes().summary().conflicts().isEmpty()) {
                    throw conflict("Resolve the catalog conflicts before applying changes.");
                }
                var result = importer.applyChanges(readCandidates(job), preview.changes());
                job.status = APPLIED;
                job.finishedAt = Instant.now();
                job.candidatesJson = null;
                return result;
            });
        } catch (MoodleCatalogImportService.StalePreview | ConcurrencyFailureException stale) {
            throw conflict("The catalog changed. Check for updates again.");
        }
    }

    List<HistoryEntry> history() {
        return jobs.findTop20ByStatusInOrderByFinishedAtDesc(EnumSet.of(APPLIED, SUPERSEDED, FAILED)).stream()
                .map(job -> new HistoryEntry(job.id, job.source, job.status, job.startedAt, job.finishedAt,
                        job.previewJson == null ? null : readPreview(job).changes().summary(), job.failureMessage)).toList();
    }

    private MoodleCatalogJob requireLatest(UUID id, String owner, boolean allowApplied) {
        return jobs.findFirstByOrderByStartedAtDesc()
                .filter(job -> (job.status == READY || allowApplied && job.status == APPLIED)
                        && job.ownerEmail.equals(owner) && id.equals(job.previewId))
                .orElseThrow(() -> conflict("Only the latest preview can be opened or applied by the admin who started it."));
    }

    private void savePreview(MoodleCatalogJob job, Preview preview, MoodleImportMapper.Result candidates) {
        job.previewId = preview.id();
        job.previewJson = json.writeValueAsString(preview);
        job.candidatesJson = json.writeValueAsString(candidates);
    }

    private Preview readPreview(MoodleCatalogJob job) { return json.readValue(job.previewJson, Preview.class); }
    private MoodleImportMapper.Result readCandidates(MoodleCatalogJob job) {
        return json.readValue(job.candidatesJson, MoodleImportMapper.Result.class);
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    @PreDestroy void stop() { worker.shutdownNow(); }

    record State(UUID id, AdminCatalogSource.Source source, MoodleCatalogJob.Status status, UUID previewId, String message) { }
    record Preview(UUID id, AdminCatalogSource.Source source, String asOf, int pages, int cards, int skippedCards,
                   int excludedRelationships, List<String> skippedCourseCodes, MoodleCatalogImportService.Changes changes) { }
    record HistoryEntry(UUID id, AdminCatalogSource.Source source, MoodleCatalogJob.Status status, Instant startedAt,
                        Instant finishedAt, MoodleCatalogImportService.Summary summary, String message) { }
}
