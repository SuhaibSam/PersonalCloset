"use client";

import { uploadPhoto } from "@/lib/photos";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ErrorNote, PageTitle, Panel, Spinner } from "@/components/ui";
import { Picker } from "@/components/Picker";
import { aiDesign, aiFabric, AiError, aiStatus, type FabricInfo } from "@/lib/ai";
import { useAuth } from "@/lib/auth";

import { categoryFor, GARMENTS, MATERIALS } from "@/lib/designs";
import { canPickNatively, pickNatively } from "@/lib/appVersion";
import { isNativeApp } from "@/lib/native";
import { PhotoPicker } from "@/components/PhotoPicker";
import { takeHandOff } from "@/lib/handoff";
import { supabase } from "@/lib/supabase";
import { bodyOf } from "@/lib/types";

type Version = { key: string; garment: string; notes: string; cutout: Blob; url: string; saved?: boolean; shaped?: boolean };

const matchMaterial = (guess: string) => MATERIALS.find((m) => guess.toLowerCase().includes(m.toLowerCase().split(" ")[0])) ?? "Other";

/** Fabric studio: photograph a fabric, see it made into any piece, save the design for your tailor. */
export default function FabricPage() {
  const { session, profile } = useAuth();
  const kind = bodyOf(profile?.avatar);
  const [aiOff, setAiOff] = useState(false);
  const [fabricPhoto, setFabricPhoto] = useState<Blob | null>(null);
  const [detailPhoto, setDetailPhoto] = useState<Blob | null>(null);
  const [fabricUrl, setFabricUrl] = useState("");
  const [detailUrl, setDetailUrl] = useState("");
  const [shapePhoto, setShapePhoto] = useState<Blob | null>(null); // optional: a picture of the cut they want
  const [shapeUrl, setShapeUrl] = useState("");
  const [info, setInfo] = useState<FabricInfo | null>(null);
  const [material, setMaterial] = useState("");
  const [garment, setGarment] = useState("");
  const [custom, setCustom] = useState("");
  const [notes, setNotes] = useState("");
  const [versions, setVersions] = useState<Version[]>([]);
  const [shown, setShown] = useState(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [savedDesigns, setSavedDesigns] = useState(0);
  const fabricRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLInputElement>(null);
  const shapeRef = useRef<HTMLInputElement>(null);
  const browseRef = useRef<HTMLInputElement>(null);
  const [gallery, setGallery] = useState<"fabric" | "detail" | "shape" | null>(null); // the app's own gallery (Android app)
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => { aiStatus().then((s) => setAiOff(!s.enabled)); }, []);
  useEffect(() => { const [f] = takeHandOff("/fabric"); if (f) pick(f, "fabric"); }, []); // a fabric photo shared from another app

  async function pick(file: File | undefined, which: "fabric" | "detail" | "shape") {
    if (!file) return;
    if (!(file.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp|gif|avif)$/i.test(file.name))) { setError("That isn't a photo. Choose an image (JPG, PNG, HEIC…)."); return; }
    const { loadPhoto, toBlob } = await import("@/lib/vision/process");
    const blob = await toBlob(await loadPhoto(file, 1600), "image/jpeg", 0.9);
    const url = URL.createObjectURL(blob);
    if (which === "fabric") { setFabricPhoto(blob); setFabricUrl(url); setInfo(null); setVersions([]); }
    else if (which === "detail") { setDetailPhoto(blob); setDetailUrl(url); }
    else { setShapePhoto(blob); setShapeUrl(url); }
  }

  const fail = (e: unknown) => setError(e instanceof AiError && e.code === "budget"
    ? "This month's AI budget is used up, so the fabric studio is paused until next month." : (e as Error).message);

  async function read() {
    if (!fabricPhoto || !session) return;
    setBusy("Reading the fabric…"); setError("");
    try {
      const f = await aiFabric(fabricPhoto, detailPhoto, session.access_token);
      setInfo(f);
      setMaterial(matchMaterial(f.material ?? ""));
    } catch (e) { fail(e); } finally { setBusy(""); }
  }

  const piece = (garment === "custom" ? custom.trim() : garment) || "";

  async function design() {
    if (!fabricPhoto || !info || !piece || !session) return;
    setBusy(`Making your ${piece.toLowerCase()}…`); setError("");
    try {
      const img = await aiDesign(fabricPhoto, detailPhoto, { garment: piece, notes: notes.trim(), fabric: info, material, shape: shapePhoto }, session.access_token);
      const { cutoutFromStudio } = await import("@/lib/vision/process");
      const cutout = await cutoutFromStudio(img);
      const v = { key: crypto.randomUUID(), garment: piece, notes: notes.trim(), cutout, url: URL.createObjectURL(cutout), shaped: !!shapePhoto };
      setVersions((all) => [v, ...all]);
      setShown(0);
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (e) { fail(e); } finally { setBusy(""); }
  }

  async function save(v: Version) {
    if (!session || !info || !fabricPhoto) return;
    setBusy("Saving your design…"); setError("");
    try {
      const db = supabase(), uid = session.user.id, id = crypto.randomUUID();
      const up = async (path: string, blob: Blob) => { const r = await uploadPhoto(path, blob); if (r.error) throw r.error; return path; };
      const ext = v.cutout.type === "image/webp" ? "webp" : "png";
      const image_path = await up(`${uid}/designs/${id}.${ext}`, v.cutout);
      const fabric_path = await up(`${uid}/designs/${id}-fabric.jpg`, fabricPhoto);
      const detail_path = detailPhoto ? await up(`${uid}/designs/${id}-detail.jpg`, detailPhoto) : null;
      const title = `${info.name.replace(/\.$/, "")} ${v.garment.toLowerCase()}`.slice(0, 80);
      const { error } = await db.from("designs").insert({
        id, owner_id: uid, title, garment: v.garment, category: categoryFor(v.garment), notes: v.notes, material,
        fabric: info, fabric_path, detail_path, image_path,
      });
      if (error) throw error;
      setVersions((all) => all.map((x) => (x.key === v.key ? { ...x, saved: true } : x)));
      setSavedDesigns((n) => n + 1);
    } catch (e) {
      setError(/designs/.test((e as Error).message) ? "Run the latest supabase/schema.sql to turn on designs." : `Couldn't save: ${(e as Error).message}`);
    } finally { setBusy(""); }
  }

  const inputs = (
    <>
      <input ref={fabricRef} type="file" accept="image/*" className="hidden" onChange={(e) => { pick(e.target.files?.[0], "fabric"); e.target.value = ""; }} />
      <input ref={detailRef} type="file" accept="image/*" className="hidden" onChange={(e) => { pick(e.target.files?.[0], "detail"); e.target.value = ""; }} />
      <input ref={shapeRef} type="file" accept="image/*" className="hidden" onChange={(e) => { pick(e.target.files?.[0], "shape"); e.target.value = ""; }} />
      <input ref={browseRef} type="file" className="hidden" onChange={(e) => { pick(e.target.files?.[0], fabricPhoto ? "detail" : "fabric"); e.target.value = ""; }} />
      <PhotoPicker open={gallery !== null} title={gallery === "detail" ? "Choose the close-up" : gallery === "shape" ? "Choose the shape you love" : "Choose the fabric photo"} onClose={() => setGallery(null)}
        onOtherApps={() => (gallery === "detail" ? detailRef : gallery === "shape" ? shapeRef : fabricRef).current?.click()} onPick={(files) => pick(files[0], gallery ?? "fabric")} />
    </>
  );

  const groups = [...GARMENTS].sort((a, b) => (a.for === kind ? -1 : b.for === kind ? 1 : 0));
  const hint = GARMENTS.flatMap((g) => g.items).find((i) => i.name === garment)?.hint ?? "e.g. long sleeves, mandarin collar, relaxed fit";
  const v = versions[shown];

  return (
    <div className="max-w-4xl">
      <PageTitle action={<Link href="/designs" className="btn btn-ghost">My designs{savedDesigns ? ` (+${savedDesigns})` : ""}</Link>}>Fabric studio</PageTitle>
      {inputs}
      <p className="-mt-2 mb-6 text-mute">Photograph a fabric and see it made into anything, on your body shape. Save the ones you love and send them to your tailor.</p>
      {aiOff && <p className="mb-6 rounded-2xl bg-paper p-4 text-sm">The fabric studio needs AI, which isn&apos;t turned on for this site.</p>}

      {/* 1. the fabric */}
      <section className="rounded-2xl bg-paper p-5">
        <h2 className="text-lg font-bold">1. Your fabric</h2>
        <div className="mt-3 grid max-w-sm grid-cols-2 gap-3">
          <button className="stage grid aspect-square w-full place-items-center overflow-hidden rounded-2xl text-sm text-mute shadow-[inset_0_0_0_1px_var(--color-line)]" onClick={() => (isNativeApp() ? setGallery("fabric") : !fabricPhoto && canPickNatively() ? pickNatively("/fabric") : fabricRef.current?.click())}>
            {fabricUrl ? <img src={fabricUrl} alt="Fabric" className="h-full w-full object-cover" /> : <span className="px-3 text-center"><b className="block text-ink">Add fabric photo</b>Flat, in daylight, filling the frame</span>}
          </button>
          <button className="stage grid aspect-square w-full place-items-center overflow-hidden rounded-2xl text-sm text-mute shadow-[inset_0_0_0_1px_var(--color-line)]" onClick={() => (isNativeApp() ? setGallery("detail") : detailRef.current?.click())}>
            {detailUrl ? <img src={detailUrl} alt="Detail" className="h-full w-full object-cover" /> : <span className="px-3 text-center"><b className="block text-ink">Close-up (optional)</b>Embroidery, border or pallu</span>}
          </button>
        </div>
        {!info && <button className="mt-3 block text-sm font-medium text-cobalt" onClick={() => browseRef.current?.click()}>
          {fabricPhoto ? "Add the close-up from Files" : "Browse files"}</button>}
        {fabricPhoto && !info && (
          <button className="btn btn-primary mt-4" onClick={read} disabled={!!busy || aiOff}>{busy || "Read the fabric"}</button>
        )}
        {busy && !info && <div className="mt-3"><Spinner label={busy} /></div>}

        {info && (
          <div className="mt-5">
            <p className="font-display text-xl font-bold leading-tight">{info.name}</p>
            <p className="mt-2 flex items-center gap-2 text-sm text-mute">
              <span className="flex shrink-0 -space-x-1">
                {info.colors.map((c) => (
                  <span key={c.name + c.hex} className="h-4 w-4 rounded-full ring-2 ring-paper" style={{ background: c.hex }} title={c.name} />
                ))}
              </span>
              <span className="min-w-0">{info.colors.map((c) => c.name.toLowerCase()).join(", ").replace(/^./, (x) => x.toUpperCase())}</span>
            </p>
            <div className="mt-4 flex items-center gap-3">
              <span className="shrink-0 text-sm font-medium">Material</span>
              <Picker label="Material" value={material} onChange={setMaterial} className="min-w-0 flex-1"
                options={MATERIALS.map((m) => ({ value: m, label: m, hint: m === matchMaterial(info.material ?? "") ? "Our guess" : undefined }))} />
            </div>
            <div className="mt-3">
              <Panel title="Fabric details" hint="Pattern, border, feel and why we guessed the material">
                <dl className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1.5 text-sm">
                  <Row k="Pattern" v={info.pattern} />
                  {!/^none$/i.test(info.embellishment) && <Row k="Embellishment" v={info.embellishment} />}
                  {info.border && !/^none$/i.test(info.border) && <Row k="Border" v={info.border} />}
                  <Row k="Feel" v={`${info.texture}, ${info.sheen}, ${info.weight} weight, ${info.drape} drape`} />
                  <Row k="Material" v={`${info.material}${info.material_confidence ? ` (${info.material_confidence} confidence)` : ""}${info.material_reason ? `. ${info.material_reason.replace(/\.+$/, "")}.` : ""}`} />
                </dl>
              </Panel>
            </div>
          </div>
        )}
      </section>

      {/* 2. what to make */}
      {info && (
        <section className="mt-5 rounded-2xl bg-paper p-5">
          <h2 className="text-lg font-bold">2. What should it become?</h2>
          {info.suits?.length > 0 && (
            <>
              <p className="mt-2 text-sm text-mute">Suits this fabric</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {info.suits.map((s) => <button key={s} className="chip !py-1 text-sm" aria-pressed={garment === "custom" && custom === s} onClick={() => { setGarment("custom"); setCustom(s); }}>{s}</button>)}
              </div>
            </>
          )}
          <div className="mt-3">
            <Picker label="More pieces" value={info.suits?.includes(custom) && garment === "custom" ? "" : garment}
              onChange={(v) => { setGarment(v); if (v === "custom") setCustom(""); }}
              display={(o) => (o ? o.label : <span className="text-mute">{info.suits?.length ? "Or choose another piece" : "Choose a piece"}</span>)}
              options={[
                ...groups.flatMap((g) => g.items.map((i) => ({ value: i.name, label: i.name, hint: g.group }))),
                { value: "custom", label: "Something else", hint: "Type what you want made" },
              ]} />
          </div>
          {garment === "custom" && !info.suits?.includes(custom) && (
            <input className="field mt-2" value={custom} placeholder="e.g. bisht, co-ord set, bomber jacket" autoFocus
              onChange={(e) => setCustom(e.target.value)} aria-label="What should it become?" />
          )}
          <div className="mt-3">
            <Panel title="Your wishes (optional)" open={!!notes || !!shapeUrl}
              hint={notes || shapeUrl ? [notes && "Described", shapeUrl && "shape photo added"].filter(Boolean).join(", ").replace(/^./, (x) => x.toUpperCase()) : "Describe it, or add a photo of a shape you love"}>
              <textarea className="field min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder={hint} aria-label="How do you want it?" />
              <p className="mt-4 text-sm font-medium">A shape you love</p>
              <p className="mb-2 text-xs text-mute">A screenshot from a shop or a photo of a dress you like. Only its cut is copied, never its colours or fabric.</p>
              <div className="flex items-center gap-3">
                <button className="stage grid h-28 w-24 shrink-0 place-items-center overflow-hidden rounded-2xl text-xs text-mute shadow-[inset_0_0_0_1px_var(--color-line)]"
                  onClick={() => (isNativeApp() ? setGallery("shape") : shapeRef.current?.click())} aria-label={shapeUrl ? "Change the shape photo" : "Add a shape photo"}>
                  {shapeUrl ? <img src={shapeUrl} alt="Shape you love" className="h-full w-full object-contain" /> : <span className="px-2 text-center"><b className="block text-ink">Add photo</b>of the shape</span>}
                </button>
                {shapeUrl && (
                  <div className="flex flex-col items-start gap-1 text-sm">
                    <button className="font-medium text-cobalt" onClick={() => (isNativeApp() ? setGallery("shape") : shapeRef.current?.click())}>Change</button>
                    <button className="font-medium text-mute hover:text-ink" onClick={() => { setShapePhoto(null); setShapeUrl(""); }}>Remove</button>
                  </div>
                )}
              </div>
            </Panel>
          </div>
          <button className="btn btn-primary mt-4 w-full !py-3 sm:w-auto" onClick={design} disabled={!!busy || !piece}>
            {busy && info ? busy : versions.length ? "Make another version" : "Design it"}
          </button>
          <p className="mt-2 text-xs text-mute">About 0.15 AED per version. It&apos;s made for your body shape if you&apos;ve added{" "}
            <Link href="/settings" className="text-cobalt">your measurements</Link>.</p>
          <ErrorNote>{error}</ErrorNote>
        </section>
      )}
      {!info && <ErrorNote>{error}</ErrorNote>}

      {/* 3. results */}
      {v && (
        <section ref={resultRef} className="mt-5 scroll-mt-20 rounded-2xl bg-paper p-5">
          <h2 className="text-lg font-bold">3. Your {v.garment.toLowerCase()}</h2>
          <div className="stage mt-3 grid aspect-square max-h-[34rem] w-full place-items-center rounded-2xl p-4">
            <img src={v.url} alt={v.garment} className="garment max-h-full max-w-full object-contain" />
          </div>
          {v.shaped && <p className="mt-2 text-sm text-mute">Cut copied from your shape photo.</p>}
          {v.notes && <p className="mt-2 text-sm text-mute">“{v.notes}”</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {v.saved
              ? <Link href="/designs" className="btn btn-ghost">Saved · see my designs</Link>
              : <button className="btn btn-primary" onClick={() => save(v)} disabled={!!busy}>Save this design</button>}
          </div>
          {versions.length > 1 && (
            <>
              <p className="mt-5 text-sm text-mute">Versions</p>
              <div className="-mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-1">
                {versions.map((x, i) => (
                  <button key={x.key} onClick={() => setShown(i)} aria-pressed={i === shown} title={x.garment}
                    className={`stage h-24 w-24 shrink-0 overflow-hidden rounded-xl ${i === shown ? "ring-2 ring-cobalt" : ""}`}>
                    <img src={x.url} alt={x.garment} className="garment h-full w-full object-contain p-1" />
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <><dt className="text-mute">{k}</dt><dd className="min-w-0">{v}</dd></>;
}
