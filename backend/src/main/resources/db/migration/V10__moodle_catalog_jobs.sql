CREATE TABLE public.moodle_catalog_jobs (
    id uuid PRIMARY KEY,
    version bigint NOT NULL,
    owner_email varchar(254) NOT NULL,
    source varchar(16) NOT NULL,
    status varchar(16) NOT NULL,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone,
    active_slot integer UNIQUE,
    preview_id uuid,
    preview_json text,
    candidates_json text,
    failure_message text
);

CREATE INDEX moodle_catalog_jobs_started_idx ON public.moodle_catalog_jobs (started_at DESC);
CREATE INDEX moodle_catalog_jobs_status_finished_idx ON public.moodle_catalog_jobs (status, finished_at DESC);
