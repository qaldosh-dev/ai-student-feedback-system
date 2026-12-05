package kz.sdu.feedback.moodle;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.io.IOException;
import java.net.http.HttpConnectTimeoutException;
import java.util.List;
import java.util.UUID;
import kz.sdu.feedback.FeedbackApplication;
import kz.sdu.feedback.course.entity.Course;
import kz.sdu.feedback.course.repository.CourseRepository;
import kz.sdu.feedback.teacher.repository.TeacherRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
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
    private static final String CHECK = "/api/admin/catalog/preview?from=CACHE";
    private static final String APPLY = "/api/admin/catalog/apply/";
    private static final String SKIP = "/api/admin/catalog/skip-conflicts/";

    @Test void adminAndCsrfRequiredForBothActions() throws Exception {
        for (String path : List.of(CHECK, APPLY + UUID.randomUUID(), SKIP + UUID.randomUUID())) {
            mvc.perform(post(path).with(csrf())).andExpect(status().isUnauthorized());
            for (String role : List.of("STUDENT", "TEACHER")) {
                mvc.perform(post(path).with(csrf()).with(user("user").roles(role))).andExpect(status().isForbidden());
            }
            mvc.perform(post(path).with(user("admin").roles("ADMIN"))).andExpect(status().isForbidden());
        }
        verifyNoInteractions(source);
    }

    @Test
    @Transactional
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
        var original = mvc.perform(post(CHECK).session(session).with(admin).with(csrf()))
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
        assertEquals(beforeTeachers + 1, teachers.count());
        assertEquals(beforeCourses + 1, courses.count());
        assertEquals("Statistics", courses.findAll().stream().filter(course -> course.getCode().equals("SDS 204"))
                .findFirst().orElseThrow().getName());
    }

    private static MoodleCourseRecord record(long offering, long teacher, String code, String name) {
        return new MoodleCourseRecord("Teacher " + teacher, code, name, "Fall 2026", offering, 0, code + " " + name, teacher);
    }

    @Test void appliesOnlySessionOwnedPreviewOnceAndFreshPreviewIsIdempotent() throws Exception {
        var candidates = new MoodleImportMapper().map(List.of(new MoodleCourseRecord(
                "Teacher", "CSS 101", "Example", "Fall 2026", 10L, 0, "CSS 101 Example", 1L)));
        when(source.load(AdminCatalogSource.Source.CACHE)).thenReturn(new AdminCatalogSource.Snapshot(
                "2026-09-01T00:00:00Z", 1, 2, 1, candidates));
        var session = new MockHttpSession();
        var result = mvc.perform(post(CHECK).session(session).with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.skippedCards").value(1))
                .andExpect(jsonPath("$.changes.summary.teachersCreated").value(1)).andReturn();
        assertEquals(0, teachers.count());
        String path = APPLY + json.readTree(result.getResponse().getContentAsString()).get("id").asString();
        mvc.perform(post(path).with(user("other").roles("ADMIN")).with(csrf())).andExpect(status().isConflict());
        mvc.perform(post(path).session(session).with(user("other").roles("ADMIN")).with(csrf())).andExpect(status().isConflict());
        mvc.perform(post(path).session(session).with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.summary.offeringsCreated").value(1));
        mvc.perform(post(path).session(session).with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isConflict());
        mvc.perform(post(CHECK).session(session).with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(jsonPath("$.changes.summary.offeringsCreated").value(0));
    }

    @Test void failedSourceDoesNotCreateUsablePreviewOrExposeFilesystemDetails() throws Exception {
        when(source.load(AdminCatalogSource.Source.CACHE)).thenThrow(new IOException("private-path"));
        mvc.perform(post(CHECK).with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.message").value(
                        org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("private-path"))));
    }

    @Test void liveConnectionTimeoutHasItsOwnMessage() throws Exception {
        when(source.load(AdminCatalogSource.Source.LIVE)).thenThrow(
                new IOException("Moodle page 0 failed", new HttpConnectTimeoutException("connect timed out")));
        mvc.perform(post("/api/admin/catalog/preview?from=LIVE").with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.message").value(
                        "The connection to public SDU Moodle timed out. Try again when the site is reachable."));
    }
}
