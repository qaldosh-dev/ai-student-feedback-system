package kz.sdu.feedback.course.service;

import java.util.List;
import java.util.function.Function;
import java.util.stream.Collectors;
import kz.sdu.feedback.course.dto.CourseResponse;
import kz.sdu.feedback.course.dto.CourseDetailsResponse;
import kz.sdu.feedback.moodle.CatalogTerms.Filter;
import kz.sdu.feedback.offering.repository.CourseOfferingRepository;
import kz.sdu.feedback.course.repository.CourseRepository;
import kz.sdu.feedback.review.repository.ReviewRepository;
import kz.sdu.feedback.review.repository.ReviewRepository.PublishedCourseTeacherRating;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@Service
public class CourseService {
    public enum CatalogSort { DEFAULT, REVIEW_COUNT_DESC, RECENTLY_REVIEWED }

    private final CourseRepository courseRepository;
    private final CourseOfferingRepository offerings;
    private final ReviewRepository reviews;

    public CourseService(CourseRepository courseRepository, CourseOfferingRepository offerings, ReviewRepository reviews) {
        this.courseRepository = courseRepository;
        this.offerings = offerings;
        this.reviews = reviews;
    }

    @Transactional(readOnly = true)
    public CourseDetailsResponse getDetails(Long courseId, Filter filter) {
        var course = courseRepository.findById(courseId).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "Course not found."));
        var stats = reviews.findPublishedCourseTeacherRatings(courseId);
        var byTeacher = stats.stream().collect(Collectors.toMap(PublishedCourseTeacherRating::getTeacherId, Function.identity()));
        var teachers = offerings.findCourseTeachers(courseId).stream().filter(row -> filter.matches(row.getAcademicTerm())).map(row -> {
            var rating = byTeacher.get(row.getTeacherId());
            return new CourseDetailsResponse.TeacherTerm(row.getTeacherId(), row.getTeacherName(), row.getAcademicTerm(),
                    rating == null ? null : rating.getAverageRating(), rating == null ? 0 : rating.getPublishedReviewCount());
        }).toList();
        long reviewCount = stats.stream().mapToLong(PublishedCourseTeacherRating::getPublishedReviewCount).sum();
        return new CourseDetailsResponse(course.getId(), course.getCode(), course.getName(), reviewCount, teachers);
    }

    @Transactional(readOnly = true)
    public List<CourseResponse> getCourses(String query, String teacherQuery, CatalogSort sort, Filter filter) {
        String search = query == null ? "" : query.strip();
        String teacherSearch = teacherQuery == null ? "" : teacherQuery.strip();
        return courseRepository.findCatalogCourses(search, teacherSearch, sort.name(), filter.term(), filter.alias()).stream()
                .map(course -> new CourseResponse(course.getId(), course.getCode(), course.getName(),
                        course.getPublishedReviewCount()))
                .toList();
    }
}
