package kz.sdu.feedback.teacher.service;

import java.util.List;
import java.util.stream.Collectors;
import kz.sdu.feedback.teacher.dto.TeacherResponse;
import kz.sdu.feedback.teacher.dto.TeacherSort;
import kz.sdu.feedback.teacher.dto.TeacherProfileResponse;
import kz.sdu.feedback.moodle.CatalogTerms.Filter;
import kz.sdu.feedback.offering.repository.CourseOfferingRepository;
import kz.sdu.feedback.review.repository.ReviewRepository;
import kz.sdu.feedback.review.repository.ReviewRepository.PublishedCourseReviewCount;
import kz.sdu.feedback.teacher.repository.TeacherRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@Service
public class TeacherService {
    private final TeacherRepository teacherRepository;
    private final CourseOfferingRepository offerings;
    private final ReviewRepository reviews;

    public TeacherService(TeacherRepository teacherRepository, CourseOfferingRepository offerings, ReviewRepository reviews) {
        this.teacherRepository = teacherRepository;
        this.offerings = offerings;
        this.reviews = reviews;
    }

    @Transactional(readOnly = true)
    public TeacherProfileResponse getProfile(Long teacherId, Filter filter) {
        var teacher = teacherRepository.findById(teacherId).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "Teacher not found."));
        var reviewCounts = reviews.findPublishedCourseReviewCounts(teacherId).stream()
                .collect(Collectors.toMap(PublishedCourseReviewCount::getCourseId, PublishedCourseReviewCount::getPublishedReviewCount));
        var courses = offerings.findProfileCourses(teacherId).stream().filter(row -> filter.matches(row.getAcademicTerm()))
                .map(row -> new TeacherProfileResponse.CourseTerm(
                row.getCourseId(), row.getCourseCode(), row.getCourseName(), row.getAcademicTerm(),
                reviewCounts.getOrDefault(row.getCourseId(), 0L))).toList();
        return new TeacherProfileResponse(teacher.getId(), teacher.getName(), teacher.getDepartment(), courses);
    }

    @Transactional(readOnly = true)
    public List<TeacherResponse> getTeachers(String query, String courseQuery, TeacherSort order) {
        return getTeachers(query, courseQuery, order, new Filter("", ""));
    }

    @Transactional(readOnly = true)
    public List<TeacherResponse> getTeachers(String query, String courseQuery, TeacherSort order, Filter filter) {
        String search = query == null ? "" : query.strip();
        String courseSearch = courseQuery == null ? "" : courseQuery.strip();
        return teacherRepository.findCatalogTeachers(search, courseSearch, order.name(), filter.term(), filter.alias()).stream()
                .map(teacher -> new TeacherResponse(
                        teacher.getId(), teacher.getName(), teacher.getDepartment(),
                        teacher.getAverageRating(), teacher.getPublishedReviewCount()))
                .toList();
    }
}
