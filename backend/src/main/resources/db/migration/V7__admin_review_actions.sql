ALTER TABLE public.admin_review_decisions
    ADD COLUMN IF NOT EXISTS resulting_status varchar(32);

UPDATE public.admin_review_decisions
SET resulting_status = CASE WHEN rejection_category IS NULL THEN 'PUBLISHED' ELSE 'REJECTED' END
WHERE resulting_status IS NULL;

ALTER TABLE public.admin_review_decisions
    ALTER COLUMN resulting_status SET NOT NULL;
