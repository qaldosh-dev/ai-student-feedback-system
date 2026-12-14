package kz.sdu.feedback.moodle;

import java.util.List;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class PublicCatalogTermsController {
    private final CatalogTerms terms;

    private final TestCatalogRepository demo;

    PublicCatalogTermsController(CatalogTerms terms, TestCatalogRepository demo) {
        this.terms = terms;
        this.demo = demo;
    }

    @GetMapping(value = "/api/catalog/test-semester", produces = "application/json")
    ResponseEntity<String> testSemester() {
        return demo.findById(TestCatalog.ID)
                .map(copy -> ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(copy.offeringsJson))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @GetMapping("/api/catalog/terms")
    List<CatalogTerms.Term> list() { return terms.list(true); }
}
