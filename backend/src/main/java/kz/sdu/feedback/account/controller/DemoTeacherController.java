package kz.sdu.feedback.account.controller;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.Map;
import java.util.List;
import kz.sdu.feedback.review.dto.TeacherFeedbackResponse;
import org.springframework.web.bind.annotation.GetMapping;
import java.util.Set;
import kz.sdu.feedback.review.service.TeacherDemo;
import kz.sdu.feedback.user.entity.User;
import kz.sdu.feedback.user.entity.UserRole;
import kz.sdu.feedback.user.repository.UserRepository;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class DemoTeacherController {
    private final UserRepository users;
    private final PasswordEncoder encoder;

    public DemoTeacherController(UserRepository users, PasswordEncoder encoder) {
        this.users = users;
        this.encoder = encoder;
    }

    @GetMapping("/api/demo/teacher-feedback")
    public List<TeacherFeedbackResponse> examples() {
        return TeacherDemo.examples();
    }

    @Transactional
    @PostMapping("/api/admin/demo-teacher/reset")
    public ResponseEntity<Map<String, String>> reset() {
        var demo = users.findByEmail(TeacherDemo.EMAIL).orElse(null);
        if (demo == null || demo.getLinkedTeacher() != null || !demo.getRoles().equals(Set.of(UserRole.TEACHER))) {
            return ResponseEntity.status(409).body(Map.of("message", "No isolated demo account found."));
        }
        String password = generatePassword();
        demo.changePasswordHash(encoder.encode(password));
        return credentials(password);
    }

    @Transactional
    @PostMapping("/api/admin/demo-teacher")
    public ResponseEntity<Map<String, String>> create() {
        if (users.findByEmail(TeacherDemo.EMAIL).isPresent()) {
            return ResponseEntity.status(409).body(Map.of("message", "The demo teacher already exists."));
        }
        String password = generatePassword();
        users.saveAndFlush(new User(TeacherDemo.EMAIL, encoder.encode(password), Set.of(UserRole.TEACHER), true, null));
        return credentials(password);
    }

    private String generatePassword() {
        byte[] random = new byte[15];
        new SecureRandom().nextBytes(random);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(random);
    }

    private ResponseEntity<Map<String, String>> credentials(String password) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Map.of("email", TeacherDemo.EMAIL, "password", password));
    }
}
