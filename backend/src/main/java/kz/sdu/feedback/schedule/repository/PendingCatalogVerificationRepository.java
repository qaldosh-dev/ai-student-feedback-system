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

    @Modifying
    @Query("delete from PendingCatalogVerification p where p.sourceEntry.id in "
            + "(select e.id from ExtractedScheduleEntry e where e.scheduleUpload.id = :uploadId)")
    void deleteForUpload(Long uploadId);
}
