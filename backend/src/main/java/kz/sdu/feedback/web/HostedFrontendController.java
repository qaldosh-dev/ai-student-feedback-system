package kz.sdu.feedback.web;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
@Profile("hosted")
public class HostedFrontendController {
    @GetMapping({
            "/register", "/verify-email", "/account-setup",
            "/teachers/{*route}", "/courses/{*route}",
            "/student/{*route}", "/teacher/{*route}", "/admin/{*route}"
    })
    public String frontend() {
        return "forward:/index.html";
    }
}
