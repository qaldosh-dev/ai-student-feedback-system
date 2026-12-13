package kz.sdu.feedback.review.service;

import java.util.*;
import kz.sdu.feedback.auth.dto.CurrentUser;
import kz.sdu.feedback.auth.service.AccountDetailsService;
import kz.sdu.feedback.offering.repository.CourseOfferingRepository;
import kz.sdu.feedback.review.dto.TeacherAnalyticsResponse;
import kz.sdu.feedback.review.dto.TeacherAnalyticsResponse.CourseOption;
import kz.sdu.feedback.review.repository.ReviewRepository;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class TeacherAnalyticsService {
    private final AccountDetailsService accounts;
    private final CourseOfferingRepository offerings;
    private final ReviewRepository reviews;
    public TeacherAnalyticsService(AccountDetailsService accounts, CourseOfferingRepository offerings, ReviewRepository reviews) {
        this.accounts = accounts; this.offerings = offerings; this.reviews = reviews;
    }

    @Transactional(readOnly = true)
    public TeacherAnalyticsResponse scope(String authenticatedEmail, Long courseId, String term) {
        Long teacherId = linkedTeacherId(authenticatedEmail);
        if (TeacherDemo.EMAIL.equals(authenticatedEmail)) return TeacherDemo.scope(courseId, term);
        return scope(teacherId, courseId, term);
    }

    // Finish database reads before the sentiment service calls the external provider.
    @Transactional(readOnly = true)
    public SentimentInput sentimentInput(String authenticatedEmail, Long courseId, String term) {
        Long teacherId = linkedTeacherId(authenticatedEmail);
        if (courseId == null || term == null) throw invalidScope();
        if (TeacherDemo.EMAIL.equals(authenticatedEmail)) return TeacherDemo.input(courseId, term);
        var scope = scope(teacherId, courseId, term);
        var course = scope.courses().stream().filter(option -> option.courseId().equals(courseId)).findFirst().orElseThrow();
        // Saved catalog selections can open the dashboard, but an analysis request uses its exact term.
        return new SentimentInput(teacherId, course, term,
                // One extra item detects the extreme safety ceiling. Providers reject the entire
                // analysis above that ceiling; this prefix is NEVER presented as a complete result.
                reviews.findPublishedAnalysisReviews(teacherId, courseId, term,
                        org.springframework.data.domain.PageRequest.of(0, kz.sdu.feedback.gemini.GeminiWork.MAX_REVIEWS + 1))
                        .stream().map(row -> new AnalysisReview(row.getId(), row.getRating(), row.getText(), row.getPublishedAt())).toList());
    }

    public record AnalysisReview(long id, int rating, String text, java.time.Instant publishedAt) {}

    public record SentimentInput(Long teacherId, CourseOption course, String term, List<AnalysisReview> reviews) {
        public List<String> texts() {
            return reviews.stream().map(AnalysisReview::text).toList();
        }
        public boolean privacyThresholdMet() {
            return AnalyticsPrivacyPolicy.thresholdMet(reviews.size());
        }
    }

    private Long linkedTeacherId(String authenticatedEmail) {
        CurrentUser account;
        try { account = accounts.currentUser(authenticatedEmail); }
        catch (UsernameNotFoundException missing) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in required.");
        }
        if (account.linkedTeacher() == null)
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "No teacher profile is linked to this account.");
        return account.linkedTeacher().id();
    }

    private TeacherAnalyticsResponse scope(Long teacherId, Long courseId, String term) {
        var catalog = offerings.findProfileCourses(teacherId);
        var published = new HashMap<Long, NavigableMap<String, Long>>();
        for (var row : reviews.findPublishedAnalyticsTerms(teacherId)) {
            published.computeIfAbsent(row.getCourseId(), ignored -> new TreeMap<>(Comparator.reverseOrder()))
                    .put(row.getAcademicTerm(), row.getReviewCount());
        }

        var catalogTerms = new LinkedHashMap<Long, SortedSet<String>>();
        var identities = new LinkedHashMap<Long, CourseOfferingRepository.ProfileCourseTerm>();
        for (var row : catalog) {
            identities.putIfAbsent(row.getCourseId(), row);
            catalogTerms.computeIfAbsent(row.getCourseId(), ignored -> new TreeSet<>(Comparator.reverseOrder())).add(row.getAcademicTerm());
        }
        var courses = identities.values().stream().map(row -> {
            var feedbackTerms = published.get(row.getCourseId());
            var selectable = feedbackTerms == null ? catalogTerms.get(row.getCourseId()) : feedbackTerms.navigableKeySet();
            return new CourseOption(row.getCourseId(), row.getCourseCode(), row.getCourseName(), List.copyOf(selectable));
        }).toList();
        if (courses.isEmpty()) {
            if (courseId != null || term != null) throw invalidScope();
            return new TeacherAnalyticsResponse(List.of(), null, null, false, false);
        }
        if (courseId == null && term != null) throw invalidScope();
        var selected = courseId == null ? courses.getFirst() : courses.stream()
                .filter(course -> course.courseId().equals(courseId)).findFirst().orElseThrow(TeacherAnalyticsService::invalidScope);
        boolean explicitlySelectable = term != null && selected.academicTerms().contains(term);
        if (term != null && !explicitlySelectable && !catalogTerms.get(selected.courseId()).contains(term)) throw invalidScope();
        Map<String, Long> feedback = published.containsKey(selected.courseId()) ? published.get(selected.courseId()) : Map.of();
        String selectedTerm = explicitlySelectable ? term : selected.academicTerms().stream()
                .filter(option -> AnalyticsPrivacyPolicy.thresholdMet(feedback.getOrDefault(option, 0L)))
                .findFirst().orElseGet(() -> selected.academicTerms().getFirst());
        long count = feedback.getOrDefault(selectedTerm, 0L);
        return new TeacherAnalyticsResponse(courses, selected.courseId(), selectedTerm,
                count > 0, AnalyticsPrivacyPolicy.thresholdMet(count));
    }

    private static ResponseStatusException invalidScope() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Analytics selection not found.");
    }
}
