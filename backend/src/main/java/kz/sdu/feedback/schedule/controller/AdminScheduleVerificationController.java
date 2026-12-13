package kz.sdu.feedback.schedule.controller;

import java.security.Principal;
import java.util.List;
import java.util.Map;
import kz.sdu.feedback.schedule.service.AdminScheduleVerificationService;
import kz.sdu.feedback.schedule.service.AdminScheduleVerificationService.OfferingOption;
import kz.sdu.feedback.schedule.service.AdminScheduleVerificationService.QueuePage;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/admin/schedule-verifications")
public class AdminScheduleVerificationController {
    private final AdminScheduleVerificationService service;

    public AdminScheduleVerificationController(AdminScheduleVerificationService service) { this.service = service; }

    @GetMapping
    public QueuePage queue(@RequestParam(defaultValue = "0") int page) { return service.list(page); }

    @GetMapping("/{id}/offerings")
    public List<OfferingOption> offerings(@PathVariable Long id) { return service.options(id); }

    @PostMapping("/{id}/approve")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void approve(@PathVariable Long id, @RequestBody Approval request, Principal admin) {
        if (request.offeringId() == null || request.offeringId() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a catalog offering.");
        }
        service.decide(admin.getName(), id, request.offeringId());
    }

    @PostMapping("/{id}/reject")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reject(@PathVariable Long id, Principal admin) { service.decide(admin.getName(), id, null); }

    @GetMapping("/{id}/matching-entries")
    public List<Long> matchingEntries(@PathVariable Long id) { return service.matchingIds(id); }

    @PostMapping("/{id}/reject-matching")
    public Map<String, Integer> rejectMatching(@PathVariable Long id, @RequestBody BulkRejection request, Principal admin) {
        return Map.of("rejected", service.rejectMatching(admin.getName(), id, request.entryIds()));
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> rejected(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(Map.of("message", error.getReason()));
    }

    public record Approval(Long offeringId) {}
    public record BulkRejection(List<Long> entryIds) {}
}
