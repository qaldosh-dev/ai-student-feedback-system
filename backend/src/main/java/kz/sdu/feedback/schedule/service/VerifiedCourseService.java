package kz.sdu.feedback.schedule.service;

import java.util.*;
import kz.sdu.feedback.course.entity.Course;
import kz.sdu.feedback.course.repository.CourseRepository;
import kz.sdu.feedback.teacher.entity.Teacher;
import kz.sdu.feedback.teacher.repository.TeacherRepository;
import kz.sdu.feedback.offering.entity.CourseOffering;
import kz.sdu.feedback.offering.repository.CourseOfferingRepository;
import kz.sdu.feedback.schedule.dto.VerifiedCourseResponse;
import kz.sdu.feedback.schedule.entity.*;
import kz.sdu.feedback.schedule.entity.PendingCatalogVerification.Reason;
import kz.sdu.feedback.schedule.repository.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class VerifiedCourseService {
    private final ScheduleUploadService schedules;
    private final ScheduleUploadRepository uploads;
    private final ExtractedScheduleEntryRepository entries;
    private final VerifiedCourseRepository verified;
    private final PendingCatalogVerificationRepository pending;
    private final CatalogVerificationDecisionRepository decisions;
    private final CourseRepository courses;
    private final TeacherRepository teachers;
    private final CourseOfferingRepository offerings;

    public VerifiedCourseService(ScheduleUploadService schedules, ScheduleUploadRepository uploads,
            ExtractedScheduleEntryRepository entries, VerifiedCourseRepository verified,
            CourseRepository courses, TeacherRepository teachers, CourseOfferingRepository offerings,
            PendingCatalogVerificationRepository pending, CatalogVerificationDecisionRepository decisions) {
        this.schedules = schedules; this.uploads = uploads; this.entries = entries; this.verified = verified;
        this.courses = courses; this.teachers = teachers; this.offerings = offerings;
        this.pending = pending;
        this.decisions = decisions;
    }

    /** Lazily reconcile derived matches. Source entries and catalog records are never changed here. */
    @Transactional
    public List<VerifiedCourseResponse> list(String authenticatedEmail) {
        var owner = schedules.requireStudent(authenticatedEmail);
        // One snapshot per request is sufficient for this small catalog; no per-entry catalog queries.
        var catalogCourses = courses.findAll();
        var catalogTeachers = teachers.findAll();
        var catalogOfferings = offerings.findAll();
        var result = new ArrayList<VerifiedCourseResponse>();
        var owned = uploads.findByUserIdOrderByUploadedAtDescIdDesc(owner.getId());
        // Same lock as extraction; ascending order avoids deadlocks between simultaneous reads.
        for (var id : owned.stream().map(ScheduleUpload::getId).sorted().toList()) {
            var upload = uploads.findForExtraction(id).orElseThrow();
            if (!upload.getUser().getId().equals(owner.getId())) continue;
            if (upload.getStatus() != ScheduleUpload.Status.VALID) {
                verified.deleteForUpload(id);
                pending.deleteForUpload(id);
                continue;
            }
            var existing = new HashMap<Long, VerifiedCourse>();
            verified.findBySourceEntryScheduleUploadId(id).forEach(v -> existing.put(v.getSourceEntry().getId(), v));
            var unresolved = new HashMap<Long, PendingCatalogVerification>();
            pending.findBySourceEntryScheduleUploadId(id).forEach(p -> unresolved.put(p.getSourceEntry().getId(), p));
            var reviewed = new HashMap<Long, CatalogVerificationDecision>();
            decisions.findForUpload(id).forEach(d -> reviewed.put(d.getSourceEntryId(), d));
            for (var entry : entries.findForDisplay(id)) {
                var decision = reviewed.get(entry.getId());
                if (decision != null && decision.getCourseOffering() == null) continue;
                if (decision != null && !compatible(entry, decision.getCourseOffering())) {
                    decisions.delete(decision);
                    decision = null;
                }
                var previous = existing.remove(entry.getId());
                var outcome = decision == null ? match(entry, catalogCourses, catalogTeachers, catalogOfferings,
                        previous == null ? null : previous.getCourseOffering()) : MatchResult.verified(decision.getCourseOffering());
                var match = outcome.offering();
                var previousPending = unresolved.remove(entry.getId());
                if (previous != null && (match == null || !previous.getCourseOffering().getId().equals(match.getId()))) {
                    verified.delete(previous);
                    verified.flush(); // Free the unique source-entry key before a replacement.
                    previous = null;
                }
                if (match != null) {
                    if (previousPending != null) {
                        pending.delete(previousPending);
                        pending.flush();
                    }
                    var row = previous == null ? verified.save(new VerifiedCourse(entry, match)) : previous;
                    result.add(VerifiedCourseResponse.from(row));
                } else if (previousPending == null) {
                    pending.save(new PendingCatalogVerification(entry, outcome.reason()));
                } else {
                    previousPending.updateReason(outcome.reason());
                }
            }
            verified.deleteAll(existing.values());
            pending.deleteAll(unresolved.values());
        }
        result.sort(Comparator.comparing(VerifiedCourseResponse::academicTerm)
                .thenComparing(VerifiedCourseResponse::courseCode).thenComparing(VerifiedCourseResponse::teacherName)
                .thenComparing(VerifiedCourseResponse::groupSection).thenComparing(VerifiedCourseResponse::sourceEntryId));
        return result;
    }

    private MatchResult match(ExtractedScheduleEntry entry, List<Course> courses,
                                 List<Teacher> teachers, List<CourseOffering> offerings, CourseOffering previous) {
        if (!complete(entry))
            return MatchResult.pending(Reason.INCOMPLETE_ENTRY);
        var courseMatches = courses.stream().filter(c -> normalize(c.getCode()).equals(normalize(entry.getCourseCode()))).toList();
        var teacherMatches = teachers.stream().filter(t -> normalize(t.getName()).equals(normalize(entry.getTeacherName()))).toList();
        if (courseMatches.isEmpty() && teacherMatches.isEmpty()) return MatchResult.pending(Reason.COURSE_AND_TEACHER_NOT_FOUND);
        if (courseMatches.isEmpty()) return MatchResult.pending(Reason.COURSE_NOT_FOUND);
        if (courseMatches.size() != 1) return MatchResult.pending(Reason.AMBIGUOUS_COURSE);
        var course = courseMatches.getFirst();
        if (!normalize(course.getName()).equals(normalize(entry.getCourseName()))) return MatchResult.pending(Reason.COURSE_DATA_CONFLICT);
        if (teacherMatches.isEmpty()) return MatchResult.pending(Reason.TEACHER_NOT_FOUND);
        if (teacherMatches.size() != 1) return MatchResult.pending(Reason.AMBIGUOUS_TEACHER);
        var teacher = teacherMatches.getFirst();
        var related = offerings.stream().filter(o -> o.getCourse().getId().equals(course.getId())
                && o.getTeacher().getId().equals(teacher.getId())).toList();
        // The source does not identify a Moodle shell. Never choose arbitrarily between offerings.
        // Term/group remain schedule evidence, not a claim that this catalog covers historical enrollment.
        if (related.isEmpty()) return MatchResult.pending(Reason.NO_COURSE_OFFERING);
        if (related.size() == 1) return MatchResult.verified(related.getFirst());
        if (previous != null && related.stream().anyMatch(o -> o.getId().equals(previous.getId()))
                && related.stream().filter(o -> offeringTerm(o.getSemester()).equals(offeringTerm(previous.getSemester()))).count() == 1) {
            return MatchResult.verified(previous);
        }
        var sameTerm = related.stream().filter(o -> offeringTerm(o.getSemester()).equals(normalize(entry.getAcademicTerm()))).toList();
        return sameTerm.size() == 1 ? MatchResult.verified(sameTerm.getFirst()) : MatchResult.pending(Reason.AMBIGUOUS_OFFERING);
    }

    private static String offeringTerm(String semester) {
        return "Fall 2026".equals(semester) ? "2026-2027 1 term" : normalize(semester);
    }

    /** Exactly one outcome: a confident offering or a safe unresolved reason. Not an API DTO. */
    private record MatchResult(CourseOffering offering, Reason reason) {
        private MatchResult {
            if ((offering == null) == (reason == null)) throw new IllegalArgumentException("Exactly one matching outcome is required.");
        }
        static MatchResult verified(CourseOffering offering) { return new MatchResult(offering, null); }
        static MatchResult pending(Reason reason) { return new MatchResult(null, reason); }
    }

    static boolean compatible(ExtractedScheduleEntry entry, CourseOffering offering) {
        return complete(entry) && normalize(entry.getCourseCode()).equals(normalize(offering.getCourse().getCode()))
                && normalize(entry.getCourseName()).equals(normalize(offering.getCourse().getName()))
                && normalize(entry.getTeacherName()).equals(normalize(offering.getTeacher().getName()));
    }

    private static boolean complete(ExtractedScheduleEntry entry) {
        return java.util.stream.Stream.of(entry.getCourseCode(), entry.getCourseName(), entry.getTeacherName(),
                entry.getGroupSection(), entry.getAcademicTerm()).noneMatch(s -> normalize(s).isEmpty());
    }

    private static String normalize(String value) {
        return value == null ? "" : value.strip().replaceAll("(?U)\\s+", " ").toLowerCase(Locale.ROOT);
    }
}
