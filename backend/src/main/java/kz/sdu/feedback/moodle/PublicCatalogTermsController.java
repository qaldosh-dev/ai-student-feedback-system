package kz.sdu.feedback.moodle;

import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class PublicCatalogTermsController {
    private final CatalogTerms terms;

    PublicCatalogTermsController(CatalogTerms terms) { this.terms = terms; }

    @GetMapping("/api/catalog/terms")
    List<CatalogTerms.Term> list() { return terms.list(true); }
}
