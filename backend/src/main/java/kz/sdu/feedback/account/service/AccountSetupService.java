package kz.sdu.feedback.account.service;

import kz.sdu.feedback.auth.dto.CurrentUser;
import kz.sdu.feedback.user.entity.User;
import kz.sdu.feedback.user.entity.UserRole;
import kz.sdu.feedback.user.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AccountSetupService {
    private final UserRepository users;


    public AccountSetupService(UserRepository users) {
        this.users = users;
    }

    @Transactional
    public CurrentUser selectStudent(String email) {
        var user = verifiedUserForUpdate(email);
        user.selectStudentRole();
        users.flush();
        return CurrentUser.from(user);
    }

    private User verifiedUserForUpdate(String email) {
        var user = users.findByEmailForUpdate(email).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in required."));
        if (!user.isEmailVerified()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Verify your email before completing account setup.");
        }
        if (user.getRoles().contains(UserRole.ADMIN)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Administrator accounts do not use self-service role setup.");
        }
        return user;
    }
}
