package kz.sdu.feedback.account.repository;

import java.util.Optional;
import kz.sdu.feedback.account.entity.TeacherClaim;
import kz.sdu.feedback.account.entity.TeacherClaim.Status;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface TeacherClaimRepository extends JpaRepository<TeacherClaim, Long> {
    Optional<TeacherClaim> findFirstByApplicantIdOrderByIdDesc(Long applicantId);

    @Query("select c.applicant.email from TeacherClaim c where c.id = :id")
    Optional<String> findApplicantEmail(@Param("id") long id);

    @EntityGraph(attributePaths = {"applicant", "teacher"})
    Slice<TeacherClaim> findByStatusOrderByIdAsc(Status status, Pageable page);
}
