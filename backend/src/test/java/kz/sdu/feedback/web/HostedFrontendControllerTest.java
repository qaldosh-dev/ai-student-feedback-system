package kz.sdu.feedback.web;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.forwardedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class HostedFrontendControllerTest {
    private final MockMvc mvc =
            MockMvcBuilders.standaloneSetup(new HostedFrontendController()).build();

    @ParameterizedTest
    @ValueSource(strings = {
            "/register", "/verify-email", "/account-setup", "/teachers/1",
            "/courses/2", "/teachers/1/courses/2/feedback", "/student", "/student/reviews/3/status",
            "/teacher/analytics", "/admin/catalog"
    })
    void hostedPageRefreshLoadsTheFrontend(String path) throws Exception {
        mvc.perform(get(path)).andExpect(status().isOk()).andExpect(forwardedUrl("/index.html"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/student/home", "/api/teachers", "/assets/unknown.js"})
    void apiAndAssetPathsAreNotForwardedToReact(String path) throws Exception {
        mvc.perform(get(path)).andExpect(status().isNotFound());
    }
}
