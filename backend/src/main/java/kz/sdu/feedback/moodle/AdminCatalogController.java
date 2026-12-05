package kz.sdu.feedback.moodle;

import java.io.IOException;
import java.net.http.HttpTimeoutException;
import java.security.Principal;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantLock;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/admin/catalog")
public class AdminCatalogController {
    private static final String SESSION_KEY = AdminCatalogController.class.getName() + ".preview";
    private final ReentrantLock operation = new ReentrantLock();
    private final AdminCatalogSource source;
    private final MoodleCatalogImportService importer;

    AdminCatalogController(AdminCatalogSource source, MoodleCatalogImportService importer) {
        this.source = source;
        this.importer = importer;
    }

    @PostMapping("/preview")
    public Preview preview(@RequestParam AdminCatalogSource.Source from, HttpSession session, Principal admin) {
        lock();
        try {
            session.removeAttribute(SESSION_KEY);
            var snapshot = source.load(from);
            var candidates = snapshot.candidates();
            var changes = importer.previewChanges(candidates);
            var preview = new Preview(UUID.randomUUID(), from, snapshot.asOf(), snapshot.pages(), snapshot.cards(),
                    snapshot.skippedCards(), candidates.reviews().size(), List.of(), changes);
            session.setAttribute(SESSION_KEY, new Pending(admin.getName(), preview, candidates,
                    Instant.now().plus(Duration.ofMinutes(15))));
            return preview;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Catalog check interrupted. Try again.");
        } catch (IOException | IllegalArgumentException invalid) {
            if (from == AdminCatalogSource.Source.LIVE
                    && (invalid instanceof HttpTimeoutException || invalid.getCause() instanceof HttpTimeoutException)) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                        "The connection to public SDU Moodle timed out. Try again when the site is reachable.");
            }
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, from == AdminCatalogSource.Source.CACHE
                    ? "A complete saved Fall 2026 catalog is unavailable. Check the cache directory or choose live Moodle."
                    : "Could not read the complete Fall 2026 catalog from Moodle. Try again or choose the saved snapshot.");
        } finally {
            operation.unlock();
        }
    }

    @PostMapping("/skip-conflicts/{previewId}")
    public Preview skipConflicts(@PathVariable UUID previewId, HttpSession session, Principal admin) {
        lock();
        try {
            var pending = requirePreview(previewId, session, admin);
            var previous = pending.preview();
            var codes = previous.changes().conflictingCourseCodes();
            if (codes.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This preview has no course conflicts to skip.");
            }
            var skipped = new TreeSet<>(previous.skippedCourseCodes());
            skipped.addAll(codes);
            var candidates = pending.candidates().withoutCourses(Set.copyOf(codes));
            int excluded = previous.excludedRelationships() + pending.candidates().offerings().size()
                    - candidates.offerings().size();
            var preview = new Preview(UUID.randomUUID(), previous.source(), previous.asOf(), previous.pages(),
                    previous.cards(), previous.skippedCards(), excluded, List.copyOf(skipped),
                    importer.previewChanges(candidates));
            session.setAttribute(SESSION_KEY, new Pending(admin.getName(), preview, candidates, pending.expiresAt()));
            return preview;
        } finally {
            operation.unlock();
        }
    }

    @PostMapping("/apply/{previewId}")
    public MoodleCatalogImportService.Changes apply(@PathVariable UUID previewId, HttpSession session, Principal admin) {
        lock();
        try {
            var pending = requirePreview(previewId, session, admin);
            if (!pending.preview().changes().summary().conflicts().isEmpty()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Resolve the catalog conflicts before applying changes.");
            }
            session.removeAttribute(SESSION_KEY);
            return importer.applyChanges(pending.candidates(), pending.preview().changes());
        } catch (MoodleCatalogImportService.StalePreview | org.springframework.dao.ConcurrencyFailureException stale) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The catalog changed. Check for updates again.");
        } finally {
            operation.unlock();
        }
    }

    private Pending requirePreview(UUID id, HttpSession session, Principal admin) {
        if (session.getAttribute(SESSION_KEY) instanceof Pending pending && pending.owner().equals(admin.getName())
                && pending.preview().id().equals(id) && Instant.now().isBefore(pending.expiresAt())) {
            return pending;
        }
        throw new ResponseStatusException(HttpStatus.CONFLICT, "This preview is no longer available. Check for updates again.");
    }

    private void lock() {
        if (!operation.tryLock()) throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Another catalog operation is in progress. Try again when it finishes.");
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> rejected(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(Map.of("message", error.getReason()));
    }

    public record Preview(UUID id, AdminCatalogSource.Source source, String asOf, int pages, int cards,
                          int skippedCards, int excludedRelationships, List<String> skippedCourseCodes,
                          MoodleCatalogImportService.Changes changes) { }

    private record Pending(String owner, Preview preview, MoodleImportMapper.Result candidates, Instant expiresAt) { }
}
