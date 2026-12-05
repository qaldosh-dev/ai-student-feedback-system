package kz.sdu.feedback.schedule.repository;

import java.util.List;
import kz.sdu.feedback.schedule.entity.CatalogVerificationDecision;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface CatalogVerificationDecisionRepository extends JpaRepository<CatalogVerificationDecision, Long> {
    @Query("""
            select d from CatalogVerificationDecision d left join fetch d.courseOffering
            where d.sourceEntry.scheduleUpload.id = :uploadId
            """)
    List<CatalogVerificationDecision> findForUpload(Long uploadId);

    @Modifying
    @Query("""
            delete from CatalogVerificationDecision d where d.sourceEntryId in
            (select e.id from ExtractedScheduleEntry e where e.scheduleUpload.id = :uploadId)
            """)
    void deleteForUpload(Long uploadId);
}
