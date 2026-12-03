-- ============================================================================
-- Enforce case-insensitive uniqueness on username and email in public.profiles
-- Migration: 20261203000500_unique_ci_username_email.sql
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_username_lower
  ON public.profiles (lower(username));

CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_email_lower
  ON public.profiles (lower(email));
