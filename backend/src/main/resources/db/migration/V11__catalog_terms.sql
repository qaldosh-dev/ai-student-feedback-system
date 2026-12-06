CREATE TABLE public.catalog_terms (
    academic_term varchar(40) PRIMARY KEY,
    version bigint NOT NULL DEFAULT 0,
    start_year integer NOT NULL,
    term_number integer NOT NULL,
    moodle_category_id integer NOT NULL,
    imported boolean NOT NULL,
    active_slot integer UNIQUE,
    UNIQUE (start_year, term_number)
);

INSERT INTO public.catalog_terms (academic_term, start_year, term_number, moodle_category_id, imported, active_slot)
SELECT 'Fall 2026', 2026, 1, 4, ready, CASE WHEN ready THEN 1 END
FROM (SELECT EXISTS (
    SELECT 1 FROM public.course_offerings WHERE semester = 'Fall 2026' AND moodle_course_id IS NOT NULL
) AS ready) existing_catalog;

ALTER TABLE public.moodle_catalog_jobs ADD COLUMN academic_term varchar(40) NOT NULL DEFAULT 'Fall 2026';
CREATE INDEX course_offerings_semester_idx ON public.course_offerings (semester);
