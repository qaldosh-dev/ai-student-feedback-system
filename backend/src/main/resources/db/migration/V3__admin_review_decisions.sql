SET LOCAL search_path = public;

CREATE TABLE IF NOT EXISTS public.admin_review_decisions (
    id uuid PRIMARY KEY,
    review_id bigint NOT NULL,
    decided_by bigint NOT NULL,
    decided_at timestamp(6) with time zone NOT NULL,
    rejection_category varchar(40) CHECK (rejection_category IN (
        'PERSONAL_INSULT', 'THREAT', 'HATE_OR_DISCRIMINATION',
        'PERSONAL_INFORMATION', 'SPAM_OR_IRRELEVANT', 'ABUSIVE_LANGUAGE'
    )),
    CONSTRAINT fk_admin_review_decision_review FOREIGN KEY (review_id) REFERENCES public.reviews(id),
    CONSTRAINT fk_admin_review_decision_admin FOREIGN KEY (decided_by) REFERENCES public.users(id)
);

DO $verify$
DECLARE
    columns text[];
    keys text[];
    old_status_check text;
BEGIN
    SELECT array_agg(column_name || ':' || data_type || ':' || is_nullable ORDER BY column_name)
      INTO columns FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'admin_review_decisions';
    SELECT array_agg(pg_get_constraintdef(oid) ORDER BY pg_get_constraintdef(oid))
      INTO keys FROM pg_constraint
      WHERE conrelid = 'public.admin_review_decisions'::regclass AND contype IN ('p', 'f') AND convalidated;
    IF columns IS DISTINCT FROM ARRAY[
        'decided_at:timestamp with time zone:NO', 'decided_by:bigint:NO', 'id:uuid:NO',
        'rejection_category:character varying:YES', 'review_id:bigint:NO'
    ] OR keys IS DISTINCT FROM ARRAY[
        'FOREIGN KEY (decided_by) REFERENCES users(id)', 'FOREIGN KEY (review_id) REFERENCES reviews(id)', 'PRIMARY KEY (id)'
    ] THEN
        RAISE EXCEPTION 'Existing administrator review decisions table does not match V3';
    END IF;

    -- V1 has no review status CHECK. Older Hibernate-created databases may have this one.
    SELECT pg_get_constraintdef(oid) INTO old_status_check FROM pg_constraint
      WHERE conrelid = 'public.reviews'::regclass AND conname = 'reviews_status_check' AND contype = 'c';
    IF old_status_check IS NOT NULL
       AND old_status_check ~ '^CHECK \(\(\(status\)::text = ANY '
       AND (SELECT array_agg(parts[1] ORDER BY parts[1]) FROM regexp_matches(old_status_check, '''([A-Z_]+)''', 'g') m(parts))
             = ARRAY['NEEDS_CORRECTION', 'PUBLISHED', 'SUBMITTED'] THEN
        ALTER TABLE public.reviews DROP CONSTRAINT reviews_status_check;
        ALTER TABLE public.reviews ADD CONSTRAINT reviews_status_check
            CHECK (status IN ('SUBMITTED', 'PUBLISHED', 'NEEDS_CORRECTION', 'REJECTED'));
    END IF;
END
$verify$;
