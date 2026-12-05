package kz.sdu.feedback.review.repository;

import java.util.UUID;
import kz.sdu.feedback.review.entity.AdminReviewDecision;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AdminReviewDecisionRepository extends JpaRepository<AdminReviewDecision, UUID> {}
