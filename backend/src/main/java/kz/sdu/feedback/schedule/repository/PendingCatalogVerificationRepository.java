package kz.sdu.feedback.schedule.repository;

import java.util.List;
import java.util.Optional;
import kz.sdu.feedback.schedule.entity.PendingCatalogVerification;
import kz.sdu.feedback.schedule.entity.ScheduleUpload;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.*;

public interface PendingCatalogVerificationRepository extends JpaRepository<PendingCatalogVerification, Long> {
    List<PendingCatalogVerification> findBySourceEntryScheduleUploadId(Long uploadId);

    @Query("""
            select p from PendingCatalogVerification p join fetch p.sourceEntry e
            where e.scheduleUpload.status = :status order by p.id
            """)
    Slice<PendingCatalogVerification> findQueue(ScheduleUpload.Status status, Pageable page);

    @Query("select p.sourceEntry.scheduleUpload.id from PendingCatalogVerification p where p.id = :id")
    Optional<Long> findUploadId(Long id);

    interface MatchingEntry {
        Long getId();
        Long getUploadId();
    }

    @Query("""
            select p.id as id, e.scheduleUpload.id as uploadId
            from PendingCatalogVerification p join p.sourceEntry e
            where e.scheduleUpload.status = :status and exists (
                select a.id from ExtractedScheduleEntry a where a.id = :sourceId
                and a.courseCode = e.courseCode and a.courseName = e.courseName
                and a.teacherName = e.teacherName and a.academicTerm = e.academicTerm
                and a.groupSection = e.groupSection)
            order by e.scheduleUpload.id, p.id
            """)
    List<MatchingEntry> findMatching(Long sourceId, ScheduleUpload.Status status);

    @Modifying
    @Query("delete from PendingCatalogVerification p where p.sourceEntry.id in "
            + "(select e.id from ExtractedScheduleEntry e where e.scheduleUpload.id = :uploadId)")
    void deleteForUpload(Long uploadId);
}
