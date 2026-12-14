package kz.sdu.feedback.moodle;

import java.security.Principal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.ConcurrencyFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/admin/catalog")
public class AdminCatalogController {
    private final AdminCatalogService catalog;
    private final CatalogTerms terms;

    AdminCatalogController(AdminCatalogService catalog, CatalogTerms terms) { this.catalog = catalog; this.terms = terms; }

    @PostMapping("/preview")
    @ResponseStatus(HttpStatus.ACCEPTED)
    AdminCatalogService.State start(@RequestParam AdminCatalogSource.Source from,
                                    @RequestParam(required = false) String term, Principal admin) {
        return catalog.start(from, admin.getName(), term);
    }

    @GetMapping("/terms") List<CatalogTerms.Term> terms() { return terms.list(false); }

    @PostMapping("/terms")
    @ResponseStatus(HttpStatus.CREATED)
    CatalogTerms.Term createTerm(@RequestParam int startYear, @RequestParam int termNumber) {
        return terms.create(startYear, termNumber);
    }

    @PostMapping("/terms/activate")
    CatalogTerms.Term activateTerm(@RequestParam String term) { return terms.activate(term); }

    @PostMapping("/terms/reset-test")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void resetTestSemester() { catalog.resetTestSemester(); }


    @GetMapping("/state")
    ResponseEntity<AdminCatalogService.State> state(Principal admin) {
        var state = catalog.state(admin.getName());
        return state == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(state);
    }

    @GetMapping("/preview/{previewId}")
    AdminCatalogService.Preview preview(@PathVariable UUID previewId, Principal admin) {
        return catalog.preview(previewId, admin.getName());
    }

    @GetMapping("/history")
    AdminCatalogService.HistoryPage history(@RequestParam(defaultValue = "0") int page) { return catalog.history(page); }

    @GetMapping("/history/{jobId}")
    AdminCatalogService.HistoryDetail historyDetail(@PathVariable UUID jobId) { return catalog.historyDetail(jobId); }

    @PostMapping("/skip-conflicts/{previewId}")
    AdminCatalogService.Preview skipConflicts(@PathVariable UUID previewId, Principal admin) {
        return catalog.skipConflicts(previewId, admin.getName());
    }

    @PostMapping("/apply/{previewId}")
    MoodleCatalogImportService.Changes apply(@PathVariable UUID previewId, Principal admin) {
        return catalog.apply(previewId, admin.getName());
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> rejected(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(Map.of("message", error.getReason()));
    }

    @ExceptionHandler({ConcurrencyFailureException.class, DataIntegrityViolationException.class})
    ResponseEntity<Map<String, String>> concurrentEdit() {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message", "Catalog data changed concurrently. Refresh and try again."));
    }
}
