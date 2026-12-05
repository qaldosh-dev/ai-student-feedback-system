package kz.sdu.feedback.review.service;

import java.time.Instant;

public class ReviewChangeCooldownException extends RuntimeException {
    private final Instant availableAt;

    public ReviewChangeCooldownException(String message, Instant availableAt) {
        super(message);
        this.availableAt = availableAt;
    }

    public Instant availableAt() { return availableAt; }
}
