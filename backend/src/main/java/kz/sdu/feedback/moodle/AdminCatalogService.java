package kz.sdu.feedback.moodle;

import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import org.slf4j.LoggerFactory;
import org.springframework.dao.ConcurrencyFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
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
    private final CatalogTerms terms;
    private final TestCatalogRepository demo;
    private final ObjectMapper json;
    private final TransactionTemplate transaction;
    private final ExecutorService worker = Executors.newSingleThreadExecutor(Thread.ofVirtual().name("moodle-catalog").factory());

    AdminCatalogService(MoodleCatalogJobs jobs, AdminCatalogSource source, MoodleCatalogImportService importer,
                        ObjectMapper json, PlatformTransactionManager manager, CatalogTerms terms, TestCatalogRepository demo) {
        this.demo = demo;
        this.jobs = jobs;
        this.source = source;
        this.importer = importer;
        this.json = json;
        this.terms = terms;
        transaction = new TransactionTemplate(manager);
        transaction.setIsolationLevel(TransactionDefinition.ISOLATION_SERIALIZABLE);
    }

    State start(AdminCatalogSource.Source from, String owner, String academicTerm) {
        var term = terms.forCheck(academicTerm);
        if (from != AdminCatalogSource.Source.LIVE && !CatalogTerms.LEGACY_TERM.equals(term.academicTerm)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The saved Moodle snapshot is for Fall 2026 only.");
        }
        MoodleCatalogJob job;
        try {
            job = transaction.execute(status -> {
                var now = Instant.now();
                jobs.findFirstByOrderByStartedAtDesc().ifPresent(previous -> {
                    if (previous.status == RUNNING) {
                        if (!overdue(previous.status, previous.startedAt, now)) throw conflict("A Moodle check is already in progress.");
                        previous.fail(interruptionMessage(previous.source), now);
                        jobs.saveAndFlush(previous);
                    }
                });
                if (from != AdminCatalogSource.Source.SAVE) {
                    latestCheck().filter(previous -> previous.status == READY).ifPresent(previous -> {
                        previous.status = SUPERSEDED;
                        previous.candidatesJson = null;
                        jobs.saveAndFlush(previous);
                    });
                }
                return jobs.saveAndFlush(new MoodleCatalogJob(owner, from, now, term.academicTerm));
            });
        } catch (ConcurrencyFailureException | DataIntegrityViolationException race) {
            throw conflict("Another catalog operation is in progress. Try again when it finishes.");
        }
        worker.execute(() -> check(job.id, from, term));
        return new State(job.id, job.source, RUNNING, null, null, term.academicTerm, null, null);
    }

    private void check(UUID id, AdminCatalogSource.Source from, CatalogTerm term) {
        try {
            if (from == AdminCatalogSource.Source.SAVE) {
                saveSnapshot(id, source.load(AdminCatalogSource.Source.LIVE));
                return;
            }
            var snapshot = from == AdminCatalogSource.Source.CACHE ? loadSavedSnapshot()
                    : CatalogTerms.LEGACY_TERM.equals(term.academicTerm) ? source.load(from) : source.load(from, term);
            var candidates = snapshot.candidates();
            var preview = new Preview(UUID.randomUUID(), from, snapshot.asOf(), snapshot.pages(), snapshot.cards(),
                    snapshot.skippedCards(), candidates.reviews().size(), List.of(), changes(term.academicTerm, candidates),
                    term.academicTerm, snapshot.skippedReasons());
            completeCheck(id, job -> {
                savePreview(job, preview, candidates);
                job.ready(Instant.now());
            });
        } catch (InterruptedException interrupted) {
            completeCheck(id, job -> job.fail(interruptionMessage(from), Instant.now()));
            Thread.currentThread().interrupt();
        } catch (IOException | IllegalArgumentException invalid) {
            String message = from == AdminCatalogSource.Source.CACHE
                    ? "A complete saved Fall 2026 catalog is unavailable. Choose live Moodle or configure a saved snapshot."
                    : "Could not read the complete Moodle catalog for " + term.scheduleTerm() + ". Check again later.";
            if (invalid instanceof AdminCatalogSource.TermCategoryUnavailable) {
                message = invalid.getMessage();
            } else if (from == AdminCatalogSource.Source.LIVE
                    && (invalid instanceof HttpTimeoutException || invalid.getCause() instanceof HttpTimeoutException)) {
                message = "The connection to public SDU Moodle timed out. Try again when the site is reachable.";
            }
            String failure = from == AdminCatalogSource.Source.SAVE
                    ? message + " Any previously saved snapshot is still available." : message;
            completeCheck(id, job -> job.fail(failure, Instant.now()));
        } catch (RuntimeException error) {
            log.error("Moodle catalog check failed", error);
            String message = from == AdminCatalogSource.Source.SAVE
                    ? "Could not save the Moodle snapshot. Any previously saved snapshot is still available."
                    : "The Moodle check could not finish. Try again.";
            completeCheck(id, job -> job.fail(message, Instant.now()));
        }
    }

    private void saveSnapshot(UUID id, AdminCatalogSource.Snapshot snapshot) {
        String payload = json.writeValueAsString(snapshot);
        completeCheck(id, job -> {
            latestSavedSnapshot().ifPresent(previous -> previous.candidatesJson = null);
            job.candidatesJson = payload;
            job.snapshotPages = snapshot.pages();
            job.status = SAVED;
            job.activeSlot = null;
            job.finishedAt = Instant.now();
        });
    }

    private Optional<MoodleCatalogJob> latestSavedSnapshot() {
        return jobs.findFirstBySourceAndStatusAndCandidatesJsonIsNotNullOrderByStartedAtDesc(
                AdminCatalogSource.Source.SAVE, SAVED);
    }

    private AdminCatalogSource.Snapshot loadSavedSnapshot() throws IOException, InterruptedException {
        var saved = latestSavedSnapshot();
        if (saved.isEmpty()) return source.load(AdminCatalogSource.Source.CACHE);
        return json.readValue(saved.get().candidatesJson, AdminCatalogSource.Snapshot.class);
    }

    private void completeCheck(UUID id, Consumer<MoodleCatalogJob> complete) {
        transaction.executeWithoutResult(status -> jobs.findById(id).filter(job -> job.status == RUNNING).ifPresent(complete));
    }

    State state(String owner) {
        return jobs.findFirstByOrderByStartedAtDesc(MoodleCatalogJobs.Current.class).map(job -> {
            boolean interrupted = overdue(job.status(), job.startedAt(), Instant.now());
            return new State(job.id(), job.source(), interrupted ? FAILED : job.status(),
                    job.ownerEmail().equals(owner) ? job.previewId() : null,
                    interrupted ? interruptionMessage(job.source()) : job.failureMessage(), job.academicTerm(),
                    job.finishedAt(), job.snapshotPages());
        }).orElse(null);
    }

    private static String interruptionMessage(AdminCatalogSource.Source source) {
        return source == AdminCatalogSource.Source.SAVE
                ? "Saving the Moodle snapshot was interrupted. Any previously saved snapshot is still available."
                : INTERRUPTED;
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
                        previous.cards(), previous.skippedCards(), excluded, List.copyOf(skipped), changes(job.academicTerm, candidates),
                        job.academicTerm, previous.skippedReasons());
                if (job.originalPreviewJson == null) job.originalPreviewJson = job.previewJson;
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
                var candidates = readCandidates(job);
                if (candidates.offerings().isEmpty()) throw conflict("There are no eligible Moodle offerings for this term.");
                var result = preview.changes();
                if (CatalogTerms.DEMO_TERM.equals(job.academicTerm)) {
                    if (!importer.previewTestCopy(candidates).equals(result)
                            || candidates.offerings().stream().anyMatch(o -> !CatalogTerms.DEMO_TERM.equals(o.semester()))) {
                        throw conflict("Check the test semester again before applying.");
                    }
                    var copy = demo.findById(TestCatalog.ID).orElseGet(TestCatalog::new);
                    copy.offeringsJson = json.writeValueAsString(candidates.offerings().stream()
                            .map(o -> new TestCatalog.Row(o.teacher().moodleTeacherId(), o.teacher().name(),
                                    o.course().code(), o.course().name())).distinct().toList());
                    demo.saveAndFlush(copy);
                } else {
                    result = importer.applyChanges(candidates, result);
                    terms.markImported(job.academicTerm);
                }
                job.status = APPLIED;
                job.finishedAt = Instant.now();
                job.candidatesJson = null;
                return result;
            });
        } catch (MoodleCatalogImportService.StalePreview | ConcurrencyFailureException stale) {
            String message = "The catalog changed while applying this preview. Check for updates again.";
            recordApplyFailure(previewId, owner, message);
            throw conflict(message);
        } catch (ResponseStatusException rejected) {
            throw rejected;
        } catch (RuntimeException failure) {
            log.error("Applying Moodle catalog changes failed", failure);
            String message = "Could not apply this preview. Check for updates again.";
            recordApplyFailure(previewId, owner, message);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, message);
        }
    }

    private MoodleCatalogImportService.Changes changes(String term, MoodleImportMapper.Result candidates) {
        return CatalogTerms.DEMO_TERM.equals(term) ? importer.previewTestCopy(candidates) : importer.previewChanges(candidates);
    }

    void resetTestSemester() {
        transaction.executeWithoutResult(status -> {
            latestCheck().filter(job -> CatalogTerms.DEMO_TERM.equals(job.academicTerm)).ifPresent(job -> {
                if (job.status == RUNNING) {
                    if (!overdue(job.status, job.startedAt, Instant.now())) throw conflict("Wait for the current check to finish.");
                    job.fail(INTERRUPTED, Instant.now());
                }
                if (job.status == READY) {
                    job.status = SUPERSEDED;
                    job.candidatesJson = null;
                    job.previewId = null;
                }
            });
            demo.deleteById(TestCatalog.ID);
        });
    }

    private void recordApplyFailure(UUID previewId, String owner, String message) {
        try {
            transaction.executeWithoutResult(status -> latestCheck()
                    .filter(job -> job.status == READY && owner.equals(job.ownerEmail) && previewId.equals(job.previewId))
                    .ifPresent(job -> {
                        job.fail(message, Instant.now());
                        job.candidatesJson = null;
                    }));
        } catch (RuntimeException failure) {
            log.warn("Could not update Moodle history after an apply failure", failure);
        }
    }

    HistoryPage history(int page) {
        if (page < 0 || page > Integer.MAX_VALUE / 20) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid history page.");
        }
        var entries = jobs.findAllByOrderByStartedAtDescIdDesc(PageRequest.of(page, 20), MoodleCatalogJobs.HistoryRow.class);
        return new HistoryPage(entries.stream().map(this::historyEntry).toList(), entries.hasNext());
    }

    HistoryDetail historyDetail(UUID jobId) {
        var job = jobs.findById(jobId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Catalog check not found."));
        var preview = readPreview(job);
        var original = job.originalPreviewJson == null ? null : json.readValue(job.originalPreviewJson, Preview.class);
        var row = new MoodleCatalogJobs.HistoryRow(job.id, job.source, job.status, job.startedAt, job.finishedAt,
                job.summaryJson, job.failureMessage, job.academicTerm);
        return new HistoryDetail(historyEntry(row), preview, original);
    }

    private HistoryEntry historyEntry(MoodleCatalogJobs.HistoryRow row) {
        boolean interrupted = overdue(row.status(), row.startedAt(), Instant.now());
        var summary = row.summaryJson() == null ? null : json.readValue(row.summaryJson(), MoodleCatalogImportService.Summary.class);
        return new HistoryEntry(row.id(), row.source(), interrupted ? FAILED : row.status(), row.startedAt(),
                interrupted ? row.startedAt().plus(CHECK_LIMIT) : row.finishedAt(), summary,
                interrupted ? interruptionMessage(row.source()) : row.failureMessage(), row.academicTerm());
    }

    private Optional<MoodleCatalogJob> latestCheck() {
        return jobs.findFirstBySourceNotOrderByStartedAtDesc(AdminCatalogSource.Source.SAVE);
    }

    private MoodleCatalogJob requireLatest(UUID id, String owner, boolean allowApplied) {
        return latestCheck()
                .filter(job -> (job.status == READY || allowApplied && job.status == APPLIED)
                        && job.ownerEmail.equals(owner) && id.equals(job.previewId))
                .orElseThrow(() -> conflict("Only the latest preview can be opened or applied by the admin who started it."));
    }

    private void savePreview(MoodleCatalogJob job, Preview preview, MoodleImportMapper.Result candidates) {
        job.previewId = preview.id();
        job.previewJson = json.writeValueAsString(preview);
        job.summaryJson = json.writeValueAsString(preview.changes().summary());
        job.candidatesJson = json.writeValueAsString(candidates);
    }

    private Preview readPreview(MoodleCatalogJob job) { return job.previewJson == null ? null : json.readValue(job.previewJson, Preview.class); }
    private MoodleImportMapper.Result readCandidates(MoodleCatalogJob job) {
        return json.readValue(job.candidatesJson, MoodleImportMapper.Result.class);
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    @PreDestroy void stop() { worker.shutdownNow(); }

    record State(UUID id, AdminCatalogSource.Source source, MoodleCatalogJob.Status status, UUID previewId,
                 String message, String academicTerm, Instant finishedAt, Integer snapshotPages) { }
    record Preview(UUID id, AdminCatalogSource.Source source, String asOf, int pages, int cards, int skippedCards,
                   int excludedRelationships, List<String> skippedCourseCodes, MoodleCatalogImportService.Changes changes,
                   String academicTerm, List<String> skippedReasons) {
        Preview { skippedReasons = skippedReasons == null ? List.of() : List.copyOf(skippedReasons); }
    }
    record HistoryEntry(UUID id, AdminCatalogSource.Source source, MoodleCatalogJob.Status status, Instant startedAt,
                        Instant finishedAt, MoodleCatalogImportService.Summary summary, String message, String academicTerm) { }
    record HistoryPage(List<HistoryEntry> entries, boolean hasNext) { }
    record HistoryDetail(HistoryEntry entry, Preview preview, Preview originalPreview) { }
}
