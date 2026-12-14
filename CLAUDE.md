# HangTag: notes for whoever updates this app

## Every update: tell people what's new

When an update adds or changes something people can see or use:

1. Add an entry at the **top** of `UPDATES` in `src/lib/whatsNew.ts`, with a new `id` (for example `2027-01-a`), the month, a short title, and one item per feature. Each item gets a plain-language explanation, plus a "Show me" link (`go`) if the feature has a page. Mark features that are only in the Android app with `android: true`, and bug fixes with `fix: true` (they show as "Fixed", and an update with only fixes opens as "Fixed in HangTag"). Each item also needs a picture (`art`): draw it in `src/components/WhatsNew.tsx` in the same style as the tour's drawings. "What's new" is a full-screen, swipeable illustrated tour like the welcome tour, not a list.
2. If it's a big feature, also add it to the tour in `src/components/Guide.tsx`: a new step, or a line in the last step's list.

Everyone who hasn't seen the newest entry gets "What's new" once, the next time they open the app. New members get the tour instead, which covers everything. You can always open both from Me.

Bug fixes and behind-the-scenes changes don't need an entry, unless people will notice the difference.

## Things to keep

- Only the owner account has `profiles.can_invite`.
- Signing keys, the service role key, the Gemini key and the Firebase service-account JSON never go into this repo.
- Use buttons, not text links. Use the app's own sheets, never native pickers, dropdowns or confirm boxes. Nothing may go off-screen.

## Database changes

New tables or columns go in a new `supabase/<name>.sql` file that is safe to run more than once. Add the same SQL to the end of `supabase/schema.sql`, and add any new table to `TABLES` in `src/lib/server/health.ts` so the health check notices if it's missing.

## Problems and feedback

Errors on people's phones are reported automatically (`src/lib/errorReports.ts`) and show in Me → Admin dashboard → Problems. Server jobs log their failures with `logServerError()`. Check the dashboard after an update.

## Automatic checks

Every upload runs `.github/workflows/checks.yml` (types, lint, unit tests, build, database security). Vercel waits for it (`scripts/wait-for-checks.mjs`, via `vercel.json`) and doesn't publish an upload that fails, so the live site keeps the last good version. When you add a table or change who can see something, add a check to `tests/sql/security.sql`.
