-- HangTag: let height be entered in cm or in feet and inches, separately from the other
-- measurements (many people know their height in cm but take body measurements in inches).
-- Run once in Supabase → SQL Editor. Safe to run again.
alter table public.body_profiles add column if not exists height_units text;
alter table public.body_profiles drop constraint if exists body_profiles_height_units_check;
alter table public.body_profiles add constraint body_profiles_height_units_check check (height_units is null or height_units in ('cm', 'ftin'));
notify pgrst, 'reload schema';
