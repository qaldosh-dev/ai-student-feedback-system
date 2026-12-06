ALTER TABLE public.catalog_terms ALTER COLUMN moodle_category_id DROP NOT NULL;
ALTER TABLE public.catalog_terms ADD COLUMN published boolean NOT NULL DEFAULT false;
UPDATE public.catalog_terms SET published = true WHERE imported OR active_slot IS NOT NULL;

ALTER TABLE public.moodle_catalog_jobs ADD COLUMN original_preview_json text;
ALTER TABLE public.moodle_catalog_jobs ADD COLUMN summary_json text;
UPDATE public.moodle_catalog_jobs
SET summary_json = (preview_json::jsonb #> '{changes,summary}')::text
WHERE preview_json IS NOT NULL;
