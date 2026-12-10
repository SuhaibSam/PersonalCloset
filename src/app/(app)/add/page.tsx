"use client";

import { takeHandOffWith } from "@/lib/handoff";
import { canPickNatively, pickNatively } from "@/lib/appVersion";
import { isNativeApp } from "@/lib/native";
import { PhotoPicker } from "@/components/PhotoPicker";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ErrorNote, PageTitle } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { BUCKET, CATEGORIES, SEASONS } from "@/lib/constants";
import { supabase } from "@/lib/supabase";
import { onModelProgress } from "@/lib/vision/client";
import { aiReadLabel, aiStatus, cachedAiStatus, AiError, type AiStatus } from "@/lib/ai";
import {
  makeBackCutout, processPhotoAI, detectorMode, getDetectorPref, loadPhoto, plainCandidate, processPhoto, recoverFromCrash, resetDetector,
  setDetectorPref, toBlob, type Candidate, type DetectorPref, type Mode,
} from "@/lib/vision/process";

type Failed = { index: number; name: string; error: string };

export default function AddPage() {
  const { session } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("laid");
  const [photos, setPhotos] = useState<File[]>([]);
  const [phase, setPhase] = useState<"pick" | "working" | "review" | "saving">("pick");
  const [step, setStep] = useState("");
  const [download, setDownload] = useState<Record<string, number>>({});
  const [cands, setCands] = useState<Candidate[]>([]);
  const [failed, setFailed] = useState<Failed[]>([]);
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false); // still working on photos while the review screen is open
  const cameraRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);
  const browseRef = useRef<HTMLInputElement>(null);
  const [gallery, setGallery] = useState(false); // the app's own gallery (Android app)
  const choosePhotos = () => (isNativeApp() ? setGallery(true) : canPickNatively() ? pickNatively("/add", { mode, multiple: true }) : filesRef.current?.click());

  const [pref, setPref] = useState<DetectorPref>("full");
  const [active, setActive] = useState<DetectorPref | null>("full");
  useEffect(() => {
    recoverFromCrash();
    setPref(getDetectorPref());
    setActive(detectorMode());
  }, []);
  const choosePref = (p: DetectorPref) => { setDetectorPref(p); setPref(p); setActive(detectorMode()); };

  // AI studio photos (Gemini), billed to the site owner, with a monthly limit.
  const [ai, setAi] = useState<AiStatus>({ enabled: false });
  const [aiKnown, setAiKnown] = useState(false); // don't show either option box until we know
  const [useAi, setUseAi] = useState(true);
  const [aiNote, setAiNote] = useState("");
  const [redoing, setRedoing] = useState<string | null>(null);
  useEffect(() => {
    const cached = cachedAiStatus();
    if (cached) { setAi(cached); setAiKnown(true); }
    aiStatus().then((s) => { setAi(s); setAiKnown(true); });
  }, []);
  const aiOn = ai.enabled && useAi;
  const aed = (usd: number) => Math.max(0, usd * 3.6725).toFixed(0);

  useEffect(() => onModelProgress((p) => setDownload((d) => ({ ...d, [p.model]: p.progress }))), []);
  useEffect(() => () => cands.forEach((c) => URL.revokeObjectURL(c.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  // photos shared from another app (Share → HangTag → Add to my closet): start once we know whether AI is on
  const [shared, setShared] = useState<File[]>([]);
  useEffect(() => {
    const h = takeHandOffWith("/add");
    if (h.mode === "laid" || h.mode === "worn") setMode(h.mode);
    setShared(h.files);
  }, []);
  useEffect(() => { if (shared.length && aiKnown) { run(shared); setShared([]); } }, [shared, aiKnown]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(files: File[]) {
    if (!files.length) return;
    const offset = photos.length;
    setPhotos((p) => [...p, ...files]);
    setPhase((ph) => (ph === "review" ? "review" : "working"));
    setBusy(true);
    setError("");
    for (let i = 0; i < files.length; i++) {
      const index = offset + i;
      const prefix = files.length > 1 ? `Photo ${i + 1} of ${files.length}: ` : "";
      try {
        let found: Candidate[] = [];
        if (aiOn && session) {
          try {
            found = await processPhotoAI(files[i], mode, index, (s) => setStep(prefix + s), session.access_token, {
              // Show the items as soon as Gemini has found them, then fill in each picture as it's ready.
              onFound: (placeholders) => {
                setCands((cs) => [...cs, ...placeholders]);
                setPhase("review");
              },
              onReady: (done) => {
                setCands((cs) => cs.map((c) => (c.key !== done.key ? c : {
                  // keep anything the person already edited on the card
                  ...done, name: c.name, category: c.category, brand: c.brand, size: c.size, seasons: c.seasons,
                  include: c.include, brandEvidence: c.brandEvidence, material: c.material, care: c.care, pending: false,
                })));
              },
            });
          } catch (e) {
            const msg = e instanceof AiError ? e.message : "The AI couldn't read this photo.";
            setAiNote(`${msg} Used the free on-device method instead.`);
            if (e instanceof AiError && e.code === "budget") setAi((a) => ({ ...a, enabled: false }));
          }
        }
        if (!found.length) {
          found = await processPhoto(files[i], mode, index, (s) => setStep(prefix + s));
          if (!found.length) throw new Error("No clothes found in this photo.");
          setCands((c) => [...c, ...found]);
        }
      } catch (e: any) {
        console.error(e);
        setFailed((f) => [...f, { index, name: files[i].name, error: e?.message ?? String(e) }]);
      }
    }
    setStep("");
    setBusy(false);
    setActive(detectorMode());
    aiStatus().then(setAi);
    setPhase("review");
  }

  const labelRef = useRef<HTMLInputElement>(null);
  const [labelFor, setLabelFor] = useState<string | null>(null);
  const [labelBusy, setLabelBusy] = useState<string | null>(null);
  async function onLabelPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    const key = labelFor;
    if (!file || !key || !session) return;
    setLabelBusy(key);
    try {
      const blob = await toBlob(await loadPhoto(file, 1600), "image/jpeg", 0.9);
      const info = await aiReadLabel(blob, session.access_token);
      setCands((cs) => cs.map((c) => (c.key === key ? {
        ...c,
        brand: info.brand || c.brand, brandEvidence: info.brand ? "label photo" : c.brandEvidence,
        size: info.size || c.size, material: info.material || c.material, care: info.care || c.care,
        note: [info.brand, info.size, info.material].some(Boolean) ? "Label read." : "Couldn't read that label. Try a closer, sharper photo.",
      } : c)));
    } catch (err) {
      update(key, { note: `Label not read: ${(err as Error).message}` });
    } finally {
      setLabelBusy(null);
    }
  }

  // ── back side ──
  const backRef = useRef<HTMLInputElement>(null);
  const [backFor, setBackFor] = useState<string | null>(null);
  const [backBusy, setBackBusy] = useState<string | null>(null);
  const [showBack, setShowBack] = useState<Record<string, boolean>>({});
  async function onBackPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    const c = cands.find((x) => x.key === backFor);
    if (!file || !c) return;
    setBackBusy(c.key);
    try {
      const back = await makeBackCutout(file, {
        description: c.aiDescription || [c.name, c.color, c.pattern].filter(Boolean).join(", "),
        color: c.color, category: c.category, backdrop: c.backdrop, fit: c.fit,
      }, aiOn && session ? session.access_token : undefined);
      if (c.back) URL.revokeObjectURL(c.back.url);
      update(c.key, { back, note: undefined });
      setShowBack((s) => ({ ...s, [c.key]: true }));
    } catch (err) {
      update(c.key, { note: `Back not added: ${(err as Error).message}` });
    } finally {
      setBackBusy(null);
      aiStatus().then(setAi);
    }
  }

  async function redo(c: Candidate) {
    if (!c.redo) return;
    setRedoing(c.key);
    try {
      const { cutout, url } = await c.redo();
      URL.revokeObjectURL(c.url);
      update(c.key, { cutout, url, note: undefined });
    } catch (e) {
      update(c.key, { note: `Redraw failed: ${(e as Error).message}` });
    } finally {
      setRedoing(null);
      aiStatus().then(setAi);
    }
  }

  async function addPlain(f: Failed) {
    const c = await plainCandidate(photos[f.index], f.index);
    setCands((cs) => [...cs, c]);
    setFailed((fs) => fs.filter((x) => x !== f));
  }

  const update = (key: string, patch: Partial<Candidate>) =>
    setCands((cs) => cs.map((c) => (c.key === key ? { ...c, ...patch } : c)));

  async function save() {
    if (!session) return;
    const chosen = cands.filter((c) => c.include);
    if (!chosen.length) return setError("Pick at least one item to add.");
    setPhase("saving");
    setError("");
    const db = supabase();
    const uid = session.user.id;
    try {
      const originals: Record<number, string> = {};
      if (keepOriginal) {
        for (const idx of new Set(chosen.map((c) => c.photoIndex))) {
          setStep("Saving original photos…");
          const blob = await toBlob(await loadPhoto(photos[idx]), "image/jpeg", 0.85);
          const path = `${uid}/originals/${crypto.randomUUID()}.jpg`;
          const { error } = await db.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg" });
          if (!error) originals[idx] = path;
        }
      }
      const rows = [];
      for (let i = 0; i < chosen.length; i++) {
        const c = chosen[i];
        setStep(`Hanging up item ${i + 1} of ${chosen.length}…`);
        const ext = c.cutout.type === "image/webp" ? "webp" : "png";
        const id = crypto.randomUUID();
        const path = `${uid}/items/${id}.${ext}`;
        const { error } = await db.storage.from(BUCKET).upload(path, c.cutout, { contentType: c.cutout.type });
        if (error) throw error;
        let back_path: string | null = null, back_original_path: string | null = null;
        if (c.back) {
          const bext = c.back.cutout.type === "image/webp" ? "webp" : "png";
          back_path = `${uid}/items/${id}-back.${bext}`;
          const r1 = await db.storage.from(BUCKET).upload(back_path, c.back.cutout, { contentType: c.back.cutout.type });
          if (r1.error) throw r1.error;
          if (keepOriginal) {
            back_original_path = `${uid}/originals/${id}-back.jpg`;
            const r2 = await db.storage.from(BUCKET).upload(back_original_path, c.back.original, { contentType: "image/jpeg" });
            if (r2.error) back_original_path = null;
          }
        }
        rows.push({
          id, owner_id: uid, name: c.name.trim() || "Untitled", category: c.category,
          color: c.color, color_hex: c.colorHex, seasons: c.seasons, image_path: path,
          original_path: originals[c.photoIndex] ?? null,
          brand: c.brand?.trim() || null, size: c.size?.trim() || null, material: c.material || null,
          pattern: c.pattern || null, formality: c.formality || null, care: c.care || null,
          tags: c.tags ?? [], ai_description: c.aiDescription || null, back_path, back_original_path,
          ...(c.facing ? { facing: c.facing } : {}),
        });
      }
      const { error } = await db.from("items").insert(rows);
      if (error) throw error;
      router.push("/closet");
    } catch (e: any) {
      setError(`Couldn't save: ${e?.message ?? e}`);
      setPhase("review");
    }
  }

  function reset() {
    cands.forEach((c) => URL.revokeObjectURL(c.url));
    setCands([]); setFailed([]); setPhotos([]); setAiNote(""); setPhase("pick");
  }

  const onFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const all = Array.from(e.target.files ?? []);
    const files = all.filter((f) => (f.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp|gif|avif)$/i.test(f.name)));
    e.target.value = "";
    if (all.length && !files.length) { setError("Those aren't photos. Choose image files (JPG, PNG, HEIC…)."); return; }
    run(files);
  };

  const downloading = Object.values(download).some((p) => p < 100);
  const dlPct = Object.values(download).length
    ? Math.round(Object.values(download).reduce((a, b) => a + b, 0) / Object.values(download).length)
    : 0;

  const inputs = (
    <>
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFiles} />
      <input ref={filesRef} type="file" accept="image/*" multiple className="hidden" onChange={onFiles} />
      {/* no "accept": Android shows its full chooser (Files, gallery apps…) instead of the photo picker */}
      <input ref={browseRef} type="file" multiple className="hidden" onChange={onFiles} />
      <PhotoPicker open={gallery} multiple title="Add clothes" onClose={() => setGallery(false)} onOtherApps={() => browseRef.current?.click()}
        onPick={(files) => run(files)} />
      <input ref={labelRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onLabelPhoto} />
      <input ref={backRef} type="file" accept="image/*" className="hidden" onChange={onBackPhoto} />
    </>
  );

  if (phase === "pick") {
    return (
      <>
        <PageTitle>Add clothes</PageTitle>
        {inputs}
        <p className="-mt-2 mb-6 text-sm text-mute">Shopping? <Link href="/tryon" className="font-medium text-cobalt">Try it on before you buy</Link>. Have a fabric? <Link href="/fabric" className="font-medium text-cobalt">Design something with it</Link>.</p>
        <fieldset className="mb-6">
          <legend className="mb-2 font-medium">What's in the photo?</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {([
              ["laid", "Clothes laid out or hanging", "One piece or several on a bed, floor, rail or hanger. Each piece becomes its own item."],
              ["worn", "An outfit someone is wearing", "A mirror selfie or full-body photo. Top, bottoms, shoes, bag and accessories are split up."],
            ] as const).map(([id, title, body]) => (
              <label key={id} className={`cursor-pointer rounded-2xl border bg-paper p-4 ${mode === id ? "border-ink ring-1 ring-ink" : "border-line"}`}>
                <input type="radio" name="mode" value={id} checked={mode === id} onChange={() => setMode(id)} className="sr-only" />
                <span className="block font-semibold">{title}</span>
                <span className="mt-1 block text-sm text-mute">{body}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-3">
          <button className="btn btn-primary !px-6 !py-3" onClick={() => cameraRef.current?.click()}>Take a photo</button>
          <button className="btn btn-ghost !px-6 !py-3" onClick={choosePhotos}>Choose photos</button>
        </div>
        <button className="mt-3 text-sm font-medium text-cobalt" onClick={() => browseRef.current?.click()}>Browse files</button>
        {phase === "pick" && error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
        {!aiKnown && <div className="mt-8 h-24 max-w-xl rounded-2xl bg-paper/60" aria-hidden="true" />}
        {aiKnown && ai.enabled && (
          <div className="mt-8 max-w-xl rounded-2xl bg-paper p-4">
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-1" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} />
              <span>
                <span className="block font-medium">Studio photos with AI</span>
                <span className="text-sm text-mute">
                  Each piece is redrawn flat, straight and wrinkle-free on a clean background, keeping its exact colours and prints.
                  About 0.15 AED per piece, paid by the site owner.
                  {ai.limit !== undefined && ai.spent !== undefined && <> {aed(ai.limit - ai.spent)} AED left this month.</>}
                </span>
              </span>
            </label>
          </div>
        )}
        {aiKnown && mode === "laid" && !aiOn && (
          <fieldset className="mt-8 max-w-xl rounded-2xl bg-paper p-4">
            <legend className="sr-only">Item detection</legend>
            <p className="mb-2 font-medium">Finding separate pieces</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="chip" aria-pressed={pref === "full"} onClick={() => choosePref("full")}>Best (about 120 MB once)</button>
              <button type="button" className="chip" aria-pressed={pref === "light"} onClick={() => choosePref("light")}>Lighter (about 30 MB once)</button>
            </div>
            {active !== pref && (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-mute">
                <span>
                  {pref === "full" ? "Best" : "Lighter"} detection didn't work on this device, so Hangtag is{" "}
                  {active === "light" ? "using Lighter detection" : "splitting photos by separate shapes instead"}.
                </span>
                <button type="button" className="font-medium text-cobalt underline-offset-4 hover:underline" onClick={() => { resetDetector(); setActive(detectorMode()); }}>Try again</button>
              </div>
            )}
            <p className="mt-2 text-xs text-mute">Downloaded once over Wi-Fi, then saved on this device. Best is the most accurate.</p>
          </fieldset>
        )}
        <div className="mt-6 max-w-prose space-y-2 text-sm text-mute">
          <p><b className="text-ink">For best results:</b> use a plain surface with some contrast to the clothes, leave a little space between pieces, and shoot from straight above in good light.</p>
          <p>Everything runs on your device. Photos are only uploaded when you add them to your closet.</p>
        </div>
      </>
    );
  }

  if (phase === "working" || phase === "saving") {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <div className="mx-auto mb-6 h-12 w-12 animate-spin rounded-full border-4 border-line border-t-cobalt" />
        <h1 className="text-2xl font-bold">{phase === "saving" ? "Adding to your closet" : "Working on your photo"}</h1>
        <p className="mt-2 text-mute" aria-live="polite">{step || "Starting…"}</p>
        {phase === "working" && downloading && (
          <div className="mt-6">
            <div className="h-2 overflow-hidden rounded-full bg-line">
              <div className="h-full bg-cobalt transition-[width]" style={{ width: `${dlPct}%` }} />
            </div>
            <p className="mt-2 text-xs text-mute">Downloading AI models — {dlPct}% (first time only)</p>
          </div>
        )}
      </div>
    );
  }

  // review
  const count = cands.filter((c) => c.include).length;
  const waiting = cands.some((c) => c.include && c.pending);
  return (
    <>
      {inputs}
      <PageTitle action={<button className="btn btn-ghost" disabled={busy} onClick={() => (isNativeApp() ? setGallery(true) : filesRef.current?.click())}>+ More photos</button>}>
        {cands.length ? `Found ${cands.length} item${cands.length === 1 ? "" : "s"}` : "Nothing found yet"}
      </PageTitle>

      {failed.map((f) => (
        <div key={f.index} className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-paper p-4">
          <p className="text-sm"><b>{f.name}</b>: {f.error}</p>
          <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => addPlain(f)}>Add the photo as it is</button>
        </div>
      ))}

      {busy && (
        <div className="mb-4 flex items-center gap-3 rounded-xl bg-paper px-4 py-3 text-sm" aria-live="polite">
          <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-cobalt" />
          {step || "Working…"}
        </div>
      )}
      {aiNote && <p className="mb-4 rounded-xl bg-manila/60 px-4 py-3 text-sm">{aiNote}</p>}
      <p className="mb-5 text-mute">Check the names and categories. Untick anything that isn't right.</p>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {cands.map((c) => (
          <div key={c.key} className={`rounded-2xl bg-paper p-3 transition-opacity ${c.include ? "" : "opacity-45"}`}>
            <div className="stage relative aspect-square rounded-xl">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {c.url && (
                <img src={showBack[c.key] && c.back ? c.back.url : c.url} alt={c.name} className="garment h-full w-full object-contain p-3" />
              )}
              {c.back && (
                <div className="absolute bottom-2 left-2 flex gap-1 rounded-full bg-paper/90 p-1 shadow-sm">
                  <button type="button" className="chip !px-2.5 !py-0.5 text-xs" aria-pressed={!showBack[c.key]} onClick={() => setShowBack((s) => ({ ...s, [c.key]: false }))}>Front</button>
                  <button type="button" className="chip !px-2.5 !py-0.5 text-xs" aria-pressed={!!showBack[c.key]} onClick={() => setShowBack((s) => ({ ...s, [c.key]: true }))}>Back</button>
                </div>
              )}
              {backBusy === c.key && (
                <div className="absolute inset-0 grid place-items-center rounded-xl bg-paper/70">
                  <div className="flex flex-col items-center gap-3 text-sm text-mute">
                    <span className="h-8 w-8 animate-spin rounded-full border-4 border-line border-t-cobalt" />
                    Adding the back…
                  </div>
                </div>
              )}
              {c.pending && (
                <div className="absolute inset-0 grid place-items-center rounded-xl">
                  <div className="flex flex-col items-center gap-3 text-sm text-mute">
                    <span className="h-8 w-8 animate-spin rounded-full border-4 border-line border-t-cobalt" />
                    Making studio photo…
                  </div>
                </div>
              )}
              {redoing === c.key && (
                <div className="absolute inset-0 grid place-items-center rounded-xl bg-paper/70"><span className="h-8 w-8 animate-spin rounded-full border-4 border-line border-t-cobalt" /></div>
              )}
              <label className="absolute right-2 top-2 flex items-center gap-1.5 rounded-full bg-paper/90 px-2.5 py-1 text-sm shadow-sm">
                <input type="checkbox" checked={c.include} onChange={(e) => update(c.key, { include: e.target.checked })} />
                Add
              </label>
            </div>
            {!c.pending && (
              <div className="mt-2 flex items-start justify-between gap-3">
                <p className="min-w-0 flex-1 text-xs text-mute">{c.note}</p>
                <button type="button" className="shrink-0 text-sm font-medium text-cobalt hover:underline disabled:opacity-50" disabled={backBusy !== null}
                  onClick={() => { setBackFor(c.key); backRef.current?.click(); }}>
                  {c.back ? "Replace back" : "Add back"}
                </button>
                {c.redo && ai.enabled && (
                  <button type="button" className="shrink-0 text-sm font-medium text-cobalt hover:underline disabled:opacity-50" disabled={redoing !== null} onClick={() => redo(c)}>
                    Redraw
                  </button>
                )}
              </div>
            )}
            <div className="mt-3 space-y-2">
              <input className="field" value={c.name} onChange={(e) => update(c.key, { name: e.target.value })} aria-label="Name" />
              <div className="flex gap-2">
                <input className="field" placeholder="Brand (optional)" value={c.brand ?? ""} onChange={(e) => update(c.key, { brand: e.target.value, brandEvidence: undefined })} aria-label="Brand" />
                <input className="field w-24 shrink-0" placeholder="Size" value={c.size ?? ""} onChange={(e) => update(c.key, { size: e.target.value })} aria-label="Size" />
              </div>
              {(c.brandEvidence || ai.enabled) && (
                <div className="flex items-center justify-between gap-2 text-xs text-mute">
                  <span>{c.brandEvidence ? `Brand read from the ${c.brandEvidence}.` : c.material ?? ""}</span>
                  {ai.enabled && (
                    <button type="button" className="shrink-0 font-medium text-cobalt hover:underline disabled:opacity-50" disabled={labelBusy !== null}
                      onClick={() => { setLabelFor(c.key); labelRef.current?.click(); }}>
                      {labelBusy === c.key ? "Reading label…" : "Scan label"}
                    </button>
                  )}
                </div>
              )}
              <div className="flex gap-2">
                <select className="field" value={c.category} onChange={(e) => update(c.key, { category: e.target.value as Candidate["category"] })} aria-label="Category">
                  {CATEGORIES.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                </select>
                <span className="flex max-w-[45%] shrink-0 items-center gap-1.5 rounded-[10px] border border-line px-2.5 text-sm">
                  <span className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: c.colorHex }} />
                  <span className="truncate">{c.color}</span>
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SEASONS.map((s) => (
                  <button key={s} type="button" className="chip !px-2.5 !py-1 text-xs capitalize" aria-pressed={c.seasons.includes(s)}
                    onClick={() => update(c.key, { seasons: c.seasons.includes(s) ? c.seasons.filter((x) => x !== s) : [...c.seasons, s] })}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="sticky bottom-20 z-20 mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-ink p-3 pl-5 text-white md:bottom-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={keepOriginal} onChange={(e) => setKeepOriginal(e.target.checked)} />
          Keep the original photo too
        </label>
        <div className="flex gap-2">
          <button className="btn !text-white/80 hover:!text-white" onClick={reset}>Start over</button>
          <button className="btn bg-white text-ink hover:bg-manila" onClick={save} disabled={!count || waiting || busy}>
            Add {count} to closet
          </button>
        </div>
      </div>
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
    </>
  );
}
