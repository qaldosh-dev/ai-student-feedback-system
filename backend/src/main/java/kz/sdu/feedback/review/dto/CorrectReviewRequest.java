package kz.sdu.feedback.review.dto;

import java.util.Set;
import tools.jackson.databind.JsonNode;

public record CorrectReviewRequest(String text, Integer rating) {
    public CorrectReviewRequest(String text) {
        this(text, null);
    }

    public static CorrectReviewRequest fromJson(JsonNode input) {
        if (input.isObject() && input.propertyNames().equals(Set.of("text")) && input.get("text").isString()) {
            return new CorrectReviewRequest(input.get("text").stringValue());
        }
        var update = UpdateReviewRequest.fromJson(input);
        return new CorrectReviewRequest(update.text(), update.rating());
    }
}
