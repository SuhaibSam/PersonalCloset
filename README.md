# HangTag: your closet, online

Photograph your clothes and HangTag turns each piece into a clean studio photo and files it in your closet. Put outfits together on an invisible mannequin, get an outfit for today's weather, try things on before you buy, and share closets with friends and your partner. Invite-only, for a small group.

Live at <https://personalcloset.vercel.app>. The Android app is under **Me → HangTag app**, or on the GitHub Releases page.

---

## What it does

| | |
|---|---|
| **Add clothes** | One photo of a single piece, a whole bed full, or someone wearing an outfit. Every piece is found, cut out and (with AI on) redrawn as a wrinkle-free studio photo on an invisible mannequin. Originals are kept, so pieces can be redrawn later. |
| **Closet** | Search, filter (favourites, seasons, brand), sort, wear counts, "I wore this today", back side of a piece, scan a clothing label to fill in brand, size, fabric and care. |
| **Outfits** | Build outfits as a **Look** (worn together on a mannequin, with tucking, layering, hijabs placed on the shoulders) or a free **Board**. Plan for a day, share as a picture. |
| **What to wear today** | Outfit ideas from your own clothes for today's weather. |
| **Try it on before you buy** | A shop photo or screenshot, shown on your mannequin with clothes you already own. |
| **Fabric studio & designs** | Photograph a fabric and see it made into a garment; save designs and send a tailor card with your measurements. |
| **Your measurements** | Optional; make the mannequin (and studio photos) your shape. |
| **Friends** | Browse each other's closets (pieces marked **Only me** stay hidden) and send outfit ideas. |
| **Partner** | One linked partner can also plan outfits for you on a date, using your measurements. |
| **Notifications** | Friend and partner requests, outfits and ideas made for you, app updates (Android app). |
| **Wear stats, backup, welcome tour** | Most and least worn; download your whole closet as a zip; a short tour for new members (Me → How HangTag works). |

**Site owner tools** (only the account with `can_invite`, see step 8): invite people, set each person's monthly **AI allowance** (or no limit), and **Photo storage** (move photos to Cloudflare).

---

## Running costs

| Service | What it's for | Cost |
|---|---|---|
| Vercel (Hobby) | the website and server | free |
| Supabase (Free) | accounts, database, photos until Cloudflare is set up | free (1 GB photos, 5 GB downloads a month) |
| Cloudflare R2 | photos (recommended) | free up to 10 GB; downloads always free |
| Google Gemini | AI studio photos and the other AI features | about 0.15 AED a piece, capped by a monthly budget you choose |
| Firebase | push notifications | free |
| GitHub Actions | builds the Android app | free |

---

## Set it up

### 1. Database (Supabase)

1. <https://supabase.com> → **New project**.
2. **SQL Editor → New query**: paste all of `supabase/schema.sql` and **Run**. It's safe to run again whenever the file changes (every part checks what's already there).
3. **Project Settings → API Keys**: note the **Project URL**, the **publishable (anon)** key, and the **secret (service_role)** key. The secret key only ever goes into Vercel.
4. **Authentication → URL Configuration**:
   - **Site URL:** `https://personalcloset.vercel.app`
   - **Redirect URLs:** `https://personalcloset.vercel.app/**` and `app.hangtag.twa://auth` (the Android app's Google sign-in)

### 2. Code (GitHub)

Upload the project to a GitHub repository. The web uploader skips folders that start with a dot, so create `.github/workflows/android-release.yml` with **Add file → Create new file** and paste it in.

### 3. Website (Vercel)

Import the repository at <https://vercel.com/new>, add the environment variables below, and deploy. After changing a variable: **Deployments → ⋯ → Redeploy**.

| Variable | What it is | Needed for |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL | everything |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable (anon) key | everything |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase **secret** (service_role / `sb_secret_…`) key, not the publishable one | AI, budgets, notifications, photos |
| `GEMINI_API_KEY` | from <https://aistudio.google.com/apikey> (billing on) | AI features |
| `AI_MONTHLY_LIMIT_USD` | monthly AI budget in US dollars, e.g. `27.2` (≈ 100 AED). Only used until you add a top-up in Me → AI budget (the wallet) | AI features |
| `R2_ACCOUNT_ID` | Cloudflare Account ID (or the bucket's S3 API address) | Cloudflare photos |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | from the R2 API token | Cloudflare photos |
| `R2_BUCKET` | bucket name, e.g. `hangtag-photos` | Cloudflare photos |
| `FIREBASE_SERVICE_ACCOUNT` | Firebase service account key (the whole JSON) | notifications |
| `NOTIFY_SECRET` | any long random text (same as the GitHub secret) | "update available" notifications |
| `CRON_SECRET` | any long random text. Vercel sends it to the evening job (`vercel.json`, 8 pm Dubai) | "Did you wear it?" reminders, owner alerts, Drive backups |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | a Google Cloud OAuth "Web application" client with `https://<your site>/api/drive/callback` as a redirect URI and the Google Drive API turned on | automatic backups to Google Drive (optional) |
| `APP_TIMEZONE` | optional, default `Asia/Dubai`: the time zone for "today" in the evening reminders | |
| `NEXT_PUBLIC_APK_REPO` | optional, `owner/repo` for app updates (default `SuhaibSam/PersonalCloset`) | Android updates |
| `NEXT_PUBLIC_AVATAR` | optional, `off` turns the mannequin Look off | |
| `GEMINI_VISION_MODEL` / `GEMINI_IMAGE_MODEL` | optional model overrides | |

If the secret key is wrong, **Me → AI budget** and **Me → Photo storage** say so.

### 4. AI (Gemini)

Create the key in Google AI Studio and turn on billing for its project (the image model has no free tier). A Google Cloud budget alert is a good extra safety net. When the monthly budget (or someone's own allowance) runs out, the app switches to the free on-device method until the 1st.

### 5. Photos on Cloudflare R2 (recommended)

1. Cloudflare dashboard → **R2 Object Storage** (it may ask for a card to verify; the free tier still applies) → **Create bucket** `hangtag-photos`, location Automatic.
2. Bucket → **Settings → CORS policy**:
   ```json
   [{"AllowedOrigins":["https://personalcloset.vercel.app"],"AllowedMethods":["GET","PUT","HEAD"],"AllowedHeaders":["content-type"],"MaxAgeSeconds":86400}]
   ```
3. **Manage API tokens → Create Account API token**: Object Read & Write, this bucket only, no expiry, no IP filter. Copy the Access Key ID and Secret.
4. Add the four `R2_…` variables in Vercel and redeploy.
5. In the app: **Me → Photo storage → Move photos to Cloudflare**, check a few closets, then **Delete the old copies from Supabase**.

Until Cloudflare answers properly (a brand-new account's address can take a while), the app keeps using Supabase automatically. You can check by opening `https://<account-id>.r2.cloudflarestorage.com`: an "Access Denied" XML page means it's ready.

### 6. Sign in with Google (optional)

Google Cloud → OAuth client (Web application): origin `https://personalcloset.vercel.app`, redirect `https://<project>.supabase.co/auth/v1/callback`. Paste the Client ID and secret into Supabase → **Authentication → Sign In / Providers → Google**.

### 7. Notifications (Firebase)

Firebase console → new project → add an **Android** app with the ID `app.hangtag.twa` → download `google-services.json`. Then **Project settings → Service accounts → Generate new private key** → paste that JSON into Vercel as `FIREBASE_SERVICE_ACCOUNT`.

### 8. The site owner and invites

`supabase/schema.sql` makes `suhaib3146@gmail.com` the site owner (`can_invite`). Change the email there for a different owner. Only the owner can create invite links (**Me → Invite a friend**); people who sign up without one can't use the app.

### 9. The Android app

Built by GitHub Actions (`.github/workflows/android-release.yml`) whenever you publish a release with a tag like `v2.2.0`; `HangTag.apk` is attached to the release, and everyone with the app gets an "update available" notification. Repository secrets (Settings → Secrets and variables → Actions):

| Secret | |
|---|---|
| `HANGTAG_KEYSTORE_BASE64` / `HANGTAG_KEYSTORE_PASSWORD` | the signing key (never commit the key file) |
| `GOOGLE_SERVICES_JSON` | the whole `google-services.json` (notifications) |
| `NOTIFY_SECRET` | same text as in Vercel |

The app shows the live website, so website changes reach it without a new version. A new APK is only needed when something in `app-android/` or a Capacitor plugin changes.

---

## Run it on your computer

```bash
npm install
cp .env.example .env.local   # fill in at least the two Supabase values
npm run dev                  # http://localhost:3000
```

---

## How it's built

- **Next.js 16** (App Router, React 19, TypeScript), **Tailwind CSS 4**, hosted on Vercel.
- **Supabase**: Postgres with row-level security (privacy rules live in the database), Auth (email and Google). Photos in **Cloudflare R2**, or Supabase Storage until moved, always handed out by the server after a permission check.
- **Gemini** (`src/app/api/ai/`): finding and describing pieces, studio redraws, labels, fabric and designs, today's outfits, hijab reference points. Spending is recorded per person in `ai_usage`.
- **On-device fallback** (`src/lib/vision/`): transformers.js models in a Web Worker (YOLOS-Fashionpedia, ISNet, SegFormer clothes, CLIP).
- **Mannequin Look** (`src/features/avatar/`): places each cut-out from its measured outline; hijabs by AI-found shoulder and chin points.
- **Android app** (`app-android/`, Capacitor): native photo picker, Share → HangTag, Google sign-in, push notifications (Firebase).

```
src/app/(app)/        pages: closet, add, item, outfits, today, tryon, fabric, designs, friends, u/[username], stats, settings (Me), share
src/app/api/          ai/*, photos (links, uploads, the move to Cloudflare), notify (push), share-inbox (old app)
src/components/       shared UI (pickers, guide, closet grid, owner panels…)
src/lib/              data, photos, AI client, notifications; server/ = server-only code
supabase/schema.sql   the whole database: tables, privacy rules, functions (run again after updates)
app-android/          the Android app
```

### Privacy rules (enforced by the database)

- Your clothes are visible to you, your partner, and your friends if **Share my closet with friends** is on. **Only me** pieces are visible to nobody else, and neither are their photos.
- Designs, fabric photos, your measurements (except to your partner), AI allowances and notification addresses are private.
- Strangers see only your name and username, so friends can find you.
- Outfits are visible only to their maker and the person who'll wear them. Partners can make outfits for each other; friends can only send ideas, made from your shared clothes, and only if you allow it.
- Only the person an outfit is for can accept it. Only the site owner can invite people or change AI allowances.

### Licences

The app code is yours. The on-device models are downloaded by each browser under their own licences (YOLOS, CLIP, SegFormer: Apache/MIT-style; ISNet: AGPL-3.0, fine for a personal app whose source is public). Review them before any commercial use.
