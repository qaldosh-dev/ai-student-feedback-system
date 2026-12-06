package kz.sdu.feedback.moodle;

import java.util.List;
import java.util.Objects;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class CatalogTerms {
    static final String LEGACY_TERM = "Fall 2026";
    private final CatalogTermRepository repository;

    CatalogTerms(CatalogTermRepository repository) { this.repository = repository; }

    List<Term> list(boolean publicOnly) {
        return repository.findAllByOrderByStartYearDescTermNumberDesc().stream()
                .filter(term -> !publicOnly || term.imported).map(CatalogTerms::view).toList();
    }

    Term create(int startYear, int termNumber, int categoryId) {
        if (startYear < 2000 || startYear > 2099 || termNumber < 1 || termNumber > 2 || categoryId < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid academic year, term and Moodle category ID.");
        }
        if (repository.existsByStartYearAndTermNumber(startYear, termNumber)
                || (startYear == 2026 && termNumber == 1)) throw duplicate();
        var term = new CatalogTerm(startYear + "-" + (startYear + 1) + " " + termNumber + " term", startYear, termNumber, categoryId);
        try { return view(repository.saveAndFlush(term)); }
        catch (DataIntegrityViolationException collision) { throw duplicate(); }
    }

    @Transactional
    Term activate(String id) {
        var selected = require(id);
        if (!selected.imported) throw new ResponseStatusException(HttpStatus.CONFLICT, "Apply the catalog for this term first.");
        if (selected.activeSlot == null) {
            repository.findByActiveSlot(1).ifPresent(previous -> {
                previous.activeSlot = null;
                repository.saveAndFlush(previous);
            });
            selected.activeSlot = 1;
            repository.saveAndFlush(selected);
        }
        return view(selected);
    }

    @Transactional
    Term updateSource(String id, int categoryId) {
        if (categoryId < 1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid Moodle category ID.");
        var term = require(id);
        term.moodleCategoryId = categoryId;
        return view(term);
    }

    CatalogTerm forCheck(String id) {
        if (id == null || LEGACY_TERM.equals(id)) {
            return repository.findById(LEGACY_TERM).orElseGet(() -> new CatalogTerm(LEGACY_TERM, 2026, 1, 4));
        }
        return require(id);
    }

    void markImported(String id) {
        repository.findById(id).ifPresent(term -> {
            term.imported = true;
            repository.save(term);
        });
    }

    public Filter filter(String requested) {
        if ("all".equals(requested)) return new Filter("", "");
        var term = requested == null || requested.isBlank() ? repository.findByActiveSlot(1).orElse(null) : require(requested);
        if (term == null) return new Filter("", "");
        if (!term.imported) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Catalog term not found.");
        return new Filter(term.academicTerm, term.scheduleTerm());
    }

    private CatalogTerm require(String id) {
        return repository.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Catalog term not found."));
    }

    private static Term view(CatalogTerm term) {
        return new Term(term.academicTerm, term.scheduleTerm(), term.moodleCategoryId, term.heading(), term.imported, Objects.equals(term.activeSlot, 1));
    }

    private static ResponseStatusException duplicate() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "This academic term already exists.");
    }

    public record Filter(String term, String alias) {
        public boolean matches(String value) { return term.isEmpty() || term.equals(value) || alias.equals(value); }
    }
    record Term(String id, String label, int categoryId, String moodleHeading, boolean imported, boolean active) { }
}
