package kz.sdu.feedback.moodle;

import jakarta.persistence.*;

@Entity
@Table(name = "catalog_terms", uniqueConstraints = @UniqueConstraint(columnNames = {"start_year", "term_number"}))
class CatalogTerm {
    @Id @Column(length = 40) String academicTerm;
    @Version Long version;
    @Column(nullable = false) int startYear;
    @Column(nullable = false) int termNumber;
    @Column(nullable = false) int moodleCategoryId;
    @Column(nullable = false) boolean imported;
    @Column(unique = true) Integer activeSlot;

    protected CatalogTerm() { }

    CatalogTerm(String academicTerm, int startYear, int termNumber, int moodleCategoryId) {
        this.academicTerm = academicTerm;
        this.startYear = startYear;
        this.termNumber = termNumber;
        this.moodleCategoryId = moodleCategoryId;
    }

    String scheduleTerm() { return startYear + "-" + (startYear + 1) + " " + termNumber + " term"; }

    String heading() {
        String season = termNumber == 1 ? "Fall " + startYear : "Spring " + (startYear + 1);
        return season + " (" + startYear + "-" + (startYear + 1) + ")";
    }
}
