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
| **Studio look** (optional) | AI redraws an item as a smooth, wrinkle-free flat-lay. Your clean cut-out is always kept; switch between them anytime. Needs a free Hugging Face token (see step 5). |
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

### 5. (Optional) Turn on "Studio look"

1. Create a free account at <https://huggingface.co>, then go to **Settings → Access Tokens → Create new token** → *Fine-grained*, tick **"Make calls to Inference Providers"**, and create it.
2. In Vercel → your project → **Settings → Environment Variables**, add `HF_TOKEN` with that token, then **Deployments → ⋯ → Redeploy**.

Free Hugging Face accounts get a small monthly credit, enough for a handful of studio images; after that the button shows a clear message until next month (or you can upgrade). Everything else in the app keeps working without it. Only signed-in users of your app can use your token.

### 6. Invite people

Share your link. Everyone signs up, then finds each other under **Friends** by username. To link as a couple, add each other as friends first, then tap **Link as partner**.

---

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
- **Studio look**: `src/app/api/studio/route.ts` calls `black-forest-labs/FLUX.1-Kontext-dev` through Hugging Face Inference Providers. Change the model with `HF_STUDIO_MODEL`.

```
src/
  app/                 pages (closet, add, item, outfits, friends, u/[username], settings, login, signup)
  app/api/studio/      optional AI studio-look endpoint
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
