ALTER TABLE public.schedule_uploads ADD COLUMN IF NOT EXISTS content_sha256 varchar(64);

CREATE INDEX IF NOT EXISTS ix_schedule_upload_owner_status_hash
    ON public.schedule_uploads (user_id, status, content_sha256);
