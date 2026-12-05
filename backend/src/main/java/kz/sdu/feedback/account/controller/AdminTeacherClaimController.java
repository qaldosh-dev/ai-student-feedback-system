package kz.sdu.feedback.account.controller;

import com.fasterxml.jackson.annotation.JsonAnySetter;
import java.util.Map;
import kz.sdu.feedback.account.entity.TeacherClaim.Status;
import kz.sdu.feedback.account.service.TeacherClaimService;
import kz.sdu.feedback.account.service.TeacherClaimService.QueuePage;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/admin/teacher-claims")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class AdminTeacherClaimController {
    private final TeacherClaimService claims;

    public AdminTeacherClaimController(TeacherClaimService claims) {
        this.claims = claims;
    }

    public record Approval(String officialEmail) {
        @JsonAnySetter public void rejectExtra(String key, Object value) { throw new IllegalArgumentException("Unsupported field"); }
    }

    @GetMapping
    public ResponseEntity<QueuePage> pending(@RequestParam(defaultValue = "0") int page) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(claims.pending(page));
    }

    @PostMapping("/{id}/approve")
    public ResponseEntity<Void> approve(@PathVariable long id, @RequestBody Approval input, Authentication authentication) {
        claims.decide(authentication.getName(), id, Status.APPROVED, input.officialEmail());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/reject")
    public ResponseEntity<Void> reject(@PathVariable long id, Authentication authentication) {
        claims.decide(authentication.getName(), id, Status.REJECTED, null);
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, String>> rejected(ResponseStatusException exception) {
        return ResponseEntity.status(exception.getStatusCode()).body(Map.of("message", exception.getReason()));
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<Map<String, String>> conflictingLink() {
        return ResponseEntity.status(409).body(Map.of("message", "The account or teacher profile is already linked."));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<Map<String, String>> invalidRequest() {
        return ResponseEntity.badRequest().body(Map.of("message", "Invalid approval request."));
    }
}
