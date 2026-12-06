package kz.sdu.feedback.course.repository;

import java.util.List;
import kz.sdu.feedback.course.entity.Course;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CourseRepository extends JpaRepository<Course, Long> {
    // Aggregate before filtering by teacher to keep course totals across all offerings.
    @Query(value = """
            select c.id, c.code, c.name, coalesce(feedback.review_count, 0) as "publishedReviewCount"
            from courses c
            left join (
                select o.course_id, count(r.id) as review_count,
                       max(coalesce(r.moderated_at, r.created_at)) as last_published_at
                from reviews r join course_offerings o on o.id = r.course_offering_id
                where r.status = 'PUBLISHED'
                group by o.course_id
            ) feedback on feedback.course_id = c.id
            where (position(lower(:course) in lower(c.code)) > 0 or position(lower(:course) in lower(c.name)) > 0)
              and ((:teacher = '' and :term = '') or exists (
                  select 1 from course_offerings o join teachers t on t.id = o.teacher_id
                  where o.course_id = c.id and position(lower(:teacher) in lower(t.name)) > 0
                    and (:term = '' or o.semester in (:term, :alias))
              ))
            order by
                case when :sort <> 'DEFAULT' and feedback.review_count is null then 1 else 0 end,
                case when :sort = 'REVIEW_COUNT_DESC' then feedback.review_count end desc,
                case when :sort = 'RECENTLY_REVIEWED' then feedback.last_published_at end desc,
                c.code, c.id
            """, nativeQuery = true)
    List<CatalogCourse> findCatalogCourses(@Param("course") String course, @Param("teacher") String teacher,
                                          @Param("sort") String sort, @Param("term") String term, @Param("alias") String alias);

    interface CatalogCourse {
        Long getId();
        String getCode();
        String getName();
        long getPublishedReviewCount();
    }
}
