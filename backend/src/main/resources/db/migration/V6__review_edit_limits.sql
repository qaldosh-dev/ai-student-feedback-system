ALTER TABLE public.reviews
    ADD COLUMN IF NOT EXISTS last_published_edit_at timestamp(6) with time zone,
    ADD COLUMN IF NOT EXISTS failed_corrections integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS correction_awaiting_moderation boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS corrections_locked_until timestamp(6) with time zone;
