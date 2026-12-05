package kz.sdu.feedback.moodle;

import java.security.Principal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/admin/catalog")
public class AdminCatalogController {
    private final AdminCatalogService catalog;

    AdminCatalogController(AdminCatalogService catalog) { this.catalog = catalog; }

    @PostMapping("/preview")
    @ResponseStatus(HttpStatus.ACCEPTED)
    AdminCatalogService.State start(@RequestParam AdminCatalogSource.Source from, Principal admin) {
        return catalog.start(from, admin.getName());
    }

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
    List<AdminCatalogService.HistoryEntry> history() { return catalog.history(); }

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
}
