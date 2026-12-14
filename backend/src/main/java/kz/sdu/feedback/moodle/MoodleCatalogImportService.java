package kz.sdu.feedback.moodle;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.HashSet;
import java.util.TreeSet;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import kz.sdu.feedback.course.entity.Course;
import kz.sdu.feedback.course.repository.CourseRepository;
import kz.sdu.feedback.offering.entity.CourseOffering;
import kz.sdu.feedback.offering.repository.CourseOfferingRepository;
import kz.sdu.feedback.teacher.entity.Teacher;
import kz.sdu.feedback.teacher.repository.TeacherRepository;

/** Explicit catalog operations shared by the command and the admin area. */
@Service
public class MoodleCatalogImportService {
    private final TeacherRepository teachers;
    private final CourseRepository courses;
    private final CourseOfferingRepository offerings;

    public MoodleCatalogImportService(TeacherRepository teachers, CourseRepository courses,
                                      CourseOfferingRepository offerings) {
        this.teachers = teachers;
        this.courses = courses;
        this.offerings = offerings;
    }

    @Transactional(readOnly = true)
    public Summary preflight(MoodleImportMapper.Result candidates) {
        return plan(candidates, false).summary();
    }

    @Transactional(isolation = Isolation.SERIALIZABLE)
    public Summary importApproved(MoodleImportMapper.Result candidates) {
        // Re-check inside the same transaction that performs ALL inserts.
        var plan = plan(candidates, false);
        return persist(plan);
    }

    @Transactional(readOnly = true)
    public Changes previewChanges(MoodleImportMapper.Result candidates) {
        return plan(candidates, true).changes();
    }

    @Transactional(isolation = Isolation.SERIALIZABLE)
    public Changes applyChanges(MoodleImportMapper.Result candidates, Changes reviewed) {
        var plan = plan(candidates, true);
        var current = plan.changes();
        if (!current.equals(reviewed) || !current.summary().conflicts().isEmpty()) {
            throw new StalePreview();
        }
        persist(plan);
        return current;
    }

    static class StalePreview extends IllegalStateException { }

    private Summary persist(Plan plan) {
        if (!plan.summary().conflicts().isEmpty()) {
            throw new IllegalStateException("Preflight conflicts; no writes: " + plan.summary().conflicts());
        }
        for (var teacher : plan.newTeachers()) {
            save("teacher ID " + teacher.getMoodleTeacherId() + " / " + teacher.getName(),
                    () -> teachers.saveAndFlush(teacher));
        }
        for (var course : plan.newCourses()) {
            save("course " + course.getCode() + " / " + course.getName(),
                    () -> courses.saveAndFlush(course));
        }
        for (var offering : plan.newOfferings()) {
            save("Moodle card " + offering.getMoodleCourseId() + ", teacher ID "
                    + offering.getTeacher().getMoodleTeacherId() + ", " + offering.getCourse().getCode()
                    + ", " + offering.getSemester(), () -> offerings.saveAndFlush(offering));
        }
        plan.renames().forEach(rename -> rename.apply().run());
        return plan.summary();
    }

    private Plan plan(MoodleImportMapper.Result candidates, boolean manageDisplayNames) {
        return plan(candidates, manageDisplayNames, teachers.findAll(), courses.findAll(), offerings.findAll());
    }

    Changes previewTestCopy(MoodleImportMapper.Result candidates) {
        // Only connected teachers and courses are shown in the public test copy.
        return plan(candidates.withoutCourses(java.util.Set.of()), true, List.of(), List.of(), List.of()).changes();
    }

    private Plan plan(MoodleImportMapper.Result candidates, boolean manageDisplayNames,
                      List<Teacher> existingTeachers, List<Course> existingCourses, List<CourseOffering> existingOfferings) {
        var conflicts = new ArrayList<String>();
        var conflictingCourseCodes = new TreeSet<String>();
        if (!candidates.teacherConflicts().isEmpty()) conflicts.add("Unresolved teacher IDs: " + candidates.teacherConflicts().keySet());
        if (candidates.courseConflicts().keySet().stream().anyMatch(code -> !code.equals("IBCTL 201"))) {
            conflictingCourseCodes.addAll(candidates.courseConflicts().keySet());
            for (String code : conflictingCourseCodes) {
                var examples = new LinkedHashMap<String, String>();
                for (var record : candidates.courseConflicts().get(code)) {
                    examples.putIfAbsent(MoodleImportMapper.normalizedName(record.courseName()),
                            "'" + record.courseName() + "' (Moodle #" + record.moodleCourseId()
                                    + ", contact: " + record.teacherName() + ")");
                    if (examples.size() == 2) break;
                }
                conflicts.add(code + " has different titles in Moodle. Examples: " + String.join(" and ", examples.values()));
            }
        }
        if (manageDisplayNames && candidates.reviews().stream()
                .anyMatch(MoodleImportMapper.Review::hasConflictingSourceKey)) {
            conflicts.add("A Moodle offering identifies more than one course code.");
        }
        Map<Long, Teacher> teacherBySourceId = new LinkedHashMap<>();
        for (var t : existingTeachers) if (t.getMoodleTeacherId() != null) teacherBySourceId.put(t.getMoodleTeacherId(), t);
        Map<String, Course> courseByCode = new LinkedHashMap<>();
        for (var c : existingCourses) {
            if (courseByCode.putIfAbsent(MoodleImportMapper.code(c.getCode()), c) != null) {
                conflicts.add("Multiple database courses normalize to code " + c.getCode());
            }
        }
        Map<OfferingKey, CourseOffering> offeringBySourceKey = new LinkedHashMap<>();
        var manualCourseIds = new HashSet<Long>();
        for (var o : existingOfferings) {
            if (o.getMoodleCourseId() == null) manualCourseIds.add(o.getCourse().getId());
        }
        for (var o : existingOfferings) if (o.getMoodleCourseId() != null) {
            offeringBySourceKey.put(new OfferingKey(o.getMoodleCourseId(), o.getTeacher().getMoodleTeacherId(), o.getSemester()), o);
        }
        var newTeachers = new ArrayList<Teacher>();
        var newCourses = new ArrayList<Course>();
        var newOfferings = new ArrayList<CourseOffering>();
        var renames = new ArrayList<Rename>();
        int reusedTeachers = 0, reusedCourses = 0, reusedOfferings = 0;
        for (var t : candidates.teachers()) {
            var existing = teacherBySourceId.get(t.moodleTeacherId());
            if (existing == null) {
                var created = new Teacher(t.name(), null, t.moodleTeacherId());
                teacherBySourceId.put(t.moodleTeacherId(), created);
                newTeachers.add(created);
            } else {
                reusedTeachers++;
                if (manageDisplayNames && cosmeticChange(existing.getName(), t.name())) {
                    renames.add(new Rename(new NameChange("Teacher", t.moodleTeacherId().toString(),
                            existing.getName(), t.name()), () -> existing.updateDisplayName(t.name())));
                } else if (!MoodleImportMapper.clean(existing.getName()).equals(MoodleImportMapper.clean(t.name()))) {
                    conflicts.add("Teacher ID " + t.moodleTeacherId() + ": DB '" + existing.getName() + "', source '" + t.name() + "'");
                }
            }
        }
        for (var c : candidates.courses()) {
            var existing = courseByCode.get(MoodleImportMapper.code(c.code()));
            if (existing == null) {
                var created = new Course(c.code(), c.name());
                courseByCode.put(MoodleImportMapper.code(c.code()), created);
                newCourses.add(created);
            } else {
                reusedCourses++;
                if (manageDisplayNames && !manualCourseIds.contains(existing.getId())
                        && cosmeticChange(existing.getName(), c.name())) {
                    renames.add(new Rename(new NameChange("Course", c.code(), existing.getName(), c.name()),
                            () -> existing.updateDisplayName(c.name())));
                } else if (!MoodleImportMapper.normalizedName(existing.getName()).equals(MoodleImportMapper.normalizedName(c.name()))) {
                    conflicts.add("Course " + c.code() + ": DB '" + existing.getName() + "', source '" + c.name() + "'");
                    conflictingCourseCodes.add(MoodleImportMapper.code(c.code()));
                }
            }
        }
        for (var o : candidates.offerings()) {
            var key = new OfferingKey(o.moodleCourseId(), o.teacher().moodleTeacherId(), o.semester());
            var existing = offeringBySourceKey.get(key);
            var teacher = teacherBySourceId.get(o.teacher().moodleTeacherId());
            var course = courseByCode.get(MoodleImportMapper.code(o.course().code()));
            if (teacher == null || course == null) {
                conflicts.add("Unresolved candidate references: " + key);
            } else if (existing == null) {
                var created = new CourseOffering(teacher, course, o.semester(), null, o.moodleCourseId());
                offeringBySourceKey.put(key, created);
                newOfferings.add(created);
            } else {
                reusedOfferings++;
                if (!MoodleImportMapper.code(existing.getCourse().getCode()).equals(MoodleImportMapper.code(o.course().code()))) {
                    conflicts.add("Offering " + key + ": DB course " + existing.getCourse().getCode() + ", source " + o.course().code());
                }
            }
        }
        var summary = new Summary(existingTeachers.size(), existingCourses.size(), existingOfferings.size(),
                newTeachers.size(), reusedTeachers, newCourses.size(), reusedCourses,
                newOfferings.size(), reusedOfferings, List.copyOf(conflicts));
        return new Plan(summary, newTeachers, newCourses, newOfferings, renames, List.copyOf(conflictingCourseCodes));
    }

    private static boolean cosmeticChange(String existing, String source) {
        return !existing.equals(source) && MoodleImportMapper.normalizedName(existing)
                .equals(MoodleImportMapper.normalizedName(source));
    }

    private void save(String source, Runnable action) {
        try { action.run(); }
        catch (RuntimeException failure) {
            // Rethrow: the transaction interceptor rolls back every earlier insert too.
            throw new IllegalStateException("Import failed at " + source + "; transaction must roll back", failure);
        }
    }

    private record OfferingKey(Long moodleCourseId, Long moodleTeacherId, String semester) { }
    private record Plan(Summary summary, List<Teacher> newTeachers, List<Course> newCourses,
                        List<CourseOffering> newOfferings, List<Rename> renames, List<String> conflictingCourseCodes) {
        Changes changes() {
            return new Changes(summary,
                    newTeachers.stream().map(t -> t.getMoodleTeacherId() + " · " + t.getName()).toList(),
                    newCourses.stream().map(c -> c.getCode() + " · " + c.getName()).toList(),
                    newOfferings.stream().map(o -> o.getMoodleCourseId() + " · " + o.getCourse().getCode()
                            + " · " + o.getTeacher().getName() + " (" + o.getTeacher().getMoodleTeacherId()
                            + ") · " + o.getSemester()).toList(),
                    renames.stream().map(Rename::change).toList(), conflictingCourseCodes);
        }
    }
    private record Rename(NameChange change, Runnable apply) { }
    public record NameChange(String kind, String key, String before, String after) { }
    public record Changes(Summary summary, List<String> teachers, List<String> courses, List<String> offerings,
                          List<NameChange> nameChanges, List<String> conflictingCourseCodes) { }
    public record Summary(int beforeTeachers, int beforeCourses, int beforeOfferings,
                          int teachersCreated, int teachersReused, int coursesCreated, int coursesReused,
                          int offeringsCreated, int offeringsReused, List<String> conflicts) { }
}
