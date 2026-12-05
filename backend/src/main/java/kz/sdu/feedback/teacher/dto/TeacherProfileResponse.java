package kz.sdu.feedback.teacher.dto;

import java.util.List;

/** Public catalog rows with a published review count for each course across its terms. */
public record TeacherProfileResponse(Long id, String name, String department, List<CourseTerm> courseOfferings) {
    public record CourseTerm(Long courseId, String courseCode, String courseName, String academicTerm,
                             long publishedReviewCount) { }
}
