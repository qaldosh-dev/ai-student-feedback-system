package kz.sdu.feedback.moodle;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

// The demonstration is a read-only copy, never a source of review or enrollment IDs.
@Entity
@Table(name = "test_catalog")
class TestCatalog {
    static final int ID = 1;
    @Id int id = ID;
    @Version Long version;
    @Column(nullable = false) boolean active;
    @Column(nullable = false, columnDefinition = "text") String offeringsJson;

    record Row(long teacherId, String teacherName, String courseCode, String courseName) {}
}

interface TestCatalogRepository extends JpaRepository<TestCatalog, Integer> {
    record State(boolean active) {}
    java.util.Optional<State> findStateById(int id);
}
