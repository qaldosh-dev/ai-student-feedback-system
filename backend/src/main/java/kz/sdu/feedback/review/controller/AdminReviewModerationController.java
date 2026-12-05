package kz.sdu.feedback.review.controller;

import java.security.Principal;
import java.util.Map;
import kz.sdu.feedback.review.entity.ReviewStatus;
import kz.sdu.feedback.review.moderation.ModerationCategory;
import kz.sdu.feedback.review.service.AdminReviewModerationService;
import kz.sdu.feedback.review.service.AdminReviewModerationService.QueuePage;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/admin")
public class AdminReviewModerationController {
    private final AdminReviewModerationService service;

    public AdminReviewModerationController(AdminReviewModerationService service) { this.service = service; }

    @GetMapping("/flagged-reviews")
    public ResponseEntity<QueuePage> queue(@RequestParam(defaultValue = "0") int page) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(service.queue(page));
    }

    @GetMapping("/reviews")
    public ResponseEntity<QueuePage> all(@RequestParam(defaultValue = "0") int page,
                                         @RequestParam(required = false) ReviewStatus status,
                                         @RequestParam(defaultValue = "") String course,
                                         @RequestParam(defaultValue = "") String teacher) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(service.all(page, status, course, teacher));
    }

    @PostMapping("/reviews/{id}/decision")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void decide(@PathVariable Long id, @RequestBody Decision request, Principal admin) {
        service.decide(admin.getName(), id, requireRevision(request.revision()), request.outcome(), request.category());
    }

    @PostMapping("/flagged-reviews/{id}/approve")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void approve(@PathVariable Long id, @RequestBody Approval request, Principal admin) {
        service.decide(admin.getName(), id, requireRevision(request.revision()), null);
    }

    @PostMapping("/flagged-reviews/{id}/reject")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reject(@PathVariable Long id, @RequestBody Rejection request, Principal admin) {
        if (request.category() == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select a rejection reason.");
        ModerationCategory category;
        try {
            category = ModerationCategory.valueOf(request.category());
        } catch (IllegalArgumentException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select a valid rejection reason.");
        }
        service.decide(admin.getName(), id, requireRevision(request.revision()), category);
    }

    private String requireRevision(String revision) {
        if (revision == null || revision.isBlank() || revision.length() > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Review version is missing or invalid.");
        }
        return revision;
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> rejected(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(Map.of("message", error.getReason()));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<Map<String, String>> invalidJson() {
        return ResponseEntity.badRequest().body(Map.of("message", "Invalid decision request or category."));
    }

    public record Approval(String revision) {}
    public record Rejection(String revision, String category) {}
    public record Decision(String revision, ReviewStatus outcome, ModerationCategory category) {}
}
