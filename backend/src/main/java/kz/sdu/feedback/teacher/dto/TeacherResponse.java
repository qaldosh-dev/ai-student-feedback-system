package kz.sdu.feedback.teacher.dto;

public record TeacherResponse(Long id, String name, String department,
                              Double averageRating, long publishedReviewCount) {
}
