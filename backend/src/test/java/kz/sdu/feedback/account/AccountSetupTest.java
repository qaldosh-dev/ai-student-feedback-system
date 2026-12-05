package kz.sdu.feedback.account;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.*;
import kz.sdu.feedback.FeedbackApplication;
import kz.sdu.feedback.account.service.AccountSetupService;
import kz.sdu.feedback.account.service.TeacherClaimService;
import kz.sdu.feedback.account.entity.TeacherClaim.Status;
import kz.sdu.feedback.account.repository.TeacherClaimRepository;
import kz.sdu.feedback.auth.service.AccountDetailsService;
import kz.sdu.feedback.course.entity.Course;
import kz.sdu.feedback.course.repository.CourseRepository;
import kz.sdu.feedback.offering.entity.CourseOffering;
import kz.sdu.feedback.offering.repository.CourseOfferingRepository;
import kz.sdu.feedback.review.entity.Review;
import kz.sdu.feedback.review.entity.ReviewStatus;
import kz.sdu.feedback.review.moderation.ModerationCategory;
import kz.sdu.feedback.review.moderation.ModerationResult;
import kz.sdu.feedback.review.repository.ReviewRepository;
import kz.sdu.feedback.review.service.AdminReviewModerationService;
import kz.sdu.feedback.review.service.ReviewService;
import kz.sdu.feedback.teacher.entity.Teacher;
import kz.sdu.feedback.teacher.repository.TeacherRepository;
import kz.sdu.feedback.user.entity.User;
import kz.sdu.feedback.user.entity.UserRole;
import kz.sdu.feedback.user.repository.UserRepository;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(classes = FeedbackApplication.class, properties = {
        "spring.datasource.url=jdbc:h2:mem:account-setup;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.username=sa", "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop", "app.seed.enabled=false", "app.dev-accounts.enabled=false"
})
@AutoConfigureMockMvc
class AccountSetupTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired UserRepository users;
    @Autowired TeacherRepository teachers;
    @Autowired PasswordEncoder encoder;
    @Autowired AccountSetupService setup;
    @Autowired TeacherClaimService claims;
    @Autowired TeacherClaimRepository claimRecords;
    @Autowired AccountDetailsService accounts;
    @Autowired CourseRepository courses;
    @Autowired CourseOfferingRepository offerings;
    @Autowired ReviewRepository reviews;
    @Autowired ReviewService reviewService;
    @Autowired AdminReviewModerationService adminReviews;
    private static final String ADMIN = "admin@feedback.test";
    private static final String QUEUE = "/api/admin/teacher-claims";
    private final String password = UUID.randomUUID().toString();
    private Teacher first;
    private Teacher second;
    private static final String EMAIL = "verified@stu.sdu.edu.kz";
    private static final String OTHER = "other@sdu.edu.kz";

    @BeforeEach void fixtures() {
        claimRecords.deleteAll();
        reviews.deleteAll();
        offerings.deleteAll();
        courses.deleteAll();
        users.deleteAll();
        teachers.deleteAll();
        first = teachers.saveAndFlush(new Teacher("Test Teacher One", null));
        second = teachers.saveAndFlush(new Teacher("Test Teacher Two", null));
        users.saveAndFlush(new User(EMAIL, encoder.encode(password), Set.of(), true, null));
        users.saveAndFlush(new User(OTHER, encoder.encode(password), Set.of(), true, null));
        users.saveAndFlush(new User(ADMIN, encoder.encode(password), Set.of(UserRole.ADMIN), true, null));
        users.saveAndFlush(new User("unverified@sdu.edu.kz", encoder.encode(password), Set.of()));
    }

    @Test
    void approvalRemovesOnlyApplicantsOwnTeacherReviewsAndPreventsReopening() {
        setup.selectStudent(EMAIL);
        var applicant = users.findByEmail(EMAIL).orElseThrow();
        var otherStudent = users.findByEmail(OTHER).orElseThrow();
        var course = courses.save(new Course("ABC 100", "Sample course"));
        var ownOffering = offerings.save(new CourseOffering(first, course, "Fall 2026", null));
        var otherOffering = offerings.save(new CourseOffering(second, course, "Fall 2026", null));
        var accepted = new ModerationResult(ModerationResult.Decision.ACCEPT, Set.of());
        var oldReview = new Review(applicant, ownOffering, "2025-2026 1 term", 5, "Earlier feedback.");
        oldReview.completeModeration(accepted);
        var pending = new Review(applicant, ownOffering, "2026-2027 1 term", 4, "Still under review.");
        pending.beginModerationAttempt();
        var legitimateReview = new Review(applicant, otherOffering, "2026-2027 1 term", 4, "Another teacher taught me.");
        legitimateReview.completeModeration(accepted);
        var receivedReview = new Review(otherStudent, ownOffering, "2026-2027 1 term", 3, "Feedback about this course.");
        receivedReview.completeModeration(accepted);
        reviews.saveAllAndFlush(java.util.List.of(oldReview, pending, legitimateReview, receivedReview));

        long claim = claims.request(EMAIL, first.getId()).id();
        claims.decide(ADMIN, claim, Status.APPROVED, EMAIL);

        assertEquals(Set.of(UserRole.STUDENT, UserRole.TEACHER), accounts.currentUser(EMAIL).roles());
        for (var id : java.util.List.of(oldReview.getId(), pending.getId())) {
            var details = reviewService.status(EMAIL, id);
            assertEquals(ReviewStatus.REJECTED, details.status());
            assertEquals(ModerationCategory.SELF_REVIEW, details.moderationReasons().getFirst().category());
            assertFalse(details.retryModerationAvailable());
            assertNull(reviews.findById(id).orElseThrow().getLastModerationAttemptAt());
            assertEquals(403, assertThrows(ResponseStatusException.class,
                    () -> reviewService.retryModeration(EMAIL, id)).getStatusCode().value());
            assertEquals(409, assertThrows(ResponseStatusException.class,
                    () -> adminReviews.decide(ADMIN, id, "revision", ReviewStatus.PUBLISHED, null)).getStatusCode().value());
        }
        assertEquals(ReviewStatus.PUBLISHED, reviewService.status(EMAIL, legitimateReview.getId()).status());
        assertEquals(ReviewStatus.PUBLISHED, reviewService.status(OTHER, receivedReview.getId()).status());
        assertEquals(1, reviews.findPublishedForTeacher(first.getId()).size());
    }

    @ParameterizedTest @ValueSource(strings = {"/roles/student", "/teacher-claim"})
    void anonymousRequiresLoginWithValidCsrf(String path) throws Exception {
        mvc.perform(post("/api/account" + path).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{}")).andExpect(status().isUnauthorized());
    }

    @ParameterizedTest @ValueSource(strings = {"/roles/student", "/teacher-claim"})
    void csrfIsRequired(String path) throws Exception {
        mvc.perform(post("/api/account" + path).session(login()).contentType(MediaType.APPLICATION_JSON)
                .content("{}")).andExpect(status().isForbidden());
    }

    @ParameterizedTest @ValueSource(strings = {"/roles/student", "/teacher-claim"})
    void unverifiedPrincipalCannotMutate(String path) throws Exception {
        // Simulates a stale session: eligibility must be re-read from the database.
        var body = path.equals("/roles/student") ? Map.of() : Map.of("teacherId", first.getId());
        mvc.perform(post("/api/account" + path).with(user("unverified@sdu.edu.kz")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().isForbidden());
    }

    @Test void studentAddsOnlyStudentAndUpdatesSessionAndMeWithoutLogin() throws Exception {
        var session = login();
        for (String area : new String[]{"student", "teacher", "admin"}) area(session, area, 403);
        var result = postSetup(session, "/roles/student", Map.of(), 200);
        assertSafe(result);
        var body = json.readTree(result.getResponse().getContentAsString());
        assertEquals("STUDENT", body.get("roles").get(0).asString());
        assertEquals(1, body.get("roles").size());
        assertTrue(body.get("linkedTeacher").isNull());
        area(session, "student", 200); area(session, "teacher", 403); area(session, "admin", 403);
        mvc.perform(get("/api/auth/me").session(session)).andExpect(content().json(result.getResponse().getContentAsString()));
        postSetup(session, "/roles/student", Map.of(), 200);
        assertEquals(Set.of(UserRole.STUDENT), setup.selectStudent(EMAIL).roles());
    }

    @Test void pendingBlocksAccessAndOnlyApprovedAccountGetsTeacherAfterLogin() throws Exception {
        var session = login();
        postSetup(session, "/roles/student", Map.of(), 200);
        long id = requestClaim(session, first.getId());
        assertEquals(id, requestClaim(session, first.getId()));
        assertEquals(1, claimRecords.count());
        area(session, "teacher", 403);
        mvc.perform(get("/api/teacher/analytics").session(session)).andExpect(status().isForbidden());
        mvc.perform(get("/api/auth/me").session(session)).andExpect(jsonPath("$.roles[0]").value("STUDENT"))
                .andExpect(jsonPath("$.linkedTeacher").isEmpty());
        mvc.perform(get("/api/account/teacher-claim").with(user(OTHER))).andExpect(status().isNoContent());

        mvc.perform(get(QUEUE).session(session)).andExpect(status().isForbidden());
        mvc.perform(get(QUEUE)).andExpect(status().isUnauthorized());
        mvc.perform(get(QUEUE).with(user(ADMIN).roles("ADMIN")))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.items[0].applicantEmail").value(EMAIL))
                .andExpect(jsonPath("$.items[0].passwordHash").doesNotExist());
        decision(id, "approve", Map.of("officialEmail", EMAIL), session, 403);
        mvc.perform(post(QUEUE + "/" + id + "/approve").with(user(ADMIN).roles("ADMIN"))
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("officialEmail", EMAIL))))
                .andExpect(status().isForbidden());
        var adminSession = login(ADMIN);
        decision(id, "approve", Map.of("officialEmail", OTHER), adminSession, 400);
        decision(id, "approve", Map.of("officialEmail", EMAIL, "userId", 42), adminSession, 400);
        assertEquals(Status.PENDING, claims.latest(EMAIL).status());

        decision(id, "approve", Map.of("officialEmail", "  " + EMAIL.toUpperCase(java.util.Locale.ROOT) + "  "), adminSession, 204);
        decision(id, "reject", Map.of(), adminSession, 409);
        assertEquals(Status.APPROVED, claims.latest(EMAIL).status());
        area(session, "teacher", 403);
        mvc.perform(get("/api/auth/me").session(session)).andExpect(jsonPath("$.roles[0]").value("STUDENT"))
                .andExpect(jsonPath("$.linkedTeacher").isEmpty());
        var refreshed = login();
        area(refreshed, "teacher", 200); area(refreshed, "student", 200); area(refreshed, "admin", 403);
        mvc.perform(get("/api/auth/me").session(refreshed)).andExpect(jsonPath("$.linkedTeacher.id").value(first.getId()));
    }

    @Test void rejectionLeavesAccessBlockedAndAllowsNewRequest() throws Exception {
        var session = login();
        var adminSession = login(ADMIN);
        long id = requestClaim(session, first.getId());
        postSetup(session, "/teacher-claim", Map.of("teacherId", second.getId()), 409);
        decision(id, "reject", Map.of(), adminSession, 204);
        assertEquals(Status.REJECTED, claims.latest(EMAIL).status());
        area(login(), "teacher", 403);
        long newId = requestClaim(session, second.getId());
        assertNotEquals(id, newId);
        decision(id, "approve", Map.of("officialEmail", EMAIL), adminSession, 409);
        assertEquals(Status.PENDING, claims.latest(EMAIL).status());
    }

    @Test void cannotApproveOwnClaimOrRequestAnAlreadyLinkedTeacher() throws Exception {
        var adminSession = login(ADMIN);
        var legacyClaim = claimRecords.saveAndFlush(new kz.sdu.feedback.account.entity.TeacherClaim(
                users.findByEmail(ADMIN).orElseThrow(), first));
        decision(legacyClaim.getId(), "approve", Map.of("officialEmail", ADMIN), adminSession, 403);
        var other = claims.request(OTHER, second.getId());
        decision(other.id(), "approve", Map.of("officialEmail", OTHER), adminSession, 204);
        postSetup(login(), "/teacher-claim", Map.of("teacherId", second.getId()), 409);
        postSetup(login(OTHER), "/teacher-claim", Map.of("teacherId", first.getId()), 409);
    }

    @Test void administratorUsesAdminAreaAndCannotAddPersonalRolesBySelfService() throws Exception {
        var adminSession = login(ADMIN);
        postSetup(adminSession, "/roles/student", Map.of(), 403);
        postSetup(adminSession, "/teacher-claim", Map.of("teacherId", first.getId()), 403);
        mvc.perform(get("/api/account/teacher-claim").session(adminSession)).andExpect(status().isForbidden());
        area(adminSession, "admin", 200);
        assertEquals(Set.of(UserRole.ADMIN), accounts.currentUser(ADMIN).roles());
    }

    @Test void unknownTeacherLeavesRolesEmpty() throws Exception {
        var session = login();
        postSetup(session, "/teacher-claim", Map.of("teacherId", Long.MAX_VALUE), 404);
        mvc.perform(get("/api/auth/me").session(session)).andExpect(jsonPath("$.roles").isEmpty())
                .andExpect(jsonPath("$.linkedTeacher").isEmpty());
    }

    @ParameterizedTest @ValueSource(strings = {"role", "userId", "emailVerified", "linkedTeacher", "teacherName", "admin"})
    void rejectsInjectedFieldsOnBothEndpoints(String field) throws Exception {
        var session = login();
        postSetup(session, "/roles/student", Map.of(field, "ADMIN"), 400);
        postSetup(session, "/teacher-claim", Map.of("teacherId", first.getId(), field, "ADMIN"), 400);
        mvc.perform(get("/api/auth/me").session(session)).andExpect(jsonPath("$.roles").isEmpty());
    }

    @Test void noAdminSelectionEndpoint() throws Exception {
        postSetup(login(), "/roles/admin", Map.of(), 404);
    }

    @Test void concurrentApprovalsHaveOneWinnerAndOneConflict() throws Exception {
        long firstClaim = claims.request(EMAIL, first.getId()).id();
        long secondClaim = claims.request(OTHER, first.getId()).id();
        try (var executor = Executors.newFixedThreadPool(2)) {
            var start = new CountDownLatch(1);
            var one = executor.submit(() -> concurrentApproval(start, EMAIL, firstClaim));
            var two = executor.submit(() -> concurrentApproval(start, OTHER, secondClaim));
            start.countDown();
            assertEquals(Set.of(204, 409), Set.of(one.get(15, TimeUnit.SECONDS), two.get(15, TimeUnit.SECONDS)));
        }
        assertEquals(1, users.findAll().stream().filter(u -> u.getLinkedTeacher() != null).count());
        assertEquals(2, teachers.count());
    }

    @Test void concurrentStudentSelectionAndTeacherApprovalPreserveBothRoles() throws Exception {
        long claim = claims.request(EMAIL, first.getId()).id();
        try (var executor = Executors.newFixedThreadPool(2)) {
            var one = executor.submit(() -> setup.selectStudent(EMAIL));
            var two = executor.submit(() -> claims.decide(ADMIN, claim, Status.APPROVED, EMAIL));
            one.get(15, TimeUnit.SECONDS); two.get(15, TimeUnit.SECONDS);
        }
        assertEquals(Set.of(UserRole.STUDENT, UserRole.TEACHER), setup.selectStudent(EMAIL).roles());
    }

    @Test void newSessionRestoresRolesAndLogoutRevokesAccess() throws Exception {
        var session = login();
        postSetup(session, "/roles/student", Map.of(), 200);
        var restored = login();
        area(restored, "student", 200);
        mvc.perform(post("/api/auth/logout").session(restored).with(csrf())).andExpect(status().isNoContent());
        assertTrue(restored.isInvalid());
        mvc.perform(get("/api/student/home")).andExpect(status().isUnauthorized());
    }

    private int concurrentApproval(CountDownLatch start, String email, long id) throws Exception {
        start.await();
        try { claims.decide(ADMIN, id, Status.APPROVED, email); return 204; }
        catch (ResponseStatusException conflict) { return conflict.getStatusCode().value(); }
    }

    private long requestClaim(MockHttpSession session, long teacherId) throws Exception {
        var response = postSetup(session, "/teacher-claim", Map.of("teacherId", teacherId), 200);
        var result = json.readTree(response.getResponse().getContentAsString());
        assertEquals("PENDING", result.get("status").asString());
        return result.get("id").asLong();
    }

    private void decision(long id, String action, Map<String, ?> body, MockHttpSession session, int expected) throws Exception {
        mvc.perform(post(QUEUE + "/" + id + "/" + action).session(session).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expected));
    }

    private MockHttpSession login() throws Exception { return login(EMAIL); }

    private MockHttpSession login(String email) throws Exception {
        return (MockHttpSession) mvc.perform(post("/api/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("email", email, "password", password))))
                .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
    }
    private MvcResult postSetup(MockHttpSession session, String path, Map<String, ?> body, int expected) throws Exception {
        return mvc.perform(post("/api/account" + path).session(session).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(body))).andExpect(status().is(expected)).andReturn();
    }
    private void area(MockHttpSession session, String name, int expected) throws Exception {
        mvc.perform(get("/api/" + name + "/home").session(session)).andExpect(status().is(expected));
    }
    private void assertSafe(MvcResult result) throws Exception {
        assertEquals(Set.of("id", "email", "roles", "emailVerified", "linkedTeacher"),
                json.readTree(result.getResponse().getContentAsString()).propertyNames());
    }
}
