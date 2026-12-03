-- ============================================================================
-- [BE-10] & [BE-11] Supabase Storage Bucket, Storage RLS, and Realtime Setup
-- Migration: 20261203000600_be10_be11_storage_and_realtime.sql
--
-- IMPORTANT:
--   Do NOT execute this migration against the shared Supabase project without
--   explicit user/team approval.
--
-- Configures:
--   1. [BE-10] Private `timetables` Storage bucket (10 MB limit, image MIME types)
--   2. [BE-10] User-scoped RLS policies on `storage.objects` so authenticated users
--      can only upload, read, and delete timetable images inside their own folder
--      (`${auth.uid()}/...`).
--   3. [BE-11] Enables Supabase Realtime (`supabase_realtime` publication) on
--      `public.notifications` so authenticated clients receive live INSERT/UPDATE
--      events filtered by RLS (`auth.uid() = user_id`).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. [BE-10] Private Supabase Storage Bucket: `timetables`
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'timetables',
  'timetables',
  false,
  10485760, -- 10 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ----------------------------------------------------------------------------
-- 2. [BE-10] User-Scoped Storage RLS Policies for `timetables`
--    Path convention enforced by OcrService: `${userId}/${timestamp}-${uuid}.${ext}`
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS timetables_select_own ON storage.objects;
CREATE POLICY timetables_select_own
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'timetables'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS timetables_insert_own ON storage.objects;
CREATE POLICY timetables_insert_own
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'timetables'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS timetables_delete_own ON storage.objects;
CREATE POLICY timetables_delete_own
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'timetables'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ----------------------------------------------------------------------------
-- 3. [BE-11] Supabase Realtime Publication for `public.notifications`
-- ----------------------------------------------------------------------------
ALTER TABLE public.notifications REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END
$$;
