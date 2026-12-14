package kz.sdu.feedback.moodle;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.io.IOException;
import java.net.http.HttpConnectTimeoutException;
import java.util.List;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.UUID;
import kz.sdu.feedback.FeedbackApplication;
import kz.sdu.feedback.course.entity.Course;
import kz.sdu.feedback.course.repository.CourseRepository;
import kz.sdu.feedback.teacher.repository.TeacherRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
import kz.sdu.feedback.offering.repository.CourseOfferingRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(classes = FeedbackApplication.class, properties = {
        "spring.datasource.url=jdbc:h2:mem:admin-catalog;MODE=PostgreSQL",
        "spring.datasource.username=sa", "spring.datasource.password=", "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.seed.enabled=false", "app.dev-accounts.enabled=false"})
@AutoConfigureMockMvc
class AdminCatalogHttpTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired TeacherRepository teachers;
    @Autowired CourseRepository courses;
    @MockitoBean AdminCatalogSource source;
    @Autowired MoodleCatalogJobs jobs;
    @Autowired CatalogTermRepository terms;
    @Autowired TestCatalogRepository demo;
    @Autowired CourseOfferingRepository offerings;

    @BeforeEach void cleanCatalog() {
        demo.deleteAll();
        jobs.deleteAll();
        terms.deleteAll();
        offerings.deleteAll();
        courses.deleteAll();
        teachers.deleteAll();
    }

    @Test void testSemesterAppliesActivatesAndResetsWithoutChangingTheRealCatalog() throws Exception {
        var term = CatalogTerms.DEMO_TERM;
        var admin = user("admin").roles("ADMIN");
        var candidates = new MoodleImportMapper().map(List.of(new MoodleCourseRecord(
                "Demo Teacher", "CSS 901", "Demo Course", term, 101L, 0, "CSS 901 Demo Course", 502L)), term);
        when(source.load(eq(AdminCatalogSource.Source.LIVE), argThat(value ->
                value != null && term.equals(value.academicTerm) && "Fall 2026 (2026-2027)".equals(value.heading()))))
                .thenReturn(new AdminCatalogSource.Snapshot(null, 1, 1, 0, candidates));
        mvc.perform(get("/api/catalog/terms")).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/admin/catalog/terms").with(admin)).andExpect(jsonPath("$[0].id").value(term));
        var preview = check("/api/admin/catalog/preview?from=LIVE&term=Test%20semester", "admin")
                .andExpect(status().isOk()).andExpect(jsonPath("$.academicTerm").value(term))
                .andExpect(jsonPath("$.changes.summary.offeringsCreated").value(1)).andReturn();
        var id = json.readTree(preview.getResponse().getContentAsString()).get("id").asString();
        String activate = "/api/admin/catalog/terms/activate";
        String reset = "/api/admin/catalog/terms/reset-test";
        String browse = "/api/catalog/test-semester";
        mvc.perform(get(browse)).andExpect(status().isNotFound());
        mvc.perform(post(activate).param("term", term).with(admin).with(csrf())).andExpect(status().isConflict());
        var fall = new CatalogTerm("Fall 2026", 2026, 1);
        fall.imported = true;
        fall.activeSlot = 1;
        terms.saveAndFlush(fall);
        var teacher = teachers.saveAndFlush(new kz.sdu.feedback.teacher.entity.Teacher("Real Teacher", null, 502L));
        var course = courses.saveAndFlush(new Course("CSS 901", "Real Course"));
        offerings.saveAndFlush(new kz.sdu.feedback.offering.entity.CourseOffering(teacher, course, "Fall 2026", null, 101L));
        mvc.perform(post(APPLY + id).with(admin).with(csrf())).andExpect(status().isOk());
        mvc.perform(post(APPLY + id).with(admin).with(csrf())).andExpect(status().isConflict());
        mvc.perform(get(browse)).andExpect(status().isOk()).andExpect(jsonPath("$[0].teacherName").value("Demo Teacher"))
                .andExpect(jsonPath("$[0].courseName").value("Demo Course")).andExpect(jsonPath("$[0].ownerEmail").doesNotExist());
        mvc.perform(get("/api/catalog/terms")).andExpect(jsonPath("$[0].active").value(true))
                .andExpect(jsonPath("$[1].imported").value(true)).andExpect(jsonPath("$[1].active").value(false));
        mvc.perform(post(activate).param("term", term).with(admin).with(csrf())).andExpect(status().isOk());
        mvc.perform(get("/api/catalog/terms")).andExpect(jsonPath("$[0].active").value(false))
                .andExpect(jsonPath("$[1].active").value(true));
        mvc.perform(get("/api/teachers").param("term", "Fall 2026")).andExpect(jsonPath("$[0].name").value("Real Teacher"));
        mvc.perform(post(reset).with(admin)).andExpect(status().isForbidden());
        mvc.perform(post(reset).with(user("student").roles("STUDENT")).with(csrf())).andExpect(status().isForbidden());
        mvc.perform(post(activate).param("term", "Fall 2026").with(admin).with(csrf())).andExpect(status().isOk());
        mvc.perform(get("/api/catalog/terms")).andExpect(jsonPath("$[0].active").value(true))
                .andExpect(jsonPath("$[1].active").value(false));
        mvc.perform(post(activate).param("term", term).with(admin).with(csrf())).andExpect(status().isOk());
        mvc.perform(post(reset).with(admin).with(csrf())).andExpect(status().isNoContent());
        mvc.perform(get(browse)).andExpect(status().isNotFound());
        mvc.perform(get("/api/catalog/terms")).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].active").value(true));
        assertEquals(1, offerings.count());
        assertEquals(1, terms.count());
        assertEquals("Real Course", courses.findAll().getFirst().getName());
        assertEquals("Real Teacher", teachers.findAll().getFirst().getName());
        assertEquals(MoodleCatalogJob.Status.APPLIED, jobs.findAll().getFirst().status);
    }

    @Test void testCopySkipsConflictsReplacesRowsAndDiscardsPendingChecksOnReset() throws Exception {
        var term = CatalogTerms.DEMO_TERM;
        var admin = user("admin").roles("ADMIN");
        String path = "/api/admin/catalog/preview?from=LIVE&term=Test%20semester";
        var mapper = new MoodleImportMapper();
        var first = mapper.map(List.of(
                new MoodleCourseRecord("Teacher A", "ABC 101", "Writing", term, 1L, 0, "Writing", 1L),
                new MoodleCourseRecord("Teacher B", "ABC 101", "Music", term, 2L, 0, "Music", 2L),
                new MoodleCourseRecord("Teacher C", "ABC 102", "History", term, 3L, 0, "History", 3L)), term);
        var second = mapper.map(List.of(
                new MoodleCourseRecord("Teacher D", "ABC 103", "Design", term, 4L, 0, "Design", 4L)), term);
        when(source.load(eq(AdminCatalogSource.Source.LIVE), any(CatalogTerm.class)))
                .thenReturn(new AdminCatalogSource.Snapshot(null, 1, 3, 0, first))
                .thenReturn(new AdminCatalogSource.Snapshot(null, 1, 1, 0, second));
        var blocked = check(path, "admin").andReturn();
        String id = json.readTree(blocked.getResponse().getContentAsString()).get("id").asString();
        mvc.perform(post(APPLY + id).with(admin).with(csrf())).andExpect(status().isConflict());
        var clean = mvc.perform(post(SKIP + id).with(admin).with(csrf())).andExpect(status().isOk()).andReturn();
        String cleanId = json.readTree(clean.getResponse().getContentAsString()).get("id").asString();
        mvc.perform(post(APPLY + cleanId).with(admin).with(csrf())).andExpect(status().isOk());
        mvc.perform(get("/api/catalog/test-semester")).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].courseCode").value("ABC 102"));
        var next = check(path, "admin").andReturn();
        String nextId = json.readTree(next.getResponse().getContentAsString()).get("id").asString();
        mvc.perform(post(APPLY + nextId).with(admin).with(csrf())).andExpect(status().isOk());
        mvc.perform(get("/api/catalog/test-semester")).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].courseCode").value("ABC 103"));
        var pending = check(path, "admin").andReturn();
        String pendingId = json.readTree(pending.getResponse().getContentAsString()).get("id").asString();
        mvc.perform(post("/api/admin/catalog/terms/reset-test").with(admin).with(csrf())).andExpect(status().isNoContent());
        mvc.perform(post(APPLY + pendingId).with(admin).with(csrf())).andExpect(status().isConflict());
        assertEquals(0, offerings.count());
        assertEquals(0, courses.count());
        assertEquals(0, teachers.count());
    }

    @Test void opensNewTermWithoutReplacingHistoryAndUpdatesTheSameTermIdempotently() throws Exception {
        var fall = new CatalogTerm("Fall 2026", 2026, 1);
        fall.imported = true;
        fall.activeSlot = 1;
        terms.saveAndFlush(fall);
        var previousTeacher = teachers.saveAndFlush(new kz.sdu.feedback.teacher.entity.Teacher("Previous Teacher", null, 501L));
        var course = courses.saveAndFlush(new Course("CSS 901", "Same Course"));
        var previousOffering = offerings.saveAndFlush(new kz.sdu.feedback.offering.entity.CourseOffering(previousTeacher, course, "Fall 2026", null, 101L));

        String term = "2026-2027 2 term";
        String create = "/api/admin/catalog/terms?startYear=2026&termNumber=2";
        String activate = "/api/admin/catalog/terms/activate";
        var admin = user("admin").roles("ADMIN");
        mvc.perform(post(create).with(csrf()).with(user("student").roles("STUDENT"))).andExpect(status().isForbidden());
        mvc.perform(post(create).with(admin)).andExpect(status().isForbidden());
        mvc.perform(post(create).with(admin).with(csrf())).andExpect(status().isCreated())
                .andExpect(jsonPath("$.categoryId").doesNotExist());
        mvc.perform(get("/api/catalog/terms")).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(post(activate).param("term", term).with(admin).with(csrf()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.active").value(true))
                .andExpect(jsonPath("$.imported").value(false));
        mvc.perform(get("/api/catalog/terms")).andExpect(jsonPath("$[0].active").value(true))
                .andExpect(jsonPath("$.length()").value(2));
        mvc.perform(get("/api/teachers")).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/courses")).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/teachers").param("term", "Fall 2026"))
                .andExpect(jsonPath("$[0].name").value("Previous Teacher"));
        mvc.perform(post(CHECK).param("term", term).with(admin).with(csrf())).andExpect(status().isBadRequest());

        var candidates = new MoodleImportMapper().map(List.of(new MoodleCourseRecord(
                "Next Teacher", "CSS 901", "Same Course", term, 101L, 0, "CSS 901 Same Course", 502L)), term);
        when(source.load(eq(AdminCatalogSource.Source.LIVE), any(CatalogTerm.class)))
                .thenReturn(new AdminCatalogSource.Snapshot(null, 1, 1, 0, candidates));
        String check = "/api/admin/catalog/preview?from=LIVE&term=2026-2027%202%20term";
        var preview = check(check, "admin").andExpect(status().isOk()).andExpect(jsonPath("$.academicTerm").value(term))
                .andReturn();
        String id = json.readTree(preview.getResponse().getContentAsString()).get("id").asString();
        mvc.perform(post(APPLY + id).with(admin).with(csrf())).andExpect(status().isOk());
        mvc.perform(post(activate).param("term", term).with(admin).with(csrf()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.active").value(true));
        mvc.perform(get("/api/teachers")).andExpect(jsonPath("$[0].name").value("Next Teacher"))
                .andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get("/api/courses").param("teacherQ", "Previous")).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/courses/" + course.getId())).andExpect(jsonPath("$.teacherOfferings[0].teacherName").value("Next Teacher"));
        mvc.perform(get("/api/courses/" + course.getId()).param("term", "Fall 2026"))
                .andExpect(jsonPath("$.teacherOfferings[0].teacherName").value("Previous Teacher"));
        check(check, "admin").andExpect(jsonPath("$.changes.summary.offeringsCreated").value(0))
                .andExpect(jsonPath("$.changes.summary.offeringsReused").value(1));
        assertEquals(1, courses.count());
        assertEquals(2, offerings.count());
        assertEquals("Fall 2026", offerings.findById(previousOffering.getId()).orElseThrow().getSemester());
    }

    @Test void evenAnEmptyPublishedTermRemainsVisibleWhenAnotherTermBecomesCurrent() throws Exception {
        var admin = user("admin").roles("ADMIN");
        for (int term : List.of(1, 2)) {
            mvc.perform(post("/api/admin/catalog/terms").param("startYear", "2027")
                    .param("termNumber", Integer.toString(term)).with(admin).with(csrf())).andExpect(status().isCreated());
            mvc.perform(post("/api/admin/catalog/terms/activate").param("term", "2027-2028 " + term + " term")
                    .with(admin).with(csrf())).andExpect(status().isOk());
        }
        mvc.perform(get("/api/catalog/terms")).andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[1].active").value(false));
        mvc.perform(get("/api/courses").param("term", "2027-2028 1 term")).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }
    private static final String CHECK = "/api/admin/catalog/preview?from=CACHE";
    private static final String SAVE = "/api/admin/catalog/preview?from=SAVE&term=Fall%202026";
    private static final String APPLY = "/api/admin/catalog/apply/";
    private static final String SKIP = "/api/admin/catalog/skip-conflicts/";

    @Test void savedMoodleSnapshotCanBeCheckedOfflineAndSurvivesAFailedRefresh() throws Exception {
        final String captured = "2026-12-13T10:00:00Z";
        var candidates = new MoodleImportMapper().map(List.of(record(101, 501, "CSS 901", "Saved course")));
        var live = AdminCatalogSource.Source.LIVE;
        when(source.load(live)).thenReturn(new AdminCatalogSource.Snapshot(captured, 2, 21, 0, candidates))
                .thenThrow(new IOException("Moodle unavailable"));

        start(SAVE, "admin");
        var saved = awaitStatus("SAVED");
        assertEquals(2, saved.get("snapshotPages").asInt());
        assertEquals(0, offerings.count());
        start(SAVE, "admin");
        awaitStatus("FAILED");

        check(CHECK, "admin").andExpect(status().isOk())
                .andExpect(jsonPath("$.source").value("CACHE"))
                .andExpect(jsonPath("$.asOf").value(captured))
                .andExpect(jsonPath("$.pages").value(2))
                .andExpect(jsonPath("$.changes.summary.offeringsCreated").value(1));
        verify(source, times(2)).load(live);
        verify(source, never()).load(AdminCatalogSource.Source.CACHE);
        assertEquals(0, offerings.count());
    }

    @Test void adminAndCsrfRequiredForBothActions() throws Exception {
        for (String path : List.of(CHECK, SAVE, APPLY + UUID.randomUUID(), SKIP + UUID.randomUUID())) {
            mvc.perform(post(path).with(csrf())).andExpect(status().isUnauthorized());
            for (String role : List.of("STUDENT", "TEACHER")) {
                mvc.perform(post(path).with(csrf()).with(user("user").roles(role))).andExpect(status().isForbidden());
            }
            mvc.perform(post(path).with(user("admin").roles("ADMIN"))).andExpect(status().isForbidden());
        }
        for (String path : List.of("/api/admin/catalog/state", "/api/admin/catalog/history", "/api/admin/catalog/history/" + UUID.randomUUID(),
                "/api/admin/catalog/preview/" + UUID.randomUUID())) {
            mvc.perform(get(path)).andExpect(status().isUnauthorized());
            mvc.perform(get(path).with(user("student").roles("STUDENT"))).andExpect(status().isForbidden());
        }
        verifyNoInteractions(source);
    }

    @Test
    void skipsSourceAndDatabaseCourseConflictsWithoutLoadingAgainAndAppliesOnlyRemainingOfferings() throws Exception {
        courses.saveAndFlush(new Course("SDS 204", "Statistics"));
        long beforeTeachers = teachers.count();
        long beforeCourses = courses.count();
        var candidates = new MoodleImportMapper().map(List.of(
                record(101, 501, "MDE 172", "Source name"),
                record(102, 501, "MDE 172", "Conflicting name"),
                record(103, 502, "SDS 204", "Statistics (teacher name)"),
                record(104, 503, "CSS 901", "Eligible course")));
        when(source.load(AdminCatalogSource.Source.CACHE)).thenReturn(new AdminCatalogSource.Snapshot(
                null, 1, 4, 0, candidates));
        var session = new MockHttpSession();
        var admin = user("admin").roles("ADMIN");
        var original = check(CHECK, "admin")
                .andExpect(status().isOk()).andExpect(jsonPath("$.changes.conflictingCourseCodes.length()").value(2))
                .andReturn();
        String originalId = json.readTree(original.getResponse().getContentAsString()).get("id").asString();
        mvc.perform(post(APPLY + originalId).session(session).with(admin).with(csrf())).andExpect(status().isConflict());
        mvc.perform(post(SKIP + originalId).session(session).with(user("other").roles("ADMIN")).with(csrf()))
                .andExpect(status().isConflict());
        var filtered = mvc.perform(post(SKIP + originalId).session(session).with(admin).with(csrf()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.skippedCourseCodes[0]").value("MDE 172"))
                .andExpect(jsonPath("$.skippedCourseCodes[1]").value("SDS 204"))
                .andExpect(jsonPath("$.changes.summary.conflicts").isEmpty())
                .andExpect(jsonPath("$.changes.summary.teachersCreated").value(1))
                .andExpect(jsonPath("$.changes.summary.coursesCreated").value(1))
                .andExpect(jsonPath("$.changes.summary.offeringsCreated").value(1)).andReturn();
        verify(source, times(1)).load(AdminCatalogSource.Source.CACHE);
        assertEquals(beforeTeachers, teachers.count());
        assertEquals(beforeCourses, courses.count());
        mvc.perform(post(APPLY + originalId).session(session).with(admin).with(csrf())).andExpect(status().isConflict());
        String filteredId = json.readTree(filtered.getResponse().getContentAsString()).get("id").asString();
        mvc.perform(post(APPLY + filteredId).session(session).with(admin).with(csrf()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.summary.offeringsCreated").value(1));
        mvc.perform(get("/api/admin/catalog/history/" + jobs.findFirstByOrderByStartedAtDesc().orElseThrow().id).with(admin))
                .andExpect(jsonPath("$.entry.status").value("APPLIED"))
                .andExpect(jsonPath("$.originalPreview.changes.conflictingCourseCodes.length()").value(2))
                .andExpect(jsonPath("$.preview.skippedCourseCodes.length()").value(2));
        assertEquals(beforeTeachers + 1, teachers.count());
        assertEquals(beforeCourses + 1, courses.count());
        assertEquals("Statistics", courses.findAll().stream().filter(course -> course.getCode().equals("SDS 204"))
                .findFirst().orElseThrow().getName());
    }

    private static MoodleCourseRecord record(long offering, long teacher, String code, String name) {
        return new MoodleCourseRecord("Teacher " + teacher, code, name, "Fall 2026", offering, 0, code + " " + name, teacher);
    }

    @Test void restoresAnOldPreviewInAnotherSessionAndAppliesItOnlyOnce() throws Exception {
        var candidates = new MoodleImportMapper().map(List.of(new MoodleCourseRecord(
                "Teacher", "CSS 101", "Example", "Fall 2026", 10L, 0, "CSS 101 Example", 1L)));
        when(source.load(AdminCatalogSource.Source.CACHE)).thenReturn(new AdminCatalogSource.Snapshot(
                "2026-09-01T00:00:00Z", 1, 2, 1, candidates));
        var session = new MockHttpSession();
        var result = check(CHECK, "admin")
                .andExpect(status().isOk()).andExpect(jsonPath("$.skippedCards").value(1))
                .andExpect(jsonPath("$.changes.summary.teachersCreated").value(1)).andReturn();
        assertEquals(0, teachers.count());
        String previewId = json.readTree(result.getResponse().getContentAsString()).get("id").asString();
        String path = APPLY + previewId;
        var job = jobs.findFirstByOrderByStartedAtDesc().orElseThrow();
        job.startedAt = Instant.now().minus(3, ChronoUnit.DAYS);
        job.finishedAt = job.startedAt.plusSeconds(5);
        jobs.saveAndFlush(job);
        mvc.perform(get("/api/admin/catalog/preview/" + previewId).with(user("other").roles("ADMIN")))
                .andExpect(status().isConflict());
        mvc.perform(get("/api/admin/catalog/preview/" + previewId).with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(previewId));
        mvc.perform(post(path).with(user("other").roles("ADMIN")).with(csrf())).andExpect(status().isConflict());
        mvc.perform(post(path).session(session).with(user("other").roles("ADMIN")).with(csrf())).andExpect(status().isConflict());
        mvc.perform(post(path).session(session).with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.summary.offeringsCreated").value(1));
        mvc.perform(post(path).session(session).with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isConflict());
        mvc.perform(get("/api/admin/catalog/history").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.entries[0].status").value("APPLIED"))
                .andExpect(jsonPath("$.entries[0].summary.offeringsCreated").value(1));
        check(CHECK, "admin")
                .andExpect(jsonPath("$.changes.summary.offeringsCreated").value(0));
    }

    @Test void failedSourceDoesNotCreateUsablePreviewOrExposeFilesystemDetails() throws Exception {
        when(source.load(AdminCatalogSource.Source.CACHE)).thenThrow(new IOException("private-path"));
        start(CHECK, "admin");
        var failed = awaitStatus("FAILED");
        assertFalse(failed.get("message").asString().contains("private-path"));
        mvc.perform(get("/api/admin/catalog/history/" + failed.get("id").asString()).with(user("admin").roles("ADMIN")))
                .andExpect(jsonPath("$.entry.status").value("FAILED"))
                .andExpect(jsonPath("$.entry.message").value(failed.get("message").asString()))
                .andExpect(jsonPath("$.preview").doesNotExist());
    }

    @Test void liveConnectionTimeoutHasItsOwnMessage() throws Exception {
        when(source.load(AdminCatalogSource.Source.LIVE)).thenThrow(
                new IOException("Moodle page 0 failed", new HttpConnectTimeoutException("connect timed out")));
        start("/api/admin/catalog/preview?from=LIVE", "admin");
        assertEquals("The connection to public SDU Moodle timed out. Try again when the site is reachable.",
                awaitStatus("FAILED").get("message").asString());
    }

    @Test void runningCheckIsVisibleAndASecondCheckOnlyLeavesTheOldPreviewInHistory() throws Exception {
        var release = new CountDownLatch(1);
        var candidates = new MoodleImportMapper().map(List.of(record(210, 1, "CSS 777", "Sample")));
        when(source.load(AdminCatalogSource.Source.CACHE)).thenAnswer(call -> {
            if (!release.await(5, TimeUnit.SECONDS)) throw new IOException("fixture was not released");
            return new AdminCatalogSource.Snapshot(null, 1, 1, 0, candidates);
        });
        start(CHECK, "admin");
        try {
            state().andExpect(jsonPath("$.status").value("RUNNING"));
            mvc.perform(post(CHECK).with(user("other").roles("ADMIN")).with(csrf()))
                    .andExpect(status().isConflict());
        } finally {
            release.countDown();
        }
        var ready = awaitStatus("READY");
        String previous = ready.get("previewId").asString();
        check(CHECK, "admin").andExpect(status().isOk());
        mvc.perform(post(APPLY + previous).with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isConflict());
        mvc.perform(get("/api/admin/catalog/history").with(user("admin").roles("ADMIN")))
                .andExpect(jsonPath("$.entries[0].status").value("READY"))
                .andExpect(jsonPath("$.entries[1].status").value("SUPERSEDED"));
        mvc.perform(get("/api/admin/catalog/history/" + ready.get("id").asString()).with(user("admin").roles("ADMIN")))
                .andExpect(jsonPath("$.entry.status").value("SUPERSEDED"))
                .andExpect(jsonPath("$.preview.id").value(previous))
                .andExpect(jsonPath("$.preview.changes.courses[0]").value(org.hamcrest.Matchers.containsString("CSS 777")));
        assertEquals(0, teachers.count());
    }

    @Test void olderHistoryPagesKeepFailuresAccessible() throws Exception {
        for (int i = 0; i < 22; i++) {
            var job = new MoodleCatalogJob("admin", AdminCatalogSource.Source.LIVE, Instant.now().minusSeconds(i), "Fall 2026");
            job.fail("Moodle was unavailable.", job.startedAt.plusSeconds(1));
            jobs.save(job);
        }
        var admin = user("admin").roles("ADMIN");
        mvc.perform(get("/api/admin/catalog/history").with(admin))
                .andExpect(jsonPath("$.entries.length()").value(20)).andExpect(jsonPath("$.hasNext").value(true));
        mvc.perform(get("/api/admin/catalog/history").param("page", "1").with(admin))
                .andExpect(jsonPath("$.entries.length()").value(2)).andExpect(jsonPath("$.hasNext").value(false));
        mvc.perform(get("/api/admin/catalog/history").param("page", "-1").with(admin)).andExpect(status().isBadRequest());
    }

    @Test void staleApplyKeepsTheReviewedPreviewAndFailureInHistory() throws Exception {
        var candidates = new MoodleImportMapper().map(List.of(record(35, 1, "CSS 777", "Example title")));
        when(source.load(AdminCatalogSource.Source.CACHE))
                .thenReturn(new AdminCatalogSource.Snapshot(null, 1, 1, 0, candidates));
        start(CHECK, "admin");
        var ready = awaitStatus("READY");
        courses.saveAndFlush(new Course("CSS 777", "Changed while checking"));
        var admin = user("admin").roles("ADMIN");
        String path = APPLY + ready.get("previewId").asString();
        mvc.perform(post(path).with(admin).with(csrf())).andExpect(status().isConflict());
        mvc.perform(get("/api/admin/catalog/history/" + ready.get("id").asString()).with(admin))
                .andExpect(jsonPath("$.entry.status").value("FAILED"))
                .andExpect(jsonPath("$.entry.message").value(org.hamcrest.Matchers.containsString("catalog changed")))
                .andExpect(jsonPath("$.preview.changes.courses[0]").value(org.hamcrest.Matchers.containsString("CSS 777")));
        assertEquals(0, offerings.count());
        mvc.perform(post(path).with(admin).with(csrf())).andExpect(status().isConflict());
    }

    private void start(String path, String owner) throws Exception {
        mvc.perform(post(java.net.URI.create(path)).with(user(owner).roles("ADMIN")).with(csrf()))
                .andExpect(status().isAccepted()).andExpect(jsonPath("$.status").value("RUNNING"));
    }

    private ResultActions check(String path, String owner) throws Exception {
        start(path, owner);
        String id = awaitStatus("READY").get("previewId").asString();
        return mvc.perform(get("/api/admin/catalog/preview/" + id).with(user(owner).roles("ADMIN")));
    }

    private ResultActions state() throws Exception {
        return mvc.perform(get("/api/admin/catalog/state").with(user("admin").roles("ADMIN"))).andExpect(status().isOk());
    }

    private JsonNode awaitStatus(String expected) throws Exception {
        var deadline = Instant.now().plusSeconds(10);
        JsonNode current;
        do {
            current = json.readTree(state().andReturn().getResponse().getContentAsString());
            if (expected.equals(current.get("status").asString())) return current;
            Thread.sleep(20);
        } while (Instant.now().isBefore(deadline));
        throw new AssertionError("Expected " + expected + " but got " + current);
    }
}
