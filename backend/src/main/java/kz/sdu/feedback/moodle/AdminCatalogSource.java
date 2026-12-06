package kz.sdu.feedback.moodle;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.jsoup.Jsoup;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
class AdminCatalogSource {
    enum Source { LIVE, CACHE }

    record Snapshot(String asOf, int pages, int cards, int skippedCards, MoodleImportMapper.Result candidates) { }

    private final Path directory;

    AdminCatalogSource(@Value("${app.moodle.cache-directory:}") String configuredDirectory) {
        var root = Files.isRegularFile(Path.of("pom.xml")) ? Path.of("..") : Path.of("");
        directory = configuredDirectory.isBlank() ? root.resolve("work/moodle-cache/fall-2026") : Path.of(configuredDirectory);
    }

    Snapshot load(Source source) throws IOException, InterruptedException {
        if (source == Source.LIVE) return live(new MoodleCatalogClient());
        var cached = MoodleCatalogExport.readCache(directory);
        int pages = Integer.parseInt(cached.status().getProperty("pageCount"));
        if (!MoodleCatalogClient.FIRST_PAGE.toString().equals(cached.status().getProperty("source"))
                || !Integer.toString(pages).equals(cached.status().getProperty("successfulPages"))) {
            throw new IOException("Incomplete or unexpected saved Moodle catalog.");
        }
        int skipped = (int) cached.cards().stream().filter(c -> !c.skipReason().isEmpty()).count();
        checkCardIds(cached.cards(), new HashSet<>());
        return snapshot(cached.status().getProperty("finishedAt"), pages, cached.cards().size(), skipped, cached.records(), CatalogTerms.LEGACY_TERM);
    }

    Snapshot load(Source source, CatalogTerm term) throws IOException, InterruptedException {
        return source == Source.CACHE ? load(source) : live(new MoodleCatalogClient(term.moodleCategoryId), term);
    }

    Snapshot live(MoodleCatalogClient client) throws IOException, InterruptedException {
        return live(client, new CatalogTerm(CatalogTerms.LEGACY_TERM, 2026, 1, 4));
    }

    Snapshot live(MoodleCatalogClient client, CatalogTerm term) throws IOException, InterruptedException {
        var records = new ArrayList<MoodleCourseRecord>();
        var parser = new MoodleCatalogParser();
        var seen = new HashSet<Long>();
        var started = System.nanoTime();
        int pages = 1, cards = 0, skipped = 0;
        for (int page = 0; page < pages; page++) {
            if (System.nanoTime() - started > Duration.ofMinutes(8).toNanos()) {
                throw new IOException("Moodle catalog read timed out.");
            }
            if (page > 0) Thread.sleep(1000);
            String html = client.fetchPage(page);
            if (page == 0) pages = MoodleCatalogCrawl.discoverPageCount(html, term.moodleCategoryId, term.heading());
            var document = Jsoup.parse(html);
            if (pages > 1 && document.select(".pagination .active[data-page-number=" + (page + 1) + "]").isEmpty()) {
                throw new IOException("Unexpected Moodle page.");
            }
            if (page == pages - 1 && MoodleCatalogCrawl.discoverPageCount(html, term.moodleCategoryId, term.heading()) > pages) {
                throw new IOException("Catalog pagination changed during preview.");
            }
            var parsed = parser.parse(html, page, term.moodleCategoryId, term.heading(), term.academicTerm);
            checkCardIds(parsed.sourceCards(), seen);
            if (page < pages - 1 && parsed.courseCount() != 20) throw new IOException("Incomplete Moodle page.");
            if (pages == 1 && parsed.courseCount() >= 20 && document.select(".pagination .active").isEmpty()) {
                throw new IOException("Cannot confirm the end of the Moodle catalog.");
            }
            cards += parsed.courseCount();
            skipped += parsed.skipped().size();
            records.addAll(parsed.records());
        }
        return snapshot(Instant.now().toString(), pages, cards, skipped, records, term.academicTerm);
    }

    private void checkCardIds(List<MoodleCatalogParser.SourceCard> cards, Set<Long> seen) throws IOException {
        for (var card : cards) {
            if (card.moodleCourseId() != null && !seen.add(card.moodleCourseId())) {
                throw new IOException("Repeated Moodle course card in snapshot.");
            }
        }
    }

    private Snapshot snapshot(String asOf, int pages, int cards, int skipped, List<MoodleCourseRecord> records, String academicTerm)
            throws IOException {
        var candidates = new MoodleImportMapper().map(records, academicTerm);
        if (records.isEmpty()) throw new IOException("Catalog contained no usable records.");
        return new Snapshot(asOf, pages, cards, skipped, candidates);
    }
}
