"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Empty, ErrorNote, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { fetchPhoto } from "@/lib/photos";
import { fitText, roundRect, sharePicture } from "@/lib/shareOutfit";
import { supabase } from "@/lib/supabase";
import { displayPath, type Item, type OutfitWear } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { wrapped, wrappedYear, type WearLog, type Wrapped } from "@/lib/wrapped";

// HangTag Wrapped: your year in clothes, as a short story you tap through, ending with a card to share.

type Slide = { key: string; tone: string; body: React.ReactNode };
const TONES = {
  ink: "bg-ink text-on-ink",
  manila: "bg-manila text-on-manila",
  cobalt: "bg-cobalt text-on-ink",
  paper: "bg-paper text-ink",
  rose: "bg-rose-soft text-ink",
};

function Big({ n, unit }: { n: number | string; unit: string }) {
  return (
    <p className="font-display leading-none">
      <span className="block text-[clamp(4.5rem,22vw,8rem)] font-extrabold tracking-tight">{n}</span>
      <span className="mt-1 block text-2xl font-bold">{unit}</span>
    </p>
  );
}

function Photo({ url, className = "" }: { url?: string; className?: string }) {
  return (
    <span className={`stage grid place-items-center overflow-hidden rounded-2xl ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt="" className="h-full w-full object-contain p-2" />}
    </span>
  );
}

/** The share card: 1080×1350, the year's headline numbers, colours and style type. */
async function wrappedPicture(w: Wrapped, name: string, topUrl?: string): Promise<Blob> {
  const W = 1080, H = 1350, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  await document.fonts?.ready;
  ctx.fillStyle = "#1b2130"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#ead9b2"; roundRect(ctx, 60, 60, W - 120, 300, 40); ctx.fill();
  ctx.fillStyle = "#1b2130";
  ctx.font = "800 44px 'Instrument Sans', system-ui, sans-serif";
  ctx.fillText(fitText(ctx, `${name}'s ${w.year} in clothes`, W - 220), 110, 150);
  ctx.font = "800 96px 'Bricolage Grotesque', system-ui, sans-serif";
  ctx.fillText(fitText(ctx, w.personality.title, W - 220), 110, 280);

  // numbers
  const stats = [[w.days, "days dressed"], [w.outfits, "outfits worn"], [w.added, "pieces added"]] as const;
  stats.forEach(([n, label], i) => {
    const x = 90 + i * 310;
    ctx.fillStyle = "#ffffff"; ctx.font = "800 110px 'Bricolage Grotesque', system-ui, sans-serif";
    ctx.fillText(String(n), x, 520);
    ctx.fillStyle = "#c3c8d4"; ctx.font = "600 34px 'Instrument Sans', system-ui, sans-serif";
    ctx.fillText(label, x, 570);
  });

  // colours, as stripes of fabric
  if (w.colours.length) {
    ctx.fillStyle = "#c3c8d4"; ctx.font = "600 34px 'Instrument Sans', system-ui, sans-serif";
    ctx.fillText("Top colours", 90, 680);
    let x = 90; const width = W - 180;
    const sum = w.colours.reduce((a, b) => a + b.share, 0) || 1;
    for (const col of w.colours) {
      const cw = (col.share / sum) * width;
      ctx.fillStyle = col.hex; ctx.fillRect(x, 710, cw, 90);
      x += cw;
    }
    ctx.strokeStyle = "rgba(255,255,255,.5)"; ctx.lineWidth = 3; ctx.strokeRect(90, 710, width, 90);
    ctx.fillStyle = "#ffffff"; ctx.font = "700 36px 'Instrument Sans', system-ui, sans-serif";
    ctx.fillText(fitText(ctx, w.colours.slice(0, 3).map((c) => c.name).join(", "), width), 90, 850);
  }

  // most-worn piece
  const top = w.topPieces[0];
  if (top) {
    ctx.fillStyle = "#ffffff"; roundRect(ctx, 90, 920, 300, 300, 32); ctx.fill();
    if (topUrl) {
      try {
        const bmp = await createImageBitmap(await (await fetchPhoto(topUrl)).blob());
        const k = Math.min(260 / bmp.width, 260 / bmp.height);
        ctx.drawImage(bmp, 90 + (300 - bmp.width * k) / 2, 920 + (300 - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
        bmp.close();
      } catch { /* no photo: the white square stays */ }
    }
    ctx.fillStyle = "#c3c8d4"; ctx.font = "600 34px 'Instrument Sans', system-ui, sans-serif";
    ctx.fillText("Most worn", 430, 990);
    ctx.fillStyle = "#ffffff"; ctx.font = "800 54px 'Bricolage Grotesque', system-ui, sans-serif";
    ctx.fillText(fitText(ctx, top.item.name, W - 520), 430, 1060);
    ctx.fillStyle = "#ead9b2"; ctx.font = "700 40px 'Instrument Sans', system-ui, sans-serif";
    ctx.fillText(`${top.times} time${top.times === 1 ? "" : "s"}`, 430, 1120);
  }

  ctx.fillStyle = "#ead9b2"; ctx.font = "800 40px 'Bricolage Grotesque', system-ui, sans-serif";
  const label = "HangTag Wrapped", lw = ctx.measureText(label).width;
  ctx.fillText(label, W - 90 - lw, H - 70);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't make the picture."))), "image/png"));
}

function Story() {
  const { session, profile } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const year = Number(params.get("year")) || wrappedYear() || new Date().getFullYear() - 1;
  const [data, setData] = useState<Wrapped | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    if (!session) return;
    (async () => {
      const db = supabase(), uid = session.user.id;
      const [{ data: items, error: e1 }, { data: wears }, { data: log }] = await Promise.all([
        db.from("items").select("*").eq("owner_id", uid),
        db.from("outfit_wears").select("*").eq("owner_id", uid).gte("day", `${year - 1}-01-01`).lte("day", `${year}-12-31`),
        db.from("wear_log").select("item_id, day").eq("owner_id", uid).lte("day", `${year}-12-31`).limit(20000),
      ]);
      if (e1) return setError(e1.message);
      setData(wrapped((items ?? []) as Item[], (wears ?? []) as OutfitWear[], (log ?? []) as WearLog[], year));
    })();
  }, [session, year]);

  const photos = useSignedUrls(data ? [...data.topPieces.map((p) => displayPath(p.item)), data.rediscovered ? displayPath(data.rediscovered.item) : null] : []);
  const first = (profile?.display_name || profile?.username || "My").split(" ")[0];

  const slides: Slide[] = useMemo(() => {
    if (!data) return [];
    const s: Slide[] = [];
    s.push({ key: "intro", tone: TONES.ink, body: (
      <div className="flex h-full flex-col justify-between">
        <svg viewBox="0 0 120 70" className="h-16 w-28" aria-hidden="true">
          <path d="M8 35 30 8h82v54H30z" fill="var(--color-manila)" stroke="var(--color-manila-dark)" strokeWidth="3" />
          <circle cx="31" cy="35" r="6" fill="var(--color-manila-dark)" />
          <text x="72" y="44" textAnchor="middle" fontSize="24" fontWeight="800" fill="#1b2130" fontFamily="var(--font-display)">{data.year}</text>
        </svg>
        <div>
          <p className="text-lg font-semibold opacity-80">{first === "My" ? "Your" : `${first}, your`}</p>
          <h1 className="text-[clamp(2.75rem,12vw,4.5rem)] font-extrabold leading-[0.95]">year in clothes</h1>
          <p className="mt-4 max-w-xs text-base opacity-80">What you wore, what you loved and what you rediscovered. Tap to start.</p>
        </div>
      </div>
    ) });
    if (data.days) s.push({ key: "days", tone: TONES.manila, body: (
      <div className="flex h-full flex-col justify-end">
        <p className="mb-6 text-lg font-semibold">You got dressed and told HangTag about it on</p>
        <Big n={data.days} unit={data.days === 1 ? "day" : "days"} />
        {data.busiestMonth && <p className="mt-6 text-lg">Your busiest month was <b>{data.busiestMonth}</b>.</p>}
      </div>
    ) });
    if (data.outfits) s.push({ key: "outfits", tone: TONES.cobalt, body: (
      <div className="flex h-full flex-col justify-end">
        <p className="mb-6 text-lg font-semibold">You wore your saved outfits</p>
        <Big n={data.outfits} unit={data.outfits === 1 ? "time" : "times"} />
        {data.occasion && <p className="mt-6 text-lg">Most of all, you dressed for <b>{data.occasion}</b>.</p>}
      </div>
    ) });
    if (data.topPieces[0]) {
      const [top, ...rest] = data.topPieces;
      s.push({ key: "top", tone: TONES.paper, body: (
        <div className="flex h-full flex-col">
          <p className="text-lg font-semibold">Your most-worn piece</p>
          <Photo url={photos[displayPath(top.item)]} className="mt-4 min-h-0 w-full flex-1" />
          <h2 className="mt-4 text-3xl font-extrabold leading-tight [overflow-wrap:anywhere]">{top.item.name}</h2>
          <p className="text-lg text-mute">{top.times} time{top.times === 1 ? "" : "s"}</p>
          {rest.length > 0 && (
            <p className="mt-3 text-sm text-mute">Close behind: {rest.map((r) => `${r.item.name} (${r.times})`).join(", ")}.</p>
          )}
        </div>
      ) });
    }
    if (data.colours.length) s.push({ key: "colours", tone: TONES.ink, body: (
      <div className="flex h-full flex-col">
        <p className="text-lg font-semibold">The colours you wore most</p>
        <ul className="mt-6 flex min-h-0 flex-1 flex-col gap-2">
          {data.colours.map((col, i) => (
            <li key={col.name} className="flex min-h-12 items-end rounded-2xl p-4 ring-1 ring-on-ink/20" style={{ background: col.hex, flexGrow: Math.max(1, Math.round(col.share * 10)) }}>
              <span className={`rounded-full bg-paper px-3 py-1 text-sm font-semibold text-ink ${i === 0 ? "text-base" : ""}`}>{col.name} · {Math.round(col.share * 100)}%</span>
            </li>
          ))}
        </ul>
      </div>
    ) });
    if (data.rediscovered) {
      const r = data.rediscovered;
      s.push({ key: "back", tone: TONES.rose, body: (
        <div className="flex h-full flex-col">
          <p className="text-lg font-semibold">Welcome back</p>
          <Photo url={photos[displayPath(r.item)]} className="mt-4 min-h-0 w-full flex-1" />
          <h2 className="mt-4 text-3xl font-extrabold leading-tight [overflow-wrap:anywhere]">{r.item.name}</h2>
          <p className="text-lg">You wore it again after <b>{r.gap} days</b> apart.</p>
        </div>
      ) });
    }
    s.push({ key: "added", tone: TONES.manila, body: (
      <div className="flex h-full flex-col justify-end">
        <p className="mb-6 text-lg font-semibold">New to your closet this year</p>
        <Big n={data.added} unit={data.added === 1 ? "piece" : "pieces"} />
        {data.addedTop && data.added > 1 && <p className="mt-6 text-lg">Mostly {data.addedTop}.</p>}
        {data.unworn.length > 0 && (
          <div className="relative z-10 mt-6 rounded-2xl bg-white/55 p-4 text-on-manila">
            <p><b>{data.unworn.length}</b> piece{data.unworn.length === 1 ? "" : "s"} didn&apos;t get worn at all this year.</p>
            <Link href="/clearout" className="btn btn-sm mt-3 bg-on-manila text-manila hover:opacity-90">Open Clear out</Link>
          </div>
        )}
      </div>
    ) });
    s.push({ key: "you", tone: TONES.cobalt, body: (
      <div className="flex h-full flex-col justify-end">
        <p className="mb-4 text-lg font-semibold">Your style this year</p>
        <h2 className="text-[clamp(2.5rem,11vw,4rem)] font-extrabold leading-[0.95]">{data.personality.title}</h2>
        <p className="mt-5 max-w-sm text-lg">{data.personality.line}</p>
      </div>
    ) });
    return s;
  }, [data, photos, first]);

  const last = slides.length; // the share card comes after the slides
  const go = useCallback((d: number) => setAt((a) => Math.max(0, Math.min(last, a + d))), [last]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [go]);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <div className="mt-10"><Spinner label="Looking back at your year…" /></div>;
  if (!data.enough) return (
    <Empty title={`Not enough to wrap up for ${year}`} body="Tap “I wore this” on pieces and outfits, and next time there'll be a whole year to look back on." href="/closet" cta="Go to your closet" />
  );

  const share = async () => {
    setSharing(true);
    try { await sharePicture(await wrappedPicture(data, first === "My" ? "My" : first, data.topPieces[0] && photos[displayPath(data.topPieces[0].item)]), `HangTag Wrapped ${year}`); }
    catch (e) { setError((e as Error).message); }
    setSharing(false);
  };

  const slide = slides[at];
  return (
    <div className="mx-auto max-w-md">
      <div className="mb-3 flex gap-1" aria-hidden="true">
        {[...slides, null].map((_, i) => <span key={i} className={`h-1 flex-1 rounded-full ${i <= at ? "bg-ink" : "bg-line"}`} />)}
      </div>
      <section aria-live="polite" aria-label={`Wrapped, ${at + 1} of ${last + 1}`}
        className={`relative h-[min(36rem,calc(100dvh-14rem))] min-h-[26rem] overflow-hidden rounded-3xl p-6 ${slide ? slide.tone : TONES.paper}`}>
        {slide ? (
          <>
            {slide.body}
            {/* tap the left side to go back, anywhere else for the next slide */}
            <button className="absolute inset-y-0 left-0 w-1/3 cursor-w-resize" aria-hidden="true" onClick={() => go(-1)} tabIndex={-1} />
            <button className="absolute inset-y-0 right-0 w-2/3 cursor-e-resize" aria-hidden="true" onClick={() => go(1)} tabIndex={-1} />
          </>
        ) : (
          <div className="flex h-full flex-col">
            <p className="text-lg font-semibold">That&apos;s a wrap</p>
            <dl className="mt-5 grid grid-cols-3 gap-3 text-center">
              {([[data.days, "days dressed"], [data.outfits, "outfits worn"], [data.added, "pieces added"]] as const).map(([n, l]) => (
                <div key={l} className="rounded-2xl bg-chalk px-1 py-3">
                  <dt className="sr-only">{l}</dt>
                  <dd className="font-display text-3xl font-extrabold">{n}</dd>
                  <dd className="text-xs text-mute">{l}</dd>
                </div>
              ))}
            </dl>
            {data.colours.length > 0 && (
              <div className="mt-4 flex h-10 overflow-hidden rounded-xl ring-1 ring-black/15 dark:ring-white/30">
                {data.colours.map((c) => <span key={c.name} style={{ background: c.hex, flexGrow: Math.max(0.05, c.share) }} title={c.name} />)}
              </div>
            )}
            <div className="mt-5 rounded-2xl bg-manila p-4 text-on-manila">
              <p className="text-sm font-semibold">Your style</p>
              <p className="font-display text-2xl font-extrabold">{data.personality.title}</p>
            </div>
            <div className="mt-auto grid gap-2 pt-4">
              <button className="btn btn-primary w-full justify-center !py-3" onClick={share} disabled={sharing}>{sharing ? "Making the picture…" : "Share my Wrapped"}</button>
              <button className="btn btn-ghost w-full justify-center" onClick={() => setAt(0)}>Watch again</button>
            </div>
          </div>
        )}
      </section>
      <div className="mt-3 flex items-center justify-between gap-3">
        <button className="btn btn-ghost btn-sm" onClick={() => (at ? go(-1) : router.back())}>{at ? "Back" : "Close"}</button>
        <span className="text-sm text-mute">{at + 1} of {last + 1}</span>
        {at < last ? <button className="btn btn-primary btn-sm" onClick={() => go(1)}>Next</button> : <button className="btn btn-ghost btn-sm" onClick={() => router.push("/today")}>Done</button>}
      </div>
    </div>
  );
}

export default function WrappedPage() {
  return <Suspense fallback={<Spinner />}><Story /></Suspense>;
}
