package kz.sdu.feedback.moodle;

import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import org.jsoup.Jsoup;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
class AdminCatalogSource {
    enum Source { LIVE, CACHE, SAVE }

    record Snapshot(String asOf, int pages, int cards, int skippedCards, MoodleImportMapper.Result candidates,
                    List<String> skippedReasons) {
        Snapshot(String asOf, int pages, int cards, int skippedCards, MoodleImportMapper.Result candidates) {
            this(asOf, pages, cards, skippedCards, candidates, List.of());
        }
    }

    static class TermCategoryUnavailable extends IOException {
        TermCategoryUnavailable(String message) { super(message); }
    }

    private static final Pattern CATEGORY = Pattern.compile("(?:^|&)categoryid=([1-9]\\d{0,9})(?:&|$)");

    private final Path directory;

    AdminCatalogSource(@Value("${app.moodle.cache-directory:}") String configuredDirectory) {
        var root = Files.isRegularFile(Path.of("pom.xml")) ? Path.of("..") : Path.of("");
        directory = configuredDirectory.isBlank() ? root.resolve("work/moodle-cache/fall-2026") : Path.of(configuredDirectory);
    }

    Snapshot load(Source source) throws IOException, InterruptedException {
        if (source == Source.LIVE) return load(source, new CatalogTerm(CatalogTerms.LEGACY_TERM, 2026, 1));
        var cached = MoodleCatalogExport.readCache(directory);
        int pages = Integer.parseInt(cached.status().getProperty("pageCount"));
        if (!MoodleCatalogClient.FIRST_PAGE.toString().equals(cached.status().getProperty("source"))
                || !Integer.toString(pages).equals(cached.status().getProperty("successfulPages"))) {
            throw new IOException("Incomplete or unexpected saved Moodle catalog.");
        }
        var skipped = cached.cards().stream().filter(c -> !c.skipReason().isEmpty())
                .map(c -> "Course " + c.moodleCourseId() + ": " + c.skipReason()).toList();
        checkCardIds(cached.cards(), new HashSet<>());
        return snapshot(cached.status().getProperty("finishedAt"), pages, cached.cards().size(), skipped, cached.records(), CatalogTerms.LEGACY_TERM);
    }

    Snapshot load(Source source, CatalogTerm term) throws IOException, InterruptedException {
        if (source == Source.CACHE) return load(source);
        int categoryId = discoverCategory(new MoodleCatalogClient(), term);
        return live(new MoodleCatalogClient(categoryId), term, categoryId);
    }

    int discoverCategory(MoodleCatalogClient index, CatalogTerm term) throws IOException, InterruptedException {
        Set<Integer> matches = Set.of();
        IOException firstFailure = null;
        try {
            matches = categories(index.fetchPage(0), term.heading());
        } catch (IOException unavailable) {
            firstFailure = unavailable;
        }
        if (matches.isEmpty()) {
            try {
                matches = categories(index.fetchDirectory(), term.heading());
            } catch (IOException unavailable) {
                if (firstFailure != null) throw firstFailure;
            }
        }
        if (matches.size() == 1) return matches.iterator().next();
        if (matches.size() > 1) throw new TermCategoryUnavailable("Moodle lists multiple sections for " + term.scheduleTerm() + ". Try again once Moodle has a single public section.");
        throw new TermCategoryUnavailable("Moodle has no public section for " + term.scheduleTerm() + " yet. Check again when it is published.");
    }

    private Set<Integer> categories(String html, String heading) {
        var matches = new HashSet<Integer>();
        for (var element : Jsoup.parse(html).select("option[value], a[href]")) {
            if (!element.text().equals(heading)) continue;
            try {
                var uri = URI.create(element.attr(element.is("option") ? "value" : "href"));
                if (!"/course/index.php".equals(uri.getPath()) || uri.getRawQuery() == null) continue;
                if (uri.getRawAuthority() != null && (!"https".equals(uri.getScheme())
                        || !"moodle.sdu.edu.kz".equalsIgnoreCase(uri.getHost()))) continue;
                var id = CATEGORY.matcher(uri.getRawQuery());
                if (id.find()) matches.add(Integer.parseInt(id.group(1)));
            } catch (IllegalArgumentException ignored) {
                // Ignore malformed menu links; the crawler uses only the fixed public Moodle host.
            }
        }
        return matches;
    }

    Snapshot live(MoodleCatalogClient client) throws IOException, InterruptedException {
        return live(client, new CatalogTerm(CatalogTerms.LEGACY_TERM, 2026, 1), 4);
    }

    Snapshot live(MoodleCatalogClient client, CatalogTerm term, int categoryId) throws IOException, InterruptedException {
        var records = new ArrayList<MoodleCourseRecord>();
        var parser = new MoodleCatalogParser();
        var seen = new HashSet<Long>();
        var started = System.nanoTime();
        var skipped = new ArrayList<String>();
        int pages = 1, cards = 0;
        for (int page = 0; page < pages; page++) {
            if (System.nanoTime() - started > Duration.ofMinutes(8).toNanos()) {
                throw new IOException("Moodle catalog read timed out.");
            }
            if (page > 0) Thread.sleep(1000);
            String html = client.fetchPage(page);
            if (page == 0) pages = MoodleCatalogCrawl.discoverPageCount(html, categoryId, term.heading());
            var document = Jsoup.parse(html);
            if (pages > 1 && document.select(".pagination .active[data-page-number=" + (page + 1) + "]").isEmpty()) {
                throw new IOException("Unexpected Moodle page.");
            }
            if (page == pages - 1 && MoodleCatalogCrawl.discoverPageCount(html, categoryId, term.heading()) > pages) {
                throw new IOException("Catalog pagination changed during preview.");
            }
            var parsed = parser.parse(html, page, categoryId, term.heading(), term.academicTerm);
            checkCardIds(parsed.sourceCards(), seen);
            if (page < pages - 1 && parsed.courseCount() != 20) throw new IOException("Incomplete Moodle page.");
            if (pages == 1 && parsed.courseCount() >= 20 && document.select(".pagination .active").isEmpty()) {
                throw new IOException("Cannot confirm the end of the Moodle catalog.");
            }
            cards += parsed.courseCount();
            skipped.addAll(parsed.skipped());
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

    private Snapshot snapshot(String asOf, int pages, int cards, List<String> skipped, List<MoodleCourseRecord> records, String academicTerm)
            throws IOException {
        var candidates = new MoodleImportMapper().map(records, academicTerm);
        if (records.isEmpty()) throw new IOException("Catalog contained no usable records.");
        return new Snapshot(asOf, pages, cards, skipped.size(), candidates, List.copyOf(skipped));
    }
}
