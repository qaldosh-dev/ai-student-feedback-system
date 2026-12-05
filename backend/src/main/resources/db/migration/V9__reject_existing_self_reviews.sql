UPDATE public.reviews AS review
SET status = 'REJECTED',
    moderated_at = CURRENT_TIMESTAMP,
    last_moderation_attempt_at = NULL,
    failed_corrections = 0,
    correction_awaiting_moderation = false,
    corrections_locked_until = NULL
FROM public.users AS author, public.course_offerings AS offering
WHERE review.author_id = author.id
  AND review.course_offering_id = offering.id
  AND author.linked_teacher_id = offering.teacher_id;

DELETE FROM public.review_moderation_categories AS reason
USING public.reviews AS review, public.users AS author, public.course_offerings AS offering
WHERE reason.review_id = review.id
  AND review.author_id = author.id
  AND review.course_offering_id = offering.id
  AND author.linked_teacher_id = offering.teacher_id;

INSERT INTO public.review_moderation_categories (review_id, category)
SELECT review.id, 'SELF_REVIEW'
FROM public.reviews AS review
JOIN public.users AS author ON author.id = review.author_id
JOIN public.course_offerings AS offering ON offering.id = review.course_offering_id
WHERE author.linked_teacher_id = offering.teacher_id;
