package kz.sdu.feedback.review;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.util.*;
import javax.sql.DataSource;
import kz.sdu.feedback.FeedbackApplication;
import kz.sdu.feedback.review.dto.SubmitReviewRequest;
import kz.sdu.feedback.review.dto.CorrectReviewRequest;
import kz.sdu.feedback.review.entity.Review;
import kz.sdu.feedback.review.entity.ReviewStatus;
import kz.sdu.feedback.review.moderation.*;
import kz.sdu.feedback.review.repository.ReviewRepository;
import kz.sdu.feedback.review.repository.AdminReviewDecisionRepository;
import kz.sdu.feedback.review.service.ReviewService;
import kz.sdu.feedback.schedule.entity.*;
import kz.sdu.feedback.schedule.repository.*;
import kz.sdu.feedback.course.entity.Course;
import kz.sdu.feedback.course.repository.CourseRepository;
import kz.sdu.feedback.teacher.entity.Teacher;
import kz.sdu.feedback.teacher.repository.TeacherRepository;
import kz.sdu.feedback.offering.entity.CourseOffering;
import kz.sdu.feedback.offering.repository.CourseOfferingRepository;
import kz.sdu.feedback.user.entity.*;
import kz.sdu.feedback.user.repository.UserRepository;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.bean.override.mockito.*;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.ObjectMapper;

// No surrounding test transaction: exercise the real submission commit and AFTER_COMMIT listener.
@SpringBootTest(classes = FeedbackApplication.class, properties = {
    "spring.datasource.url=jdbc:h2:mem:review-moderation;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=", "spring.jpa.hibernate.ddl-auto=create-drop",
    "app.seed.enabled=false", "app.dev-accounts.enabled=false"
})
@AutoConfigureMockMvc
class ReviewModerationTest {
    static final String EMAIL = "owner@feedback.test", TERM = "2026-2027 1 term";
    @Autowired MockMvc mvc;
    @Autowired ReviewService service;
    @Autowired ReviewModerationService moderation;
    @MockitoBean ModerationProvider provider;
    @MockitoSpyBean ReviewRepository reviews;
    @Autowired UserRepository users;
    @Autowired CourseRepository courses;
    @Autowired TeacherRepository teachers;
    @Autowired CourseOfferingRepository offerings;
    @Autowired ScheduleUploadRepository uploads;
    @Autowired ExtractedScheduleEntryRepository entries;
    @Autowired VerifiedCourseRepository verified;
    @Autowired DataSource dataSource;
    @Autowired PlatformTransactionManager transactions;
    @Autowired AdminReviewDecisionRepository decisions;
    @Autowired ObjectMapper json;
    static final String ADMIN = "admin@feedback.test", QUEUE = "/api/admin/flagged-reviews";
    static final String ALL = "/api/admin/reviews";
    Long offeringId;

    @BeforeEach void setup() {
        var owner = users.saveAndFlush(new User(EMAIL, "unused", Set.of(UserRole.STUDENT), true, null));
        var course = courses.saveAndFlush(new Course("ABC 100", "Alpha Subject"));
        var teacher = teachers.saveAndFlush(new Teacher("Alex Person", null));
        var offering = offerings.saveAndFlush(new CourseOffering(teacher, course, "Fall 2026", null));
        offeringId = offering.getId();
        var upload = new ScheduleUpload(owner, "synthetic.pdf", UUID.randomUUID() + ".pdf");
        upload.finishValidation(null); uploads.saveAndFlush(upload);
        var entry = entries.saveAndFlush(new ExtractedScheduleEntry(upload, "ABC 100", "Alpha Subject", "Alex Person", "01-N", TERM));
        verified.saveAndFlush(new VerifiedCourse(entry, offering));
    }
    @AfterEach void cleanup() {
        reset(reviews);
        decisions.deleteAll();
        reviews.deleteAll(); verified.deleteAll(); entries.deleteAll(); uploads.deleteAll();
        offerings.deleteAll(); teachers.deleteAll(); courses.deleteAll(); users.deleteAll();
    }
    Long submit(String text, int rating) {
        var receipt = service.submit(EMAIL, new SubmitReviewRequest(offeringId, TERM, rating, text));
        assertEquals(ReviewStatus.SUBMITTED, receipt.status()); // receipt acknowledges the initial persistence
        return receipt.reviewId();
    }
    static ModerationResult accept() { return new ModerationResult(ModerationResult.Decision.ACCEPT, Set.of()); }

    @Test void adminDecisionsPublishOnlyApprovedFeedbackAndPersistBothOutcomes() throws Exception {
        var admin = admin();
        when(provider.moderate(anyString())).thenReturn(flag());
        Long approved = submit("Useful criticism marked by AI", 3);
        var other = users.saveAndFlush(new User("other@feedback.test", "unused", Set.of(UserRole.STUDENT), true, null));
        var rejectedReview = new Review(other, offerings.findById(offeringId).orElseThrow(), TERM, 1, "Rejected feedback");
        rejectedReview.completeModeration(flag());
        Long rejected = reviews.saveAndFlush(rejectedReview).getId();
        reviews.saveAndFlush(new Review(other, offerings.findById(offeringId).orElseThrow(), "Fall 2026", 1, "Provider incomplete"));

        var queue = queue();
        assertEquals(2, queue.get("items").size());
        var first = queue.get("items").get(0);
        assertEquals(approved, first.get("id").longValue());
        assertEquals("Useful criticism marked by AI", first.get("text").stringValue());
        assertEquals("THREAT", first.get("flags").get(0).get("category").stringValue());
        assertFalse(first.has("authorId"));
        assertFalse(first.has("email"));

        mvc.perform(post(QUEUE + "/" + approved + "/approve").with(csrf()).with(user(ADMIN).roles("ADMIN"))
                .contentType("application/json").content(decisionBody(revision(queue, approved), null)))
                .andExpect(status().isNoContent());
        mvc.perform(post(QUEUE + "/" + rejected + "/reject").with(csrf()).with(user(ADMIN).roles("ADMIN"))
                .contentType("application/json").content(decisionBody(revision(queue, rejected), "ABUSIVE_LANGUAGE")))
                .andExpect(status().isNoContent());
        assertEquals(0, queue().get("items").size());
        assertEquals(2, decisions.count());
        var jdbc = new org.springframework.jdbc.core.JdbcTemplate(dataSource);
        assertEquals(2, jdbc.queryForObject("select count(*) from admin_review_decisions where decided_by = ? and decided_at is not null",
                Integer.class, admin.getId()));
        assertEquals(1, jdbc.queryForObject("select count(*) from admin_review_decisions where review_id = ? and rejection_category is null",
                Integer.class, approved));
        assertEquals(ModerationCategory.ABUSIVE_LANGUAGE, decisions.findAll().stream()
                .map(d -> d.getRejectionCategory()).filter(Objects::nonNull).findFirst().orElseThrow());
        assertEquals(ReviewStatus.PUBLISHED, service.status(EMAIL, approved).status());
        assertEquals(ReviewStatus.REJECTED, service.status(other.getEmail(), rejected).status());
        assertEquals(ModerationCategory.ABUSIVE_LANGUAGE,
                service.history(other.getEmail()).stream().filter(r -> r.reviewId().equals(rejected)).findFirst().orElseThrow()
                        .moderationReasons().getFirst().category());
        mvc.perform(put("/api/student/reviews/" + rejected + "/correction").with(csrf())
                .with(user(other.getEmail()).roles("STUDENT")).contentType("application/json").content("{\"text\":\"new text\"}"))
                .andExpect(status().isConflict());
        var offering = offerings.findAll().getFirst();
        mvc.perform(get("/api/teachers/" + offering.getTeacher().getId() + "/courses/" + offering.getCourse().getId() + "/feedback")
                .param("courseOfferingId", offeringId.toString()).param("academicTerm", TERM))
                .andExpect(status().isOk()).andExpect(jsonPath("$.feedback.length()").value(1))
                .andExpect(jsonPath("$.feedback[0].text").value("Useful criticism marked by AI"))
                .andExpect(jsonPath("$.feedback[0].author").doesNotExist());
        assertEquals(3, reviews.count());
        verify(provider).moderate("Useful criticism marked by AI");
        verifyNoMoreInteractions(provider);
    }

    @Test void onlyAdminWithCsrfCanDecideAndRejectionRequiresReason() throws Exception {
        admin();
        when(provider.moderate(anyString())).thenReturn(flag());
        Long id = submit("Flagged example", 1);
        String approve = QUEUE + "/" + id + "/approve";
        String reject = QUEUE + "/" + id + "/reject";
        mvc.perform(get(QUEUE)).andExpect(status().isUnauthorized());
        for (String role : List.of("STUDENT", "TEACHER")) {
            mvc.perform(get(QUEUE).with(user(EMAIL).roles(role))).andExpect(status().isForbidden());
            mvc.perform(post(approve).with(csrf()).with(user(EMAIL).roles(role))).andExpect(status().isForbidden());
        }
        mvc.perform(post(approve).with(user(ADMIN).roles("ADMIN"))).andExpect(status().isForbidden());
        String revision = revision(queue(), id);
        mvc.perform(post(reject).with(csrf()).with(user(ADMIN).roles("ADMIN"))
                .contentType("application/json").content(decisionBody(revision, null))).andExpect(status().isBadRequest());
        mvc.perform(post(reject).with(csrf()).with(user(ADMIN).roles("ADMIN"))
                .contentType("application/json").content(decisionBody(revision, "UNKNOWN"))).andExpect(status().isBadRequest());
        assertEquals(0, decisions.count());
        assertEquals(ReviewStatus.NEEDS_CORRECTION, service.status(EMAIL, id).status());
    }

    @Test void oldQueueRevisionCannotPublishAStudentsNewFlaggedCorrection() throws Exception {
        admin();
        when(provider.moderate(anyString())).thenReturn(flag());
        Long id = submit("Old version", 2);
        var oldReview = reviews.findById(id).orElseThrow();
        String old = revision(queue(), id);
        service.correct(EMAIL, id, new CorrectReviewRequest("New version"));
        // A coarse system clock can give both moderation runs the same timestamps.
        new org.springframework.jdbc.core.JdbcTemplate(dataSource).update(
                "update reviews set moderated_at = ?, last_moderation_attempt_at = ? where id = ?",
                oldReview.getModeratedAt().atOffset(java.time.ZoneOffset.UTC),
                oldReview.getLastModerationAttemptAt().atOffset(java.time.ZoneOffset.UTC), id);
        String current = revision(queue(), id);
        assertNotEquals(old, current);
        var approve = QUEUE + "/" + id + "/approve";
        mvc.perform(post(approve).with(csrf()).with(user(ADMIN).roles("ADMIN"))
                .contentType("application/json").content(decisionBody(old, null))).andExpect(status().isConflict());
        assertEquals(0, decisions.count());
        mvc.perform(post(approve).with(csrf()).with(user(ADMIN).roles("ADMIN"))
                .contentType("application/json").content(decisionBody(current, null))).andExpect(status().isNoContent());
        mvc.perform(post(approve).with(csrf()).with(user(ADMIN).roles("ADMIN"))
                .contentType("application/json").content(decisionBody(current, null))).andExpect(status().isConflict());
        assertEquals(1, decisions.count());
        assertEquals("New version", reviews.findById(id).orElseThrow().getText());
    }

    private static ModerationResult flag() {
        return new ModerationResult(ModerationResult.Decision.NEEDS_CORRECTION, Set.of(ModerationCategory.THREAT));
    }

    @Test void queueShowsStuckSubmissionsAndManualDecisionWinsOverLateModeration() throws Exception {
        admin();
        when(provider.moderate("Awaiting decision")).thenReturn(null);
        Long id = submit("Awaiting decision", 4);
        assertEquals(0, queue().get("items").size());
        mvc.perform(get(ALL).with(user(ADMIN).roles("ADMIN")).param("status", "SUBMITTED"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].id").value(id));

        var agedAttempt = java.time.Instant.now().minusSeconds(61).truncatedTo(java.time.temporal.ChronoUnit.MICROS);
        new org.springframework.jdbc.core.JdbcTemplate(dataSource).update(
                "update reviews set last_moderation_attempt_at = ? where id = ?",
                agedAttempt.atOffset(java.time.ZoneOffset.UTC), id);
        var pending = queue();
        assertEquals("SUBMITTED", pending.get("items").get(0).get("status").stringValue());
        adminDecision(id, revision(pending, id), "NEEDS_CORRECTION", "THREAT").andExpect(status().isNoContent());
        var feedback = service.status(EMAIL, id);
        assertEquals(ReviewStatus.NEEDS_CORRECTION, feedback.status());
        assertEquals(ModerationCategory.THREAT, feedback.moderationReasons().getFirst().category());
        assertEquals(3, feedback.correctionAttemptsRemaining());

        when(provider.moderate("Awaiting decision")).thenReturn(accept());
        moderation.afterSubmission(new ReviewSubmitted(id, "Awaiting decision", agedAttempt));
        assertEquals(ReviewStatus.NEEDS_CORRECTION, service.status(EMAIL, id).status());
        assertEquals(1, decisions.count());
    }

    @Test void allReviewsFiltersAndCanRemovePublishedFeedbackFromTheRating() throws Exception {
        admin();
        when(provider.moderate("Already published")).thenReturn(accept());
        Long id = submit("Already published", 5);
        var owner = user(ADMIN).roles("ADMIN");
        var response = mvc.perform(get(ALL).with(owner).param("status", "PUBLISHED")
                        .param("course", " alpha ").param("teacher", "ALEX"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].authorId").doesNotExist())
                .andReturn().getResponse();
        String version = revision(json.readTree(response.getContentAsString()), id);
        mvc.perform(get(ALL).with(owner).param("course", "ABC 100").param("teacher", "Missing"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(0));
        mvc.perform(get(ALL).with(user(EMAIL).roles("STUDENT"))).andExpect(status().isForbidden());
        mvc.perform(post(ALL + "/" + id + "/decision").with(owner)).andExpect(status().isForbidden());
        mvc.perform(post(ALL + "/" + id + "/decision").with(csrf()).with(user(EMAIL).roles("STUDENT")))
                .andExpect(status().isForbidden());
        adminDecision(id, version, "NEEDS_CORRECTION", null).andExpect(status().isBadRequest());

        var offering = offerings.findAll().getFirst();
        String teacher = "/api/teachers/" + offering.getTeacher().getId();
        mvc.perform(get(teacher + "/ratings/overall"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.publishedReviewCount").value(1));
        adminDecision(id, version, "NEEDS_CORRECTION", "PERSONAL_INFORMATION").andExpect(status().isNoContent());
        adminDecision(id, version, "REJECTED", "THREAT").andExpect(status().isConflict());
        mvc.perform(get(teacher + "/ratings/overall"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.publishedReviewCount").value(0));
        String publicFeedback = teacher + "/courses/" + offering.getCourse().getId() + "/feedback";
        mvc.perform(get(publicFeedback))
                .andExpect(status().isOk()).andExpect(jsonPath("$.feedback.length()").value(0));
        mvc.perform(get(publicFeedback).param("courseOfferingId", offeringId.toString()).param("academicTerm", TERM))
                .andExpect(status().isNotFound());
        var details = service.status(EMAIL, id);
        assertEquals(ReviewStatus.NEEDS_CORRECTION, details.status());
        assertEquals(ModerationCategory.PERSONAL_INFORMATION, details.moderationReasons().getFirst().category());
        assertEquals("NEEDS_CORRECTION", new org.springframework.jdbc.core.JdbcTemplate(dataSource).queryForObject(
                "select resulting_status from admin_review_decisions where review_id = ?", String.class, id));
        adminDecision(id, revision(queue(), id), "REJECTED", "THREAT").andExpect(status().isNoContent());
        var rejected = mvc.perform(get(ALL).with(owner).param("status", "REJECTED"))
                .andExpect(status().isOk()).andReturn().getResponse();
        adminDecision(id, revision(json.readTree(rejected.getContentAsString()), id), "PUBLISHED", null)
                .andExpect(status().isNoContent());
        assertEquals(3, decisions.count());
        assertEquals(ReviewStatus.PUBLISHED, service.status(EMAIL, id).status());
        verify(provider).moderate("Already published");
        verifyNoMoreInteractions(provider);
    }

    private org.springframework.test.web.servlet.ResultActions adminDecision(Long id, String revision, String outcome,
                                                                              String category) throws Exception {
        var body = new HashMap<>(Map.of("revision", revision, "outcome", outcome));
        if (category != null) body.put("category", category);
        return mvc.perform(post(ALL + "/" + id + "/decision").with(csrf()).with(user(ADMIN).roles("ADMIN"))
                .contentType("application/json").content(json.writeValueAsString(body)));
    }

    private User admin() {
        return users.saveAndFlush(new User(ADMIN, "unused", Set.of(UserRole.ADMIN), true, null));
    }

    private tools.jackson.databind.JsonNode queue() throws Exception {
        var response = mvc.perform(get(QUEUE).with(user(ADMIN).roles("ADMIN")))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andReturn().getResponse();
        return json.readTree(response.getContentAsString());
    }

    private String revision(tools.jackson.databind.JsonNode queue, Long id) {
        for (var item : queue.get("items")) if (item.get("id").longValue() == id) return item.get("revision").stringValue();
        throw new AssertionError("Review missing from queue");
    }

    private String decisionBody(String revision, String category) {
        return json.writeValueAsString(category == null ? Map.of("revision", revision)
                : Map.of("revision", revision, "category", category));
    }

    @ParameterizedTest @ValueSource(strings={
        "The teacher explains the material poorly.", "The lectures were confusing.",
        "Assignment feedback was often late.", "The assignments were too difficult.",
        "I don't recommend this teacher.", "I learned very little from this course.",
        "Clear explanations and useful examples.", "We discussed the meaning of an offensive word in class."
    }) void acceptedPositiveOrNegativeFeedbackPublishes(String text) {
        when(provider.moderate(text)).thenReturn(accept());
        Long id = submit(text, 1);
        var status = service.status(EMAIL, id);
        assertEquals(ReviewStatus.PUBLISHED, status.status());
        assertTrue(status.moderationReasons().isEmpty()); assertNotNull(status.moderatedAt());
        assertEquals(text, reviews.findById(id).orElseThrow().getText());
        verify(provider).moderate(text);
    }
    @ParameterizedTest
    @EnumSource(value = ModerationCategory.class, names = "SELF_REVIEW", mode = EnumSource.Mode.EXCLUDE)
    void eachViolationPersistsSafeReason(ModerationCategory category) throws Exception {
        when(provider.moderate(anyString())).thenReturn(new ModerationResult(ModerationResult.Decision.NEEDS_CORRECTION, Set.of(category)));
        Long id = submit("Synthetic policy violation", 5);
        var status = service.status(EMAIL, id);
        assertEquals(ReviewStatus.NEEDS_CORRECTION, status.status()); assertNotNull(status.moderatedAt());
        assertEquals(category.message(), status.moderationReasons().getFirst().message());
        mvc.perform(get("/api/student/reviews/" + id + "/status").with(user(EMAIL).roles("STUDENT")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("NEEDS_CORRECTION"))
                .andExpect(jsonPath("$.moderationReasons[0].category").value(category.name()))
                .andExpect(jsonPath("$.author").doesNotExist()).andExpect(jsonPath("$.authorId").doesNotExist())
                .andExpect(jsonPath("$.email").doesNotExist()).andExpect(jsonPath("$.text").value("Synthetic policy violation"));
        mvc.perform(get("/api/student/reviews/" + id + "/status").with(user("other@feedback.test").roles("STUDENT")))
                .andExpect(status().isNotFound());
    }

    @Test void providerCannotAssignAccountConflictReason() {
        assertThrows(IllegalArgumentException.class, () -> new ModerationResult(
                ModerationResult.Decision.NEEDS_CORRECTION, Set.of(ModerationCategory.SELF_REVIEW)));
    }

    @Test void multipleViolations() {
        var categories = Set.of(ModerationCategory.THREAT, ModerationCategory.PERSONAL_INFORMATION);
        when(provider.moderate(anyString())).thenReturn(new ModerationResult(ModerationResult.Decision.NEEDS_CORRECTION, categories));
        var result = service.status(EMAIL, submit("Synthetic multiple violations", 4));
        assertEquals(categories, new HashSet<>(result.moderationReasons().stream().map(r -> r.category()).toList()));
    }
    @ParameterizedTest @ValueSource(ints={1,5}) void fullTextOnlyAndRatingIndependent(int rating) {
        String text = "A".repeat(2000);
        when(provider.moderate(text)).thenReturn(accept());
        var result = service.status(EMAIL, submit(text, rating));
        assertEquals(ReviewStatus.PUBLISHED, result.status()); assertEquals(rating, result.rating());
        verify(provider).moderate(text);
    }
    @Test void providerSeesAlreadyCommittedSubmittedReview() {
        when(provider.moderate(anyString())).thenAnswer(call -> {
            // A separate physical connection cannot see an uncommitted insert.
            try (var connection = dataSource.getConnection(); var statement = connection.createStatement();
                 var result = statement.executeQuery("select status, moderated_at, last_moderation_attempt_at from reviews")) {
                assertTrue(result.next()); assertEquals("SUBMITTED", result.getString(1));
                assertNull(result.getObject(2)); assertNotNull(result.getObject(3)); assertFalse(result.next());
            }
            return accept();
        });
        assertEquals(ReviewStatus.PUBLISHED, service.status(EMAIL, submit("Useful examples", 4)).status());
    }
    @ParameterizedTest @ValueSource(strings={"timeout", "network", "HTTP 429", "HTTP 500", "malformed JSON", "unknown decision", "unknown category"})
    void providerFailuresKeepCommittedReview(String failure) {
        when(provider.moderate(anyString())).thenThrow(new IllegalStateException(failure));
        var id = submit("Useful feedback", 4);
        var status = service.status(EMAIL, id);
        assertEquals(ReviewStatus.SUBMITTED, status.status()); assertNull(status.moderatedAt());
        assertNotNull(reviews.findById(id).orElseThrow().getLastModerationAttemptAt());
        assertTrue(status.retryAfterSeconds() > 0); assertFalse(status.retryModerationAvailable());
        assertTrue(status.moderationReasons().isEmpty()); assertEquals(1, reviews.count());
        verify(provider, times(1)).moderate("Useful feedback");
    }
    @Test void missingProviderResultNeverPublishes() {
        when(provider.moderate(anyString())).thenReturn(null);
        assertEquals(ReviewStatus.SUBMITTED, service.status(EMAIL, submit("Useful feedback", 4)).status());
    }
    @Test void resultPersistenceFailureDoesNotLoseSubmission() {
        when(provider.moderate(anyString())).thenReturn(accept());
        doThrow(new IllegalStateException("synthetic database failure")).when(reviews)
                .saveAndFlush(argThat(review -> review.getStatus() != ReviewStatus.SUBMITTED));
        var result = service.status(EMAIL, submit("Useful feedback", 4));
        assertEquals(ReviewStatus.SUBMITTED, result.status()); assertNull(result.moderatedAt());
        assertTrue(result.moderationReasons().isEmpty()); assertEquals(1, reviews.count());
    }
    @Test void rolledBackSubmissionNeverCallsProvider() {
        var tx = new TransactionTemplate(transactions);
        tx.executeWithoutResult(state -> { submit("Useful feedback", 4); state.setRollbackOnly(); });
        assertEquals(0, reviews.count()); verifyNoInteractions(provider);
    }
    @Test void providerFailureStillReturns201ThroughHttp() throws Exception {
        when(provider.moderate(anyString())).thenThrow(new IllegalStateException("secret provider detail"));
        mvc.perform(post("/api/student/reviews").with(user(EMAIL).roles("STUDENT")).with(csrf())
                .contentType("application/json").content("""
                {"courseOfferingId":%d,"academicTerm":"%s","rating":4,"text":"Useful feedback"}
                """.formatted(offeringId, TERM)))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("SUBMITTED"));
        assertEquals(1, reviews.count());
    }
    @Test void invalidAndIneligibleSubmissionsNeverCallProvider() {
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> service.submit(EMAIL, new SubmitReviewRequest(offeringId, TERM, 6, "Useful feedback")));
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> service.submit(EMAIL, new SubmitReviewRequest(offeringId, "2025-2026 1 term", 4, "Useful feedback")));
        assertEquals(0, reviews.count()); verifyNoInteractions(provider);
    }
}
