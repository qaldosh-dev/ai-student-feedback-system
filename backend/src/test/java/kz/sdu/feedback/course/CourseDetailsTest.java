package kz.sdu.feedback.course;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.Set;
import java.time.OffsetDateTime;
import kz.sdu.feedback.FeedbackApplication;
import kz.sdu.feedback.course.entity.Course;
import kz.sdu.feedback.course.repository.CourseRepository;
import kz.sdu.feedback.teacher.entity.Teacher;
import kz.sdu.feedback.teacher.repository.TeacherRepository;
import kz.sdu.feedback.offering.entity.CourseOffering;
import kz.sdu.feedback.offering.repository.CourseOfferingRepository;
import kz.sdu.feedback.review.entity.Review;
import kz.sdu.feedback.review.moderation.ModerationResult;
import kz.sdu.feedback.review.repository.ReviewRepository;
import kz.sdu.feedback.user.entity.User;
import kz.sdu.feedback.user.entity.UserRole;
import kz.sdu.feedback.user.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(classes = FeedbackApplication.class, properties = {
        "spring.datasource.url=jdbc:h2:mem:course-details;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.username=sa", "spring.datasource.password=", "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.seed.enabled=false", "app.dev-accounts.enabled=false"
})
@AutoConfigureMockMvc
@Transactional
class CourseDetailsTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired CourseRepository courses;
    @Autowired TeacherRepository teachers;
    @Autowired CourseOfferingRepository offerings;
    @Autowired UserRepository users;
    @Autowired ReviewRepository reviews;
    @Autowired JdbcTemplate jdbc;
    Long courseId, emptyId, alexId, morganId, sameNameId;

    @BeforeEach void setup() {
        var course = courses.saveAndFlush(new Course("ABC 100", "Alpha Subject")); courseId = course.getId();
        var other = courses.saveAndFlush(new Course("XYZ 999", "Other Subject"));
        emptyId = courses.saveAndFlush(new Course("EMPTY 101", "Empty Subject")).getId();
        var alex = teachers.saveAndFlush(new Teacher("Alex Person", "Department", 201L)); alexId = alex.getId();
        var morgan = teachers.saveAndFlush(new Teacher("Morgan Person", null, 202L)); morganId = morgan.getId();
        var sameName = teachers.saveAndFlush(new Teacher("Morgan Person", null, 203L)); sameNameId = sameName.getId();
        var unrelated = teachers.saveAndFlush(new Teacher("Unrelated Person", null));
        offerings.saveAndFlush(new CourseOffering(alex, course, "Fall 2026", null, 101L));
        offerings.saveAndFlush(new CourseOffering(alex, course, "Fall 2026", null, 102L));
        offerings.saveAndFlush(new CourseOffering(alex, course, "Fall 2026", "15-P"));
        offerings.saveAndFlush(new CourseOffering(alex, course, "Spring 2025", "04-N"));
        offerings.saveAndFlush(new CourseOffering(morgan, course, "Fall 2026", null));
        offerings.saveAndFlush(new CourseOffering(sameName, course, "Fall 2026", null));
        offerings.saveAndFlush(new CourseOffering(unrelated, other, "Spring 2024", null));
        users.saveAndFlush(new User("private@feedback.test", "private-hash", Set.of(UserRole.TEACHER), true, alex));
    }

    @Test void publicDetailsExposeOnlySafeCourseAndRelatedTeachersWithDistinctTerms() throws Exception {
        var body = mvc.perform(get("/api/courses/" + courseId)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        var root = json.readTree(body);
        assertEquals(Set.of("courseId", "courseCode", "courseName", "publishedReviewCount", "teacherOfferings"), root.propertyNames());
        assertEquals(courseId, root.get("courseId").longValue());
        assertEquals("ABC 100", root.get("courseCode").stringValue());
        assertEquals("Alpha Subject", root.get("courseName").stringValue());
        var rows = root.get("teacherOfferings");
        assertEquals(4, rows.size());
        assertEquals(0, root.get("publishedReviewCount").longValue());
        for (var row : rows) assertEquals(Set.of("teacherId", "teacherName", "academicTerm", "averageRating", "publishedReviewCount"), row.propertyNames());
        assertEquals(alexId, rows.get(0).get("teacherId").longValue());
        assertEquals("Alex Person", rows.get(0).get("teacherName").stringValue());
        assertEquals("Spring 2025", rows.get(0).get("academicTerm").stringValue());
        assertEquals(alexId, rows.get(1).get("teacherId").longValue());
        assertEquals("Fall 2026", rows.get(1).get("academicTerm").stringValue());
        assertEquals(morganId, rows.get(2).get("teacherId").longValue());
        assertEquals(sameNameId, rows.get(3).get("teacherId").longValue());
        // Same display name never merges different Teacher identities.
        assertEquals("Morgan Person", rows.get(2).get("teacherName").stringValue());
        assertEquals("Morgan Person", rows.get(3).get("teacherName").stringValue());
        for (String forbidden : new String[]{"Unrelated Person", "Spring 2024", "15-P", "04-N", "private@", "private-hash",
                "Department", "moodle", "roles", "linkedTeacher", "schedule", "verifiedCourse"}) {
            assertFalse(body.contains(forbidden), forbidden);
        }
        assertEquals(body, mvc.perform(get("/api/courses/" + courseId)).andReturn().getResponse().getContentAsString());
        assertEquals(7, offerings.count()); assertEquals(4, teachers.count()); assertEquals(3, courses.count());
    }

    @Test void reviewStatsUsePublishedFeedbackAcrossTermsWithoutDuplicatingCourseTotals() throws Exception {
        var author = users.saveAndFlush(new User("reviewer@feedback.test", "unused", Set.of(UserRole.STUDENT), true, null));
        var alexOfferings = offerings.findAll().stream().filter(o -> o.getTeacher().getId().equals(alexId)).toList();
        var fall = alexOfferings.stream().filter(o -> o.getSemester().equals("Fall 2026")).findFirst().orElseThrow();
        var spring = alexOfferings.stream().filter(o -> o.getSemester().equals("Spring 2025")).findFirst().orElseThrow();
        var unrelated = offerings.findAll().stream().filter(o -> !o.getCourse().getId().equals(courseId)).findFirst().orElseThrow();
        for (var review : java.util.List.of(
                new Review(author, fall, "2026-2027 1 term", 5, "First feedback"),
                new Review(author, spring, "2024-2025 2 term", 3, "Second feedback"),
                new Review(author, unrelated, "Spring 2024", 1, "Another course"))) {
            review.completeModeration(new ModerationResult(ModerationResult.Decision.ACCEPT, Set.of()));
            reviews.saveAndFlush(review);
        }
        reviews.saveAndFlush(new Review(author, fall, "2025-2026 1 term", 1, "Private pending feedback"));
        mvc.perform(get("/api/courses/" + courseId)).andExpect(status().isOk())
                .andExpect(jsonPath("$.publishedReviewCount").value(2))
                .andExpect(jsonPath("$.teacherOfferings[0].publishedReviewCount").value(2))
                .andExpect(jsonPath("$.teacherOfferings[1].publishedReviewCount").value(2))
                .andExpect(jsonPath("$.teacherOfferings[1].averageRating").value(4.0))
                .andExpect(jsonPath("$.teacherOfferings[2].publishedReviewCount").value(0));
    }

    @Test void validCourseWithoutOfferingsReturnsEmptyList() throws Exception {
        mvc.perform(get("/api/courses/" + emptyId)).andExpect(status().isOk())
                .andExpect(jsonPath("$.courseName").value("Empty Subject"))
                .andExpect(jsonPath("$.teacherOfferings.length()").value(0));
    }

    @ParameterizedTest @ValueSource(strings = {"999999", "0", "-1", "abc", "1.5", "999999999999999999999999"})
    void nonexistentOrInvalidCourseReturnsSafe404(String id) throws Exception {
        mvc.perform(get("/api/courses/" + id)).andExpect(status().isNotFound())
                .andExpect(content().json("{\"message\":\"Course not found.\"}"));
    }

    @ParameterizedTest @ValueSource(strings = {"STUDENT", "TEACHER", "ADMIN"})
    void publicDetailsAllowEveryRole(String role) throws Exception {
        mvc.perform(get("/api/courses/" + courseId).with(user("any@feedback.test").roles(role))).andExpect(status().isOk());
    }

    @Test void existingBrowseSearchAndLinkedFilteringStillWork() throws Exception {
        mvc.perform(get("/api/courses")).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(3));
        for (String query : new String[]{" abc ", "ALPHA"}) {
            mvc.perform(get("/api/courses").param("q", query)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].id").value(courseId));
        }
        mvc.perform(get("/api/courses").param("teacherQ", "morgan")).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].id").value(courseId));
        mvc.perform(get("/api/courses").param("q", "xyz").param("teacherQ", "alex"))
                .andExpect(status().isOk()).andExpect(content().json("[]"));
        mvc.perform(get("/api/teachers").param("courseQ", "abc")).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(3));
    }

    @Test void catalogSortsByPublishedCountOrLatestPublicationAndKeepsUnreviewedLast() throws Exception {
        var author = users.saveAndFlush(new User("catalog-reviewer@feedback.test", "unused", Set.of(UserRole.STUDENT), true, null));
        var alex = offerings.findAll().stream().filter(o -> o.getTeacher().getId().equals(alexId)).findFirst().orElseThrow();
        var morgan = offerings.findAll().stream().filter(o -> o.getTeacher().getId().equals(morganId)).findFirst().orElseThrow();
        var other = offerings.findAll().stream().filter(o -> !o.getCourse().getId().equals(courseId)).findFirst().orElseThrow();
        publish(author, alex, "Fall 2026", "2026-10-01T12:00:00Z");
        publish(author, morgan, "Spring 2025", "2026-10-02T12:00:00Z");
        publish(author, other, "Spring 2024", "2026-10-03T12:00:00Z");
        var privateReview = new Review(author, alex, "Private term", 1, "Unpublished feedback");
        privateReview.completeModeration(new ModerationResult(ModerationResult.Decision.NEEDS_CORRECTION,
                Set.of(kz.sdu.feedback.review.moderation.ModerationCategory.PERSONAL_INFORMATION)));
        reviews.saveAndFlush(privateReview);

        mvc.perform(get("/api/courses").param("sort", "REVIEW_COUNT_DESC"))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].code").value("ABC 100"))
                .andExpect(jsonPath("$[0].publishedReviewCount").value(2))
                .andExpect(jsonPath("$[1].code").value("XYZ 999")).andExpect(jsonPath("$[1].publishedReviewCount").value(1))
                .andExpect(jsonPath("$[2].id").value(emptyId)).andExpect(jsonPath("$[2].publishedReviewCount").value(0));
        mvc.perform(get("/api/courses").param("sort", "RECENTLY_REVIEWED"))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].code").value("XYZ 999"))
                .andExpect(jsonPath("$[1].code").value("ABC 100")).andExpect(jsonPath("$[2].id").value(emptyId));
        mvc.perform(get("/api/courses").param("q", "alpha").param("teacherQ", "morgan").param("sort", "REVIEW_COUNT_DESC"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].publishedReviewCount").value(2));
        mvc.perform(get("/api/courses").param("sort", "unsupported")).andExpect(status().isBadRequest());
    }

    private void publish(User author, CourseOffering offering, String term, String publishedAt) {
        var review = new Review(author, offering, term, 4, "Synthetic feedback");
        review.completeModeration(new ModerationResult(ModerationResult.Decision.ACCEPT, Set.of()));
        var id = reviews.saveAndFlush(review).getId();
        jdbc.update("update reviews set moderated_at = ? where id = ?", OffsetDateTime.parse(publishedAt), id);
    }

    @Test void teacherProfileStillReturnsCourseIdsAndDistinctTermsForNavigation() throws Exception {
        mvc.perform(get("/api/teachers/" + alexId)).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Alex Person"))
                .andExpect(jsonPath("$.courseOfferings.length()").value(2))
                .andExpect(jsonPath("$.courseOfferings[0].courseId").value(courseId))
                .andExpect(jsonPath("$.courseOfferings[0].academicTerm").value("Spring 2025"))
                .andExpect(jsonPath("$.courseOfferings[1].academicTerm").value("Fall 2026"));
    }
}
