package kz.sdu.feedback.review.service;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.stream.IntStream;
import kz.sdu.feedback.review.dto.TeacherAnalyticsResponse;
import kz.sdu.feedback.review.dto.TeacherAnalyticsResponse.CourseOption;
import kz.sdu.feedback.review.dto.TeacherFeedbackResponse;
import kz.sdu.feedback.review.dto.TeacherFeedbackResponse.Feedback;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Synthetic examples for the exam account. IDs are local to this fixture. */
public final class TeacherDemo {
    private TeacherDemo() {}
    public static final String EMAIL = "lyazzat@feedback.test";
    private static final String TERM = "Fall 2026 (demo)";
    static final List<TeacherFeedbackResponse> GROUPS = List.of(
            new TeacherFeedbackResponse(1L, "INF 451", "Project management information system", TERM, List.of(
                    sample(0, 5, "The case study made it easy to connect project scope with the work breakdown structure."),
                    sample(1, 5, "Building a schedule from a realistic project helped me understand dependencies and the critical path."),
                    sample(2, 5, "I liked how the instructor connected the risk register to the same project we planned in class."),
                    sample(3, 5, "Using one case throughout the course showed how decisions about scope affected the schedule later."),
                    sample(4, 5, "The worked example made the difference between a milestone and a task clear."),
                    sample(5, 5, "The project planning exercise helped our team assign ownership and spot unclear responsibilities."),
                    sample(6, 5, "Applying the planning tools to a real case made the grading feedback easy to understand."),
                    sample(7, 5, "The project case gave me a practical way to see how a small delay can affect the whole timeline."),
                    sample(8, 5, "I could reuse the planning framework from the case study in our group project."),
                    sample(9, 5, "Revisiting the project case during the risk lesson tied the course topics together."),
                    sample(10, 4, "The project cases were practical. One more worked example of critical path calculations would help before the quiz."),
                    sample(11, 4, "I liked building the project schedule. A short recap of task dependencies would help before the independent exercise."),
                    sample(12, 4, "The case study made the work breakdown structure useful. A sample completed version would make the first assignment clearer."),
                    sample(13, 4, "The project examples were relevant. I would appreciate a few more minutes to review why the sample schedule changed."),
                    sample(14, 4, "The planning exercise prepared us for the project. It would help to see one extra example of how a late task changes the critical path."))),
            new TeacherFeedbackResponse(2L, "SOE 202", "Introduction to Software engineering and process", TERM, List.of(
                    sample(0, 5, "The practical case showed how the ideas from the lecture apply to a real team project."),
                    sample(1, 5, "Working through a scenario in class made the assignment expectations clear."),
                    sample(2, 5, "I could use the case from class to explain our team's choices in the assignment."),
                    sample(3, 4, "The real-world example was useful. A second worked example before the independent task would help."),
                    sample(4, 4, "The case exercise helped me understand the topic. A short walkthrough of the completed example would make it easier to revise."))));

    private static Feedback sample(int day, int rating, String text) {
        return new Feedback(rating, text, Instant.parse("2026-12-10T12:00:00Z").minus(day, ChronoUnit.DAYS));
    }

    public static List<TeacherFeedbackResponse> examples() { return GROUPS; }

    static TeacherAnalyticsResponse scope(Long id, String term) {
        var courses = GROUPS.stream().map(g -> new CourseOption(g.courseOfferingId(), g.courseCode(),
                g.courseName(), List.of(TERM))).toList();
        if ((term != null && (id == null || !TERM.equals(term)))
                || (id != null && courses.stream().noneMatch(c -> c.courseId().equals(id)))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Demo selection not found.");
        }
        return new TeacherAnalyticsResponse(courses, id == null ? courses.getFirst().courseId() : id, TERM, true, true);
    }

    static TeacherAnalyticsService.SentimentInput input(Long id, String term) {
        var course = scope(id, term).courses().stream().filter(c -> c.courseId().equals(id)).findFirst().orElseThrow();
        var feedback = GROUPS.stream().filter(g -> g.courseOfferingId().equals(id)).findFirst().orElseThrow().feedback();
        var reviews = IntStream.range(0, feedback.size()).mapToObj(i -> {
            var item = feedback.get(i);
            return new TeacherAnalyticsService.AnalysisReview(i + 1, item.rating(), item.text(), item.publishedAt());
        }).toList();
        // Negative namespace keeps demo snapshots separate from database-generated teacher IDs.
        return new TeacherAnalyticsService.SentimentInput(-1L, course, TERM, reviews);
    }
}
