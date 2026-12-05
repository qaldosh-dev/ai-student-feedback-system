CREATE TABLE IF NOT EXISTS public.teacher_analysis_snapshots (
    cache_key varchar(64) PRIMARY KEY,
    payload text NOT NULL
);
