"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ShareLookButton } from "@/components/ShareLookButton";
import { ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { AiError, aiStatus } from "@/lib/ai";
import { useAuth } from "@/lib/auth";
import { BUCKET, categoryLabel, type CategoryId } from "@/lib/constants";
import { supabase } from "@/lib/supabase";
import { displayPath, type Item } from "@/lib/types";
import { canPickNatively, pickNatively } from "@/lib/appVersion";
import { isNativeApp } from "@/lib/native";
import { PhotoPicker } from "@/components/PhotoPicker";
import { takeHandOff } from "@/lib/handoff";
import { useSignedUrls } from "@/lib/useSignedUrls";
import type { Candidate } from "@/lib/vision/process";
import { AVATAR_ENABLED, AvatarView } from "@/features/avatar"; // avatar add-on

// Pieces you'd normally wear one of at a time (jewellery and accessories can stack).
const ONE_OF = new Set(["top", "bottom", "dress", "outerwear", "shoes", "bag"]);
const SHELVES: CategoryId[] = ["top", "bottom", "dress", "outerwear", "shoes", "bag", "jewelry", "accessory"];

/** What to put with the new piece so it's seen in a whole outfit. */
function partnersFor(cats: Set<string>): string[] {
  const need: string[] = [];
  const hasBody = cats.has("dress") || (cats.has("top") && cats.has("bottom"));
  if (!hasBody) {
    if (cats.has("bottom")) need.push("top");
    else if (cats.has("top")) need.push("bottom");
    else need.push("top", "bottom");
  }
  if (!cats.has("shoes")) need.push("shoes");
  return need;
}

type TryPiece = Candidate & { tryId: string; on: boolean; saved?: string };

export default function TryOnPage() {
  const { session } = useAuth();
  const uid = session!.user.id;
  const [phase, setPhase] = useState<"pick" | "working" | "show">("pick");
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [aiOff, setAiOff] = useState(false);
  const [pieces, setPieces] = useState<TryPiece[]>([]);
  const [closet, setCloset] = useState<Item[]>([]);
  const [closetLoaded, setClosetLoaded] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [shelf, setShelf] = useState<CategoryId>("top");
  const [saving, setSaving] = useState(false);
  const camRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const browseRef = useRef<HTMLInputElement>(null);
  const [gallery, setGallery] = useState(false); // the app's own gallery (Android app)
  const look = useRef<HTMLDivElement>(null);

  useEffect(() => { aiStatus().then((s) => setAiOff(!s.enabled)); }, []);
  // a photo shared from another app (Share → HangTag → Try it on): start as soon as the closet is loaded
  const [shared, setShared] = useState<File | null>(null);
  useEffect(() => { const [f] = takeHandOff("/tryon"); if (f) setShared(f); }, []);
  useEffect(() => { if (shared && closetLoaded) { start(shared); setShared(null); } }, [shared, closetLoaded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    supabase().from("items").select("*").eq("owner_id", uid).order("wear_count", { ascending: false })
      .then(({ data }) => { setCloset((data ?? []) as Item[]); setClosetLoaded(true); });
  }, [uid]);
  // nothing is kept unless it's added to the closet: free the pictures when leaving
  const made = useRef<string[]>([]);
  useEffect(() => () => { made.current.forEach((u) => URL.revokeObjectURL(u)); }, []);

  async function start(file: File | undefined) {
    if (!file || !session) return;
    if (!(file.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp|gif|avif)$/i.test(file.name))) { setError("That isn't a photo. Choose an image (JPG, PNG, HEIC…)."); return; }
    setError(""); setPhase("working"); setStep("Opening photo…");
    try {
      const { processPhotoAI } = await import("@/lib/vision/process");
      const found = await processPhotoAI(file, "shop", 0, setStep, session.access_token);
      const list = found.map((c) => ({ ...c, tryId: `try-${c.key}`, on: c.include !== false }));
      if (!list.length) throw new Error("No clothes found in this photo. Try a closer photo of the piece.");
      made.current.push(...list.map((p) => p.url));
      setPieces(list);
      // dress it with your own most-worn pieces
      const cats = new Set(list.filter((p) => p.on).map((p) => p.category as string));
      const fill = partnersFor(cats).map((cat) => closet.find((i) => i.category === cat)).filter(Boolean) as Item[];
      setPicked(fill.map((i) => i.id));
      setShelf((partnersFor(cats)[0] as CategoryId) ?? "top");
      setPhase("show");
    } catch (e) {
      setError(e instanceof AiError && e.code === "budget" ? "This month's AI budget is used up, so try-ons are paused until next month." : (e as Error).message);
      setPhase("pick");
    } finally {
      if (camRef.current) camRef.current.value = "";
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const byId = useMemo(() => Object.fromEntries(closet.map((i) => [i.id, i])), [closet]);
  const tryItems: Item[] = pieces.filter((p) => p.on).map((p) => ({
    id: p.tryId, owner_id: uid, name: p.name, category: p.category, color: p.color, color_hex: p.colorHex ?? null,
    seasons: p.seasons, tags: p.tags ?? [], notes: "", image_path: `try:${p.key}`, original_path: null, studio_path: null, use_studio: false,
    is_private: false, favorite: false, wear_count: 0, last_worn: null, created_at: new Date().toISOString(),
    brand: p.brand ?? null, size: null, material: p.material ?? null, pattern: p.pattern ?? null, formality: p.formality ?? null,
    care: null, ai_description: p.aiDescription ?? null, back_path: null, back_original_path: null, facing: p.facing ?? null,
  }) as unknown as Item);
  const tryCats = new Set(tryItems.map((i) => i.category));
  const mine = picked.map((id) => byId[id]).filter(Boolean)
    // a piece you're trying on replaces your own piece of the same kind
    .filter((i) => !(ONE_OF.has(i.category) && tryCats.has(i.category)));
  const outfit = [...mine, ...tryItems];

  const signed = useSignedUrls([...mine.map(displayPath), ...closet.filter((i) => i.category === shelf).slice(0, 40).map(displayPath)]);
  const urls = { ...signed, ...Object.fromEntries(pieces.map((p) => [`try:${p.key}`, p.url])) };
  const pathOf = (i: Item) => (i.id.startsWith("try-") ? i.image_path : displayPath(i));

  function toggleMine(it: Item) {
    setPicked((cur) => {
      if (cur.includes(it.id)) return cur.filter((id) => id !== it.id);
      const rest = ONE_OF.has(it.category) ? cur.filter((id) => byId[id]?.category !== it.category) : cur;
      // a dress replaces a top and bottoms, and the other way round
      const clean = it.category === "dress" ? rest.filter((id) => !["top", "bottom"].includes(byId[id]?.category))
        : ["top", "bottom"].includes(it.category) ? rest.filter((id) => byId[id]?.category !== "dress") : rest;
      return [...clean, it.id];
    });
  }

  async function addToCloset(p: TryPiece) {
    setSaving(true); setError("");
    try {
      const db = supabase();
      const id = crypto.randomUUID();
      const ext = p.cutout.type === "image/webp" ? "webp" : "png";
      const path = `${uid}/items/${id}.${ext}`;
      const up = await db.storage.from(BUCKET).upload(path, p.cutout, { contentType: p.cutout.type });
      if (up.error) throw up.error;
      const { error } = await db.from("items").insert({
        id, owner_id: uid, name: p.name.trim() || "New piece", category: p.category, color: p.color, color_hex: p.colorHex,
        seasons: p.seasons, image_path: path, brand: p.brand?.trim() || null, material: p.material || null, pattern: p.pattern || null,
        formality: p.formality || null, tags: p.tags ?? [], ai_description: p.aiDescription || null, ...(p.facing ? { facing: p.facing } : {}),
      });
      if (error) throw error;
      setPieces((all) => all.map((x) => (x.key === p.key ? { ...x, saved: id } : x)));
    } catch (e) {
      setError(`Couldn't add it: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  function reset() { made.current.forEach((u) => URL.revokeObjectURL(u)); made.current = []; setPieces([]); setPicked([]); setError(""); setPhase("pick"); }

  const inputs = (
    <>
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => start(e.target.files?.[0])} />
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => start(e.target.files?.[0])} />
      <input ref={browseRef} type="file" className="hidden" onChange={(e) => { start(e.target.files?.[0]); e.target.value = ""; }} />
      <PhotoPicker open={gallery} title="Choose the photo or screenshot" onClose={() => setGallery(false)} onOtherApps={() => browseRef.current?.click()}
        onPick={(files) => start(files[0])} />
    </>
  );

  if (phase === "pick") {
    return (
      <div className="max-w-xl">
        <PageTitle>Try it on before you buy</PageTitle>
        {inputs}
        <p className="-mt-2 text-mute">See something in a shop on you, with clothes you already own.</p>
        {aiOff ? (
          <p className="mt-6 rounded-2xl bg-paper p-4 text-sm">Try-on needs the AI studio photos, which aren&apos;t turned on for this site.</p>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button className="flex flex-col items-center gap-2 rounded-2xl bg-ink px-4 py-6 text-white hover:bg-cobalt" onClick={() => camRef.current?.click()}>
                <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" />
                </svg>
                <span className="font-display text-lg font-bold">Take a photo</span>
              </button>
              <button className="flex flex-col items-center gap-2 rounded-2xl bg-paper px-4 py-6 shadow-[inset_0_0_0_1px_var(--color-line)] hover:shadow-[inset_0_0_0_1px_var(--color-ink)]"
                onClick={() => (isNativeApp() ? setGallery(true) : canPickNatively() ? pickNatively("/tryon") : fileRef.current?.click())}>
                <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                  <rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M10 18.5h4" />
                </svg>
                <span className="font-display text-lg font-bold">Use a screenshot</span>
              </button>
            </div>
            <div className="mt-2 text-center">
              <button className="text-sm font-medium text-cobalt" onClick={() => browseRef.current?.click()}>Browse files instead</button>
            </div>
          </>
        )}
        <ErrorNote>{error}</ErrorNote>
        <details className="group mt-6 rounded-2xl bg-paper px-4 py-3.5 text-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between font-semibold [&::-webkit-details-marker]:hidden">
            How it works
            <span className="text-mute transition-transform group-open:rotate-90" aria-hidden="true">›</span>
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-mute">
            <li>Photograph the piece on its hanger or a mannequin, or use a screenshot from a shop.</li>
            <li>You see it on your mannequin with your own clothes (<Link href="/settings" className="text-cobalt">your measurements</Link> make it your shape). Size is still up to the fitting room.</li>
            <li>About 0.15 AED per piece. Nothing is saved unless you tap “I bought it”.</li>
          </ul>
        </details>
      </div>
    );
  }

  if (phase === "working") {
    return (
      <div className="max-w-2xl">
        <PageTitle>Trying it on</PageTitle>
        <Spinner label={step || "Working on it…"} />
        <p className="mt-3 text-sm text-mute">This takes about half a minute.</p>
      </div>
    );
  }

  const shelfItems = closet.filter((i) => i.category === shelf);
  return (
    <div className="max-w-4xl">
      <PageTitle action={<button className="btn btn-ghost" onClick={reset}>Try something else</button>}>Try it on</PageTitle>
      {inputs}
      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <div ref={look} className="stage grid aspect-[3/4] place-items-center rounded-2xl p-3">
            {AVATAR_ENABLED
              ? <AvatarView className="max-h-full w-full" compact items={outfit} urls={urls} pathOf={pathOf} options={{}} wearer={uid} />
              : <div className="flex flex-wrap justify-center gap-3">{tryItems.map((i) => <img key={i.id} src={urls[i.image_path]} alt={i.name} className="garment max-h-64" />)}</div>}
          </div>
          {AVATAR_ENABLED && <div className="mt-3"><ShareLookButton target={look} title="Should I get this?" subtitle={tryItems.map((i) => i.name).join(", ")} /></div>}
        </div>

        <div className="min-w-0">
          <h2 className="text-lg font-bold">Trying on</h2>
          <ul className="mt-2 space-y-2">
            {pieces.map((p) => (
              <li key={p.key} className="flex items-center gap-3 rounded-2xl bg-paper p-2.5">
                <img src={p.url} alt="" className="garment h-14 w-14 shrink-0 object-contain" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.name}</span>
                  <span className="block text-xs text-mute">{categoryLabel(p.category)}{p.note ? ` · ${p.note}` : ""}</span>
                </span>
                {pieces.length > 1 && (
                  <button className="chip" aria-pressed={p.on} onClick={() => setPieces((all) => all.map((x) => (x.key === p.key ? { ...x, on: !x.on } : x)))}>{p.on ? "On" : "Off"}</button>
                )}
                {p.saved
                  ? <Link href={`/item/${p.saved}`} className="chip">In your closet</Link>
                  : <button className="btn btn-primary !py-1.5 text-sm" disabled={saving} onClick={() => addToCloset(p)}>I bought it</button>}
              </li>
            ))}
          </ul>
          <ErrorNote>{error}</ErrorNote>

          <h2 className="mt-6 text-lg font-bold">Wear it with</h2>
          <p className="text-sm text-mute">Tap your own clothes to try them with it.</p>
          <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
            {SHELVES.filter((c) => c === shelf || closet.some((i) => i.category === c)).map((c) => (
              <button key={c} className="chip" aria-pressed={shelf === c} onClick={() => setShelf(c)}>{categoryLabel(c)}</button>
            ))}
          </div>
          {shelfItems.length ? (
            <ul className="mt-3 grid grid-cols-4 gap-2">
              {shelfItems.slice(0, 40).map((i) => {
                const on = mine.some((m) => m.id === i.id);
                return (
                  <li key={i.id}>
                    <button onClick={() => toggleMine(i)} aria-pressed={on} title={i.name}
                      className={`stage block aspect-square w-full overflow-hidden rounded-xl ${on ? "ring-2 ring-cobalt" : ""}`}>
                      {signed[displayPath(i)] && <img src={signed[displayPath(i)]} alt={i.name} className="garment h-full w-full object-contain p-1.5" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-mute">No {categoryLabel(shelf).toLowerCase()} in your closet yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}
