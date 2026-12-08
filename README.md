# Hangtag — a virtual wardrobe for you, your friends and your partner

Take photos of your clothes and Hangtag finds each piece, removes the background, straightens it and files it in your closet. Share closets with friends, and link with your partner so you can put outfits together for each other.

**Everything is free to run:** the AI that recognises and cuts out clothes runs *inside the browser* (open-source models), the website runs on Vercel's free plan, and accounts/photos live in Supabase's free plan.

---

## What's inside

| Feature | How it works |
|---|---|
| Accounts | Email + password sign-up (Supabase Auth). Everyone picks a unique `@username`. |
| Add clothes from photos | Pick **"laid out or hanging"** (one or many items on a bed, floor or hanger) or **"an outfit someone is wearing"**. |
| Multiple items per photo | A clothing detector (YOLOS trained on Fashionpedia) finds each garment. For worn outfits, a clothes-segmentation model splits top, bottoms, shoes, bag, hat, etc. |
| Background removal | ISNet cuts each item out cleanly (transparent background). |
| Straighten & prettify | Each cut-out is rotated square, gently colour-corrected, centred, and shown on a soft studio backdrop. |
| Auto-tagging | Category from the detector, colour name from the pixels, season hints (e.g. coats → autumn/winter). You review everything before saving. |
| **AI studio photos** | Gemini finds each piece; Nano Banana 2.1 redraws it flat, straight and wrinkle-free on a clean background, keeping its colours and prints. ~0.15 AED per piece with a monthly limit (step 5). **Redraw** any piece you don't like. |
| Closet | Filter by category, season, favourites; search; sort by newest / least worn / colour. "I wore this today" counter. |
| Friends | Search by username, send/accept requests, browse friends' closets. Turn sharing off in **Me**, or mark single items **Only me**. |
| Couples | Link one partner. Build an outfit for them on a drag-and-drop board (from their closet and yours), add a note and a date, and send it. They can **Love it** or say **Not this time**, with a reply. |
| Works like an app | Add it to your phone's home screen (Share → Add to Home Screen). The camera opens straight from **Add**. |

---

## Set it up (about 15 minutes)

You need free accounts on **GitHub**, **Supabase** and **Vercel**.

### 1. Create the database (Supabase)

1. Go to <https://supabase.com> → **New project**. Pick any name and a strong database password. Choose the region closest to you.
2. When it's ready, open **SQL Editor** → **New query**.
3. Open the file `supabase/schema.sql` from this project, copy everything, paste it in and press **Run**. You should see "Success". (This creates the tables, the privacy rules and the private photo storage.)
4. Open **Project Settings → API** (or **Data API**) and keep this tab open — you'll need the **Project URL** and the **anon / publishable key**.

### 2. Put the code on GitHub

1. Unzip this project.
2. On <https://github.com/new> create a new repository (e.g. `hangtag`). Private is fine.
3. Click **uploading an existing file**, drag in **everything inside the unzipped folder** (including the `src`, `public` and `supabase` folders), and **Commit changes**.
   *(Or with git: `git init && git add . && git commit -m "Hangtag" && git remote add origin <your repo url> && git push -u origin main`.)*

### 3. Deploy on Vercel

1. Go to <https://vercel.com/new> and import your GitHub repository.
2. Before clicking Deploy, open **Environment Variables** and add:

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | the Project URL from step 1.4 |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the anon / publishable key from step 1.4 |

3. Click **Deploy**. After a minute you'll get a link like `https://hangtag-yourname.vercel.app`.

### 4. Tell Supabase your website address

In Supabase → **Authentication → URL Configuration**:

- **Site URL**: your Vercel link (e.g. `https://hangtag-yourname.vercel.app`)
- **Redirect URLs**: add `https://hangtag-yourname.vercel.app/**`

This makes the "confirm your email" links open your site.
*Tip:* for a small private group you can turn off email confirmation in **Authentication → Sign In / Providers → Email → Confirm email**, so people can log in right after signing up.

### 5. Turn on AI studio photos (Gemini)

With this on, every piece is found by Gemini and redrawn by **Nano Banana 2.1** as a flat, straight, wrinkle-free product photo (hangers, people and other clothes removed). It costs about **$0.04 (≈0.15 AED) per piece**, billed to your Google account, with a monthly limit you set. Without it, the app uses the free on-device method.

1. Go to <https://aistudio.google.com/apikey> → **Create API key** (it creates a Google Cloud project for you).
2. Turn on billing for that project: in AI Studio open **Billing** (or <https://console.cloud.google.com/billing>) and link a payment card. Nano Banana 2.1 has no free tier, so this is required.
3. *(Recommended)* In Google Cloud → **Billing → Budgets & alerts**, create a budget (e.g. 100 AED) so Google emails you if spending gets close.
4. In Supabase → **Project Settings → API keys**, copy the **service_role / secret** key. (Keep it secret — it only goes into Vercel.)
5. Run the latest `supabase/schema.sql` again in the SQL Editor (it adds the `ai_usage` table used for the monthly limit).
6. In Vercel → **Settings → Environment Variables**, add:

   | Name | Value |
   |---|---|
   | `GEMINI_API_KEY` | the key from step 1 |
   | `SUPABASE_SERVICE_ROLE_KEY` | the key from step 4 |
   | `AI_MONTHLY_LIMIT_USD` | `27.2` (≈ 100 AED; change any time) |

7. **Deployments → ⋯ → Redeploy.**

When the monthly limit is reached, the app quietly switches to the free on-device method until the 1st of next month.

### 6. (Optional) Sign in with Google

1. Go to <https://console.cloud.google.com> and pick (or create) a project.
2. **APIs & Services → OAuth consent screen** (Google Auth Platform → Branding): app name "Hangtag", your email as support and developer contact. Under **Audience**, choose **External** and press **Publish app** so anyone with a Google account can sign in (otherwise only test users you add can).
3. **Clients → Create client** (or Credentials → Create credentials → OAuth client ID): type **Web application**.
   - **Authorized JavaScript origins:** your site, e.g. `https://personal-closet.vercel.app`
   - **Authorized redirect URIs:** `https://YOUR-PROJECT.supabase.co/auth/v1/callback` (Supabase shows this exact URL on its Google provider page)
   - Create, then copy the **Client ID** and **Client secret**.
4. In Supabase → **Authentication → Sign In / Providers → Google**: switch it on, paste the Client ID and secret, **Save**.
5. Check Supabase → **Authentication → URL Configuration**: Site URL is your Vercel link and Redirect URLs include `https://your-site.vercel.app/**` (step 4 above).
6. Run the latest `supabase/schema.sql` once more (it adds username suggestions for Google sign-ups).

People who sign in with Google are asked once to pick a username (pre-filled from their Gmail address). Anyone can change their username later under **Me**.

### 7. Invite people

Share your link. Everyone signs up, then finds each other under **Friends** by username. To link as a couple, add each other as friends first, then tap **Link as partner**.

---

## Outfit look (invisible mannequin)

In the outfit builder, **Look** shows the outfit the way fashion sites show a "shop the look": clothes on an invisible mannequin, lined up shoulder to waist to hem, with shoes underneath. **Board** is the free-arrange view.

- AI studio photos show clothes in their worn 3D shape (invisible mannequin, front view), so pieces line up when combined. Hijabs are shown draped as worn.
- Shoes keep the angle you photographed (side stays side; a top-down photo becomes a three-quarter view). In outfits they're flipped so every pair points the same way.
- Bags are shown at three-quarters, caps slightly turned, watches with the dial facing you.
- Layering: tee under a shirt or jacket, jacket over the top, abaya or dress over trousers. **Tuck the top in** is a per-outfit switch (and shows the belt).
- Necklaces sit at the collar, ties under it; hats and hijabs on the invisible head. Earrings, watches, bracelets, rings, glasses and bags appear as tiles beside the outfit.

Items added before this change were photographed flat; press **Redraw** (about 0.15 AED each) to remake them in the new style.

It's an add-on: set `NEXT_PUBLIC_AVATAR=off` in Vercel to switch it off, or see `src/features/avatar/REMOVE.md` to remove it.

## Using it

- **Add clothes → Take a photo / Choose photos.** The first time, the browser downloads the AI models (about 300 MB with **Best** detection, or about 200 MB with **Lighter** — choose on the Add page; best on Wi-Fi); after that they're cached on the device and it's much faster. Processing happens on your phone/computer — photos are only uploaded when you press **Add to closet**.
- **Best photos:** plain surface that contrasts with the clothes, a little space between pieces, shot from straight above, good light. For worn outfits, a full-body mirror photo works well.
- **Wrong detection?** Untick it on the review screen, rename it, or change its category. If a photo fails, you can add it as it is.

---

## Run it on your computer (optional)

```bash
npm install
cp .env.example .env.local   # then fill in your Supabase values
npm run dev                  # open http://localhost:3000
```

---

## How it's built

- **Next.js 16** (App Router, React 19, TypeScript) + **Tailwind CSS 4**
- **Supabase**: Postgres with row-level security (privacy rules are enforced by the database, not just the UI), Auth, private Storage with signed URLs
- **transformers.js 4** in a Web Worker, loaded from the jsDelivr CDN at runtime:
  - `onnx-community/yolos-fashionpedia-ONNX` — clothing detector trained on the Fashionpedia dataset
  - `onnx-community/ISNet-ONNX` — background removal
  - `Xenova/segformer_b2_clothes` — splitting worn outfits into pieces
  - `Xenova/clip-vit-base-patch32` — names each piece when the detector can't run on a device (the app then splits the photo by separate shapes, so leave a little space between items)
- Straightening (minimum-area rotation of the garment outline), colour naming (k-means + Lab colour distance) and tidy-up are plain TypeScript in `src/lib/vision/`.
- **AI studio photos**: `src/app/api/ai/` — `analyze` (Gemini Flash finds and describes items), `redraw` (Nano Banana 2.1 makes the product photo), and a monthly spending limit tracked in the `ai_usage` table.

```
src/
  app/                 pages (closet, add, item, outfits, friends, u/[username], settings, login, signup)
  app/api/ai/          Gemini endpoints (analyze, redraw, budget status)
  components/          closet grid, garment card, outfit board, nav
  lib/vision/          in-browser AI worker + image processing
supabase/schema.sql    database, privacy rules, storage
```

### Privacy rules (enforced in the database)

- Your clothes are visible to **you**, your **partner**, and your **friends** (if "Share my closet with friends" is on).
- Items marked **Only me** are visible to nobody else.
- Strangers can see your name and username (so friends can find you), nothing else.
- Outfits are visible only to the person who made them and the person who'll wear them. Only linked partners can make outfits for each other.

### Notes on licences

The app code is yours. The AI model weights are downloaded by each user's browser from Hugging Face under their own licences (YOLOS, CLIP and SegFormer: Apache/MIT-style; ISNet: AGPL-3.0, which is fine for a personal/friends app whose source is on GitHub). If you ever turn this into a commercial product, review those licences or swap models in `src/lib/constants.ts`.
