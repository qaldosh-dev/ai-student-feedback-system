package kz.sdu.feedback.moodle;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

interface CatalogTermRepository extends JpaRepository<CatalogTerm, String> {
    List<CatalogTerm> findAllByOrderByStartYearDescTermNumberDesc();
    Optional<CatalogTerm> findByActiveSlot(Integer activeSlot);
    boolean existsByStartYearAndTermNumber(int startYear, int termNumber);
}
