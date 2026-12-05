-- Legacy Hibernate startup may already have created this table.
SET LOCAL search_path = public;

CREATE TABLE IF NOT EXISTS public.catalog_verification_decisions (
    source_entry_id bigint PRIMARY KEY,
    course_offering_id bigint,
    decided_by bigint NOT NULL,
    decided_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT fk_catalog_decision_source FOREIGN KEY (source_entry_id) REFERENCES public.extracted_schedule_entries(id),
    CONSTRAINT fk_catalog_decision_offering FOREIGN KEY (course_offering_id) REFERENCES public.course_offerings(id),
    CONSTRAINT fk_catalog_decision_admin FOREIGN KEY (decided_by) REFERENCES public.users(id)
);

DO $verify$
DECLARE
    columns text[];
    constraints text[];
BEGIN
    SELECT array_agg(column_name || ':' || data_type || ':' || is_nullable ORDER BY column_name)
      INTO columns FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'catalog_verification_decisions';
    SELECT array_agg(pg_get_constraintdef(oid) ORDER BY pg_get_constraintdef(oid))
      INTO constraints FROM pg_constraint
      WHERE conrelid = 'public.catalog_verification_decisions'::regclass AND contype <> 'n' AND convalidated;
    IF columns IS DISTINCT FROM ARRAY[
        'course_offering_id:bigint:YES', 'decided_at:timestamp with time zone:NO',
        'decided_by:bigint:NO', 'source_entry_id:bigint:NO'
    ] OR constraints IS DISTINCT FROM ARRAY[
        'FOREIGN KEY (course_offering_id) REFERENCES course_offerings(id)',
        'FOREIGN KEY (decided_by) REFERENCES users(id)',
        'FOREIGN KEY (source_entry_id) REFERENCES extracted_schedule_entries(id)',
        'PRIMARY KEY (source_entry_id)'
    ] THEN
        RAISE EXCEPTION 'Existing catalog verification decisions table does not match V2';
    END IF;
END
$verify$;
