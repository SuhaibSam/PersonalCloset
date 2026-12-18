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

## Deleting things, storage, and what's worn

- Deleting a piece or an outfit puts it in Recently deleted (`deleted_at`, `src/lib/bin.ts`); the daily job deletes it for good after 30 days with its photos (`src/lib/server/bin.ts`). Server code that reads `items` or `outfits` with the service key must add `.is("deleted_at", null)`: the privacy rules hide deleted rows from people, not from the server.
- Pieces "In storage" (`stored_at`) stay in the closet, but outfit ideas, Finish the look and Clear out skip them. Use `available()` from `src/lib/seasons.ts` when suggesting pieces.
- "I wore this" also writes `wear_log` (one row per piece per day), which Wrapped and stats read. Wear-it selfies live under `<user id>/selfies/` and in `wear_selfies`; only their owner can open them.

## Uptime and speed

`.github/workflows/uptime.yml` checks `/api/health/ping` every 15 minutes (GitHub emails the owner when it fails; `/api/uptime` sends "back up"). It needs the `CRON_SECRET` repository secret. Pages' speed (`src/components/SpeedReporter.tsx` → `/api/vitals` → `web_vitals`) shows in the admin dashboard; it never stores who sent it.

Unit tests import `src/lib` files with their `.ts` extension (`tsconfig.json` allows it), so `node --test` can run them without a build step.

## Repairs, search and backups

- A piece being fixed has `items.repair_since` (friends see "Being fixed"); the details (what, shop, pick-up day) are in `item_repairs`, owner-only. `available()` leaves these pieces out too. The hourly job reminds people the evening before pick-up.
- Closet search reads plain words (`src/lib/search.ts`): kinds of piece, colours, seasons, occasions, states. New words for a kind of piece or occasion go in its lists.
- Style it 5 ways (`src/lib/styleIt.ts`) and Closet gaps (`src/lib/gaps.ts`) use the same colour rules as Finish the look (`colourScore` in `src/lib/finishLook.ts`).
- Every night (22:00 UTC) the hourly job copies all tables to Cloudflare as `_backups/db-<day>.json.gz` (`src/lib/server/dbBackup.ts`), keeping 14. A new table must be added to its `TABLES` list, parents before children. Restoring only adds missing rows, never overwrites. `_backups/` must stay outside everyone's photo folders.

## Prep, hijab styles, another colour

- Tonight's prep (`src/lib/prep.ts`): what to iron or steam is read from the fabric words in a piece's name, material and tags; the care label's "do not iron" wins. Today shows it from 5pm; the hourly job sends one notification in the evening when there's something to do.
- Hijab styles live in `hijab_styles` (owner-only, photos under `<user id>/styles/`), linked to your own outfits in `outfit_styles`. Suggestions (`src/lib/hijabSuggest.ts`) match how dressy the outfit is and the hijab's fabric.
- Another colour: the item page links to `/add?like=<id>`; found pieces are filled in with `fromTemplate` (`src/lib/anotherColour.ts`), keeping their own colour and photo.
