"use client";

import { uploadPhoto } from "@/lib/photos";
import { Picker } from "@/components/Picker";
import { takeHandOffWith } from "@/lib/handoff";
import { canPickNatively, pickNatively } from "@/lib/appVersion";
import { isNativeApp } from "@/lib/native";
import { PhotoPicker } from "@/components/PhotoPicker";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ErrorNote, PageTitle } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { CATEGORIES, SEASONS } from "@/lib/constants";
import { drapeKind, withDrapeKind, type DrapeKind } from "@/lib/drape";
import { supabase } from "@/lib/supabase";
import { fromTemplate } from "@/lib/anotherColour";
import { swatch } from "@/lib/colourNames";
import type { Item } from "@/lib/types";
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

  // "Another colour" (item page → /add?like=<id>): the found pieces copy that piece's details
  const [like, setLike] = useState<Item | null>(null);
  const likeRef = useRef<Item | null>(null);
  useEffect(() => { likeRef.current = like; }, [like]);
  useEffect(() => {
    if (!session) return;
    const id = new URLSearchParams(location.search).get("like");
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    supabase().from("items").select("*").eq("id", id).eq("owner_id", session.user.id).maybeSingle()
      .then(({ data }) => { if (data) setLike(data as Item); });
  }, [session]);
  const liked = (found: Candidate[]) => (likeRef.current ? found.map((c) => fromTemplate(c, likeRef.current!)) : found);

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
            // Only find the pieces (one AI call per photo). Their studio photos are made after the
            // person has checked them: repeats and unwanted pieces never cost a redraw.
            found = await processPhotoAI(files[i], mode, index, (s) => setStep(prefix + s), session.access_token, { drafts: true });
            found = liked(found);
            if (found.length) { setCands((cs) => [...cs, ...found]); setPhase("review"); }
          } catch (e) {
            const msg = e instanceof AiError ? e.message : "The AI couldn't read this photo.";
            setAiNote(`${msg} Used the free on-device method instead.`);
            if (e instanceof AiError && e.code === "budget") setAi((a) => ({ ...a, enabled: false }));
          }
        }
        if (!found.length) {
          found = await processPhoto(files[i], mode, index, (s) => setStep(prefix + s));
          if (!found.length) throw new Error("No clothes found in this photo.");
          found = liked(found);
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

  // ── studio photos for the checked pieces ──
  const [making, setMaking] = useState(false);
  const candsRef = useRef(cands); // the cards as they are now (edits made while others are being drawn)
  useEffect(() => { candsRef.current = cands; }, [cands]);
  async function makeStudio() {
    const todo = cands.filter((c) => c.include && c.draft && c.make);
    if (!todo.length) return;
    setMaking(true); setError("");
    setCands((cs) => cs.map((c) => (todo.some((t) => t.key === c.key) ? { ...c, pending: true } : c)));
    let next = 0;
    // up to 6 at a time (they run on Google's servers)
    await Promise.all(Array.from({ length: Math.min(6, todo.length) }, async () => {
      while (next < todo.length) {
        const t = todo[next++];
        // made as the card says now (name, category, hijab / dupatta / scarf)
        const now = candsRef.current.find((c) => c.key === t.key) ?? t;
        try {
          const made = await t.make!({ name: now.name, category: now.category });
          URL.revokeObjectURL(t.url);
          setCands((cs) => cs.map((c) => (c.key !== made.key ? c : {
            // keep anything the person edited on the card
            ...made, name: c.name, category: c.category, brand: c.brand, size: c.size, seasons: c.seasons,
            include: c.include, brandEvidence: c.brandEvidence, material: c.material, care: c.care, pending: false, draft: false,
          })));
        } catch (e) {
          update(t.key, { pending: false, note: `Studio photo not made: ${(e as Error).message}` });
        }
      }
    }));
    setMaking(false);
    aiStatus().then(setAi);
  }

  function setKind(c: Candidate, kind: DrapeKind) {
    update(c.key, {
      name: withDrapeKind(c.name, kind), category: "accessory",
      // already drawn: it may be drawn as something else, so offer a redraw
      note: c.draft || drapeKind(c.name) === kind ? c.note : `Tap Redraw to draw it as a ${kind}.`,
    });
  }

  async function redo(c: Candidate) {
    if (!c.redo) return;
    setRedoing(c.key);
    try {
      const { cutout, url } = await c.redo({ name: c.name, category: c.category });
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
    setCands((cs) => [...cs, ...liked([c])]);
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
          const { error } = await uploadPhoto(path, blob);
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
        const { error } = await uploadPhoto(path, c.cutout);
        if (error) throw error;
        let back_path: string | null = null, back_original_path: string | null = null;
        if (c.back) {
          const bext = c.back.cutout.type === "image/webp" ? "webp" : "png";
          back_path = `${uid}/items/${id}-back.${bext}`;
          const r1 = await uploadPhoto(back_path, c.back.cutout);
          if (r1.error) throw r1.error;
          if (keepOriginal) {
            back_original_path = `${uid}/originals/${id}-back.jpg`;
            const r2 = await uploadPhoto(back_original_path, c.back.original);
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
          // another colour: what the photo can't tell, copied from the first one
          ...(like ? { notes: like.notes ?? "", is_private: like.is_private, wash_after: like.wash_after ?? null, pattern: like.pattern ?? c.pattern ?? null, formality: like.formality ?? c.formality ?? null } : {}),
        });
      }
      const { error } = await db.from("items").insert(rows);
      if (error) throw error;
      router.push(like && rows.length === 1 ? `/item/${rows[0].id}` : "/closet");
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
    const left = ai.limit !== undefined && ai.spent !== undefined ? aed(ai.limit - ai.spent) : null;
    return (
      <div className="max-w-xl">
        <PageTitle>{like ? "Add another colour" : "Add clothes"}</PageTitle>
        {inputs}
        {like && (
          <div className="mb-5 flex items-start gap-3 rounded-2xl bg-manila p-4 text-on-manila">
            <span className="mt-0.5 h-5 w-5 shrink-0 rounded-full ring-1 ring-black/15" style={{ background: swatch(like) ?? "#ccc" }} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold [overflow-wrap:anywhere]">Another colour of {like.name}</p>
              <p className="text-sm">Take a photo of the new one. Its colour and picture are new; the name, size, brand and other details are copied.</p>
              <button type="button" className="btn btn-sm mt-3 bg-white/60 text-on-manila hover:bg-white" onClick={() => { setLike(null); history.replaceState(null, "", "/add"); }}>Add something else instead</button>
            </div>
          </div>
        )}

        {/* what's in the photo: a two-way switch with a one-line hint */}
        <div role="radiogroup" aria-label="What's in the photo?" className="grid grid-cols-2 rounded-full bg-paper p-1 shadow-[inset_0_0_0_1px_var(--color-line)]">
          {([["laid", "Laid out or hanging"], ["worn", "Being worn"]] as const).map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(id)}
              className={`rounded-full px-3 py-2.5 text-sm font-semibold transition-colors ${mode === id ? "bg-ink text-on-ink" : "text-mute hover:text-ink"}`}>
              {label}
            </button>
          ))}
        </div>
        <p className="mt-2 px-1 text-sm text-mute">
          {mode === "laid"
            ? "One piece or a whole bed full. Each piece becomes its own item."
            : "A mirror selfie or full-body photo. Every piece they're wearing is split up."}
        </p>

        {/* the two ways in */}
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button className="flex flex-col items-center gap-2 rounded-2xl bg-ink px-4 py-6 text-on-ink hover:bg-cobalt" onClick={() => cameraRef.current?.click()}>
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" />
            </svg>
            <span className="font-display text-lg font-bold">Take a photo</span>
          </button>
          <button className="flex flex-col items-center gap-2 rounded-2xl bg-paper px-4 py-6 shadow-[inset_0_0_0_1px_var(--color-line)] hover:shadow-[inset_0_0_0_1px_var(--color-ink)]" onClick={choosePhotos}>
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 16l5-5 4 4 3-3 6 6" /><circle cx="16" cy="9" r="1.5" />
            </svg>
            <span className="font-display text-lg font-bold">Choose photos</span>
          </button>
        </div>
        <div className="mt-2 text-center">
          <button className="btn btn-ghost btn-sm" onClick={() => browseRef.current?.click()}>Browse files instead</button>
        </div>
        {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}

        {/* settings, kept to one line each */}
        {!aiKnown && <div className="mt-6 h-[4.25rem] rounded-2xl bg-paper/60" aria-hidden="true" />}
        {aiKnown && ai.enabled && (
          <label className="mt-6 flex cursor-pointer items-center gap-4 rounded-2xl bg-paper px-4 py-3.5">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Studio photos</span>
              <span className="block text-sm text-mute">Clean, wrinkle-free photos made by AI{left !== null ? `. ${left} AED ${ai.personal ? "of your allowance " : ""}left this month` : ""}</span>
            </span>
            <input type="checkbox" role="switch" className="peer sr-only" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} />
            <span aria-hidden="true" className="relative h-7 w-12 shrink-0 rounded-full bg-line transition-colors peer-checked:bg-ink peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-cobalt after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow dark:peer-checked:after:bg-chalk after:transition-transform peer-checked:after:translate-x-5" />
          </label>
        )}
        {aiKnown && mode === "laid" && !aiOn && (
          <fieldset className="mt-3 rounded-2xl bg-paper px-4 py-3.5">
            <legend className="sr-only">Item detection</legend>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">Finding pieces</span>
              <span className="flex gap-2">
                <button type="button" className="chip" aria-pressed={pref === "full"} onClick={() => choosePref("full")}>Best</button>
                <button type="button" className="chip" aria-pressed={pref === "light"} onClick={() => choosePref("light")}>Lighter</button>
              </span>
            </div>
            <p className="mt-1 text-xs text-mute">A one-time download over Wi-Fi ({pref === "full" ? "about 120 MB, most accurate" : "about 30 MB"}), then saved on this device.</p>
            {active !== pref && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-mute">
                <p className="min-w-0 flex-1">{pref === "full" ? "Best" : "Lighter"} detection didn't work on this device, so HangTag is{" "}
                {active === "light" ? "using Lighter detection" : "splitting photos by separate shapes instead"}.</p>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { resetDetector(); setActive(detectorMode()); }}>Try again</button>
              </div>
            )}
          </fieldset>
        )}

        <details className="group mt-3 rounded-2xl bg-paper px-4 py-3.5 text-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between font-semibold">
            Tips for good photos
            <span className="text-mute transition-transform group-open:rotate-90" aria-hidden="true">›</span>
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-mute">
            <li>Use a plain surface that contrasts with the clothes.</li>
            <li>Leave a little space between pieces.</li>
            <li>Shoot from straight above, in good light.</li>
            <li>{aiOn ? "With studio photos on, your photo is sent to AI to make them. " : "Everything runs on your phone. "}Nothing is saved until you add it to your closet.</li>
          </ul>
        </details>

        {/* other ways to add */}
        <div className="mt-8 grid grid-cols-2 gap-3 text-sm">
          <Link href="/tryon" className="rounded-2xl px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-line)] hover:shadow-[inset_0_0_0_1px_var(--color-ink)]">
            <span className="block font-semibold">Shopping?</span><span className="text-mute">Try it on first ›</span>
          </Link>
          <Link href="/fabric" className="rounded-2xl px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-line)] hover:shadow-[inset_0_0_0_1px_var(--color-ink)]">
            <span className="block font-semibold">Have a fabric?</span><span className="text-mute">Design with it ›</span>
          </Link>
        </div>
      </div>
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
            <p className="mt-2 text-xs text-mute">Downloading AI models: {dlPct}% (first time only)</p>
          </div>
        )}
      </div>
    );
  }

  // review
  const count = cands.filter((c) => c.include).length;
  const waiting = cands.some((c) => c.include && c.pending);
  const drafts = cands.filter((c) => c.include && c.draft).length;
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
      {aiNote && <p className="mb-4 rounded-xl bg-manila/60 px-4 dark:bg-warn-soft py-3 text-sm">{aiNote}</p>}
      <p className="mb-5 text-mute">{cands.some((c) => c.draft)
        ? "Check each piece: fix names, set hijab, dupatta or scarf, and untick repeats or anything you don't want. Studio photos are made only for the ticked pieces."
        : "Check the names and categories. Untick anything that isn't right."}</p>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {cands.map((c) => (
          <div key={c.key} className={`rounded-2xl bg-paper p-3 transition-opacity ${c.include ? "" : "opacity-45"}`}>
            <div className="stage relative aspect-square rounded-xl">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {c.url && (
                <img src={showBack[c.key] && c.back ? c.back.url : c.url} alt={c.name} className={`h-full w-full object-contain ${c.draft ? "rounded-xl p-1" : "garment p-3"}`} />
              )}
              {c.draft && !c.pending && (
                <span className="absolute bottom-2 left-2 rounded-full bg-paper/90 px-2.5 py-0.5 text-xs text-mute shadow-sm">Photo crop</span>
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
            {!c.pending && !c.draft && (
              <div className="mt-2 flex items-start justify-between gap-3">
                <p className="min-w-0 flex-1 text-xs text-mute">{c.note}</p>
                <button type="button" className="btn btn-ghost btn-sm" disabled={backBusy !== null}
                  onClick={() => { setBackFor(c.key); backRef.current?.click(); }}>
                  {c.back ? "Replace back" : "Add back"}
                </button>
                {c.redo && ai.enabled && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={redoing !== null} onClick={() => redo(c)}>
                    Redraw
                  </button>
                )}
              </div>
            )}
            <div className="mt-3 space-y-2">
              <input className="field" value={c.name} onChange={(e) => update(c.key, { name: e.target.value })} aria-label="Name" />
              {(drapeKind(c.name) || (c.category === "accessory" && /\b(scarf|shawl|stole|wrap|hijab|dupatta|pashmina)\b/i.test(c.aiDescription ?? ""))) && (
                <div role="radiogroup" aria-label="What is it?" className="grid grid-cols-3 gap-1.5">
                  {(["hijab", "dupatta", "scarf"] as const).map((k) => (
                    <button key={k} type="button" role="radio" aria-checked={drapeKind(c.name) === k} className="chip !py-1 text-sm capitalize"
                      aria-pressed={drapeKind(c.name) === k} onClick={() => setKind(c, k)}>{k}</button>
                  ))}
                </div>
              )}
              {c.draft && c.note && <p className="text-xs text-mute">{c.note}</p>}
              <div className="flex gap-2">
                <input className="field" placeholder="Brand (optional)…" value={c.brand ?? ""} onChange={(e) => update(c.key, { brand: e.target.value, brandEvidence: undefined })} aria-label="Brand" />
                <input className="field w-24 shrink-0" placeholder="Size…" value={c.size ?? ""} onChange={(e) => update(c.key, { size: e.target.value })} aria-label="Size" />
              </div>
              {(c.brandEvidence || ai.enabled) && (
                <div className="flex items-center justify-between gap-2 text-xs text-mute">
                  <span className="min-w-0">{c.brandEvidence ? `Brand read from the ${c.brandEvidence}.` : c.material ?? ""}</span>
                  {ai.enabled && (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={labelBusy !== null}
                      onClick={() => { setLabelFor(c.key); labelRef.current?.click(); }}>
                      {labelBusy === c.key ? "Reading label…" : "Scan label"}
                    </button>
                  )}
                </div>
              )}
              <div className="flex gap-2">
                <Picker label="Category" value={c.category} onChange={(v) => update(c.key, { category: v as Candidate["category"] })}
                  options={CATEGORIES.map((k) => ({ value: k.id, label: k.label }))} />
                <span className="flex max-w-[45%] shrink-0 items-center gap-1.5 rounded-[10px] border border-line px-2.5 text-sm">
                  <span className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/25" style={{ background: c.colorHex }} />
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

      <div className="sticky bottom-20 z-20 mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-ink p-3 pl-5 text-on-ink md:bottom-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={keepOriginal} onChange={(e) => setKeepOriginal(e.target.checked)} />
          Keep the original photo too
        </label>
        <div className="flex gap-2">
          <button className="btn !text-on-ink/80 hover:!text-on-ink" onClick={reset}>Start over</button>
          {drafts > 0 ? (
            <button className="btn bg-paper text-ink hover:bg-manila hover:text-on-manila" onClick={makeStudio} disabled={making || busy}>
              {making ? "Making studio photos…" : `Make ${drafts} studio photo${drafts === 1 ? "" : "s"}`}
            </button>
          ) : (
            <button className="btn bg-paper text-ink hover:bg-manila hover:text-on-manila" onClick={save} disabled={!count || waiting || busy || making}>
              Add {count} to closet
            </button>
          )}
        </div>
      </div>
      <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
    </>
  );
}
