package kz.sdu.feedback.review.service;

import java.util.Comparator;
import java.util.List;
import java.util.TreeSet;
import kz.sdu.feedback.offering.repository.CourseOfferingRepository;
import kz.sdu.feedback.review.dto.PublicFeedbackResponse;
import kz.sdu.feedback.review.dto.PublicFeedbackResponse.Target;
import kz.sdu.feedback.review.repository.ReviewRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class PublicFeedbackService {
    private final CourseOfferingRepository offerings;
    private final ReviewRepository reviews;

    public PublicFeedbackService(CourseOfferingRepository offerings, ReviewRepository reviews) {
        this.offerings = offerings;
        this.reviews = reviews;
    }

    @Transactional(readOnly = true)
    public PublicFeedbackResponse feedback(Long teacherId, Long courseId, Long offeringId, String term) {
        var relationship = offerings.findFeedbackOfferings(teacherId, courseId);
        if (relationship.isEmpty()) throw notFound();
        var publishedTargets = new TreeSet<Target>(Comparator.comparing(Target::academicTerm).reversed()
                .thenComparing(Target::courseOfferingId));
        for (var row : reviews.findPublicTargets(teacherId, courseId))
            publishedTargets.add(new Target(row.getCourseOfferingId(), row.getAcademicTerm()));

        if (offeringId != null && term == null) throw notFound();
        String selectedTerm = term;
        Long selectedId = null;
        if (term != null) {
            var matches = publishedTargets.stream().filter(target -> target.academicTerm().equals(term)
                    && (offeringId == null || target.courseOfferingId().equals(offeringId))).toList();
            if (matches.size() == 1) {
                selectedId = matches.getFirst().courseOfferingId();
            } else if (matches.isEmpty()) {
                // Old catalog links may point to a term with no published feedback.
                var catalogMatches = relationship.stream().filter(row -> row.getAcademicTerm().equals(term)
                        && (offeringId == null || row.getCourseOfferingId().equals(offeringId))).toList();
                if (catalogMatches.isEmpty()) throw notFound();
                if (offeringId == null) selectedTerm = null;
                else selectedId = offeringId;
            }
        }
        if (selectedTerm == null && publishedTargets.size() == 1) {
            var target = publishedTargets.getFirst();
            selectedTerm = target.academicTerm();
            selectedId = target.courseOfferingId();
        }
        List<PublicFeedbackResponse.Feedback> feedback = selectedId == null ? List.of() :
                reviews.findPublicFeedback(selectedId, selectedTerm).stream().map(row ->
                        new PublicFeedbackResponse.Feedback(row.getRating(), row.getText(), row.getPublishedAt())).toList();
        var catalog = relationship.getFirst();
        return new PublicFeedbackResponse(teacherId, catalog.getTeacherName(), courseId, catalog.getCourseCode(),
                catalog.getCourseName(), selectedId, selectedTerm, List.copyOf(publishedTargets), feedback);
    }

    private ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Feedback selection not found.");
    }
}
