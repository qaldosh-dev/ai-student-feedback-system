package kz.sdu.feedback.course.dto;

public record CourseResponse(Long id, String code, String name, long publishedReviewCount) {
}
