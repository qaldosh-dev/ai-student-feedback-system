package kz.sdu.feedback.review.service;

import java.io.OutputStream;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

@Service
public class TeacherAnalysisSnapshots {
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final ConcurrentHashMap<String, CompletableFuture<String>> pending = new ConcurrentHashMap<>();

    public TeacherAnalysisSnapshots(JdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public <T> T getOrGenerate(TeacherAnalyticsService.SentimentInput input, Class<T> type, Supplier<T> generate) {
        String key = fingerprint(List.of(input.teacherId(), input.course().courseId(), input.term(),
                type.getSimpleName(), input.reviews()));
        var cached = load(key);
        if (cached != null) return response(input, type, cached);

        var update = new CompletableFuture<String>();
        var existing = pending.putIfAbsent(key, update);
        if (existing != null) return response(input, type, existing.join());
        try {
            cached = load(key);
            if (cached == null) {
                ObjectNode aggregate = json.valueToTree(generate.get());
                aggregate.remove(List.of("courseId", "courseCode", "courseName", "academicTerm"));
                String result = json.writeValueAsString(aggregate);
                jdbc.update("insert into teacher_analysis_snapshots (cache_key, payload) values (?, ?) on conflict do nothing",
                        key, result);
                cached = java.util.Objects.requireNonNull(load(key));
            }
            update.complete(cached);
            return response(input, type, cached);
        } catch (RuntimeException | Error failure) {
            update.completeExceptionally(failure);
            throw failure;
        } finally {
            pending.remove(key, update);
        }
    }

    private <T> T response(TeacherAnalyticsService.SentimentInput input, Class<T> type, String cached) {
        var course = input.course();
        var result = (ObjectNode) json.readTree(cached);
        result.put("courseId", course.courseId());
        result.put("courseCode", course.courseCode());
        result.put("courseName", course.courseName());
        result.put("academicTerm", input.term());
        return json.treeToValue(result, type);
    }

    private String load(String key) {
        return jdbc.query("select payload from teacher_analysis_snapshots where cache_key = ?",
                (rs, row) -> rs.getString(1), key).stream().findFirst().orElse(null);
    }

    private String fingerprint(List<?> content) {
        try {
            var digest = MessageDigest.getInstance("SHA-256");
            json.writeValue(new DigestOutputStream(OutputStream.nullOutputStream(), digest), content);
            return HexFormat.of().formatHex(digest.digest());
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 is required by Java.", impossible);
        }
    }
}
