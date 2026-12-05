package kz.sdu.feedback.schedule.repository;

import kz.sdu.feedback.schedule.entity.ScheduleUpload;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.List;

public interface ScheduleUploadRepository extends JpaRepository<ScheduleUpload, Long> {
    List<ScheduleUpload> findByUserIdOrderByUploadedAtDescIdDesc(Long userId);
    Optional<ScheduleUpload> findByIdAndUserId(Long id, Long userId);
    Optional<ScheduleUpload> findFirstByUserIdAndStatusAndContentSha256OrderByUploadedAtDescIdDesc(
            Long userId, ScheduleUpload.Status status, String contentSha256);
    List<ScheduleUpload> findByUserIdAndStatusAndContentSha256IsNullOrderByUploadedAtDescIdDesc(
            Long userId, ScheduleUpload.Status status);

    @Modifying
    @Query("update ScheduleUpload u set u.contentSha256 = :hash where u.id = :id and u.contentSha256 is null")
    void rememberContentHash(@Param("id") Long id, @Param("hash") String hash);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from ScheduleUpload u where u.id = :id")
    Optional<ScheduleUpload> findForExtraction(Long id);
}
