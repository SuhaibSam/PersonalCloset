"use client";

import { copyPhoto, removePhotos } from "@/lib/photos";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Empty, ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";

import type { Design } from "@/lib/designs";
import { supabase } from "@/lib/supabase";
import { shareTailorCard } from "@/lib/tailor";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { ask } from "@/components/Ask";

const STATUS: Record<Design["status"], string> = { idea: "Idea", tailor: "At the tailor", made: "Made" };

/** Designs from the fabric studio: send to a tailor, then move into the closet once made. */
export default function DesignsPage() {
  const { session, profile } = useAuth();
  const [designs, setDesigns] = useState<Design[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!session) return;
    const { data, error } = await supabase().from("designs").select("*").eq("owner_id", session.user.id).order("created_at", { ascending: false });
    if (error) { setError(/designs/.test(error.message) ? "Run the latest supabase/schema.sql to turn on designs." : error.message); setDesigns([]); return; }
    setDesigns((data ?? []) as Design[]);
  }, [session]);
  useEffect(() => { load(); }, [load]);

  const urls = useSignedUrls((designs ?? []).flatMap((d) => [d.image_path, d.fabric_path]));

  if (!designs) return <Spinner label="Opening your designs…" />;
  return (
    <div className="max-w-4xl">
      <PageTitle action={<Link href="/fabric" className="btn btn-primary">+ New from fabric</Link>}>My designs</PageTitle>
      <ErrorNote>{error}</ErrorNote>
      {!designs.length && !error && (
        <Empty title="No designs yet" body="Photograph a fabric in the fabric studio and see it made into a saree, a kandura, a shirt or anything else. Save the ones you love here." href="/fabric" cta="Open the fabric studio" />
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        {designs.map((d) => <DesignCard key={d.id} d={d} urls={urls} profile={profile} onChange={load} />)}
      </div>
    </div>
  );
}

function DesignCard({ d, urls, profile, onChange }: { d: Design; urls: Record<string, string>; profile: ReturnType<typeof useAuth>["profile"]; onChange: () => void }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const db = supabase();

  async function run(label: string, f: () => Promise<void>) {
    setBusy(label); setError("");
    try { await f(); } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  const tailor = () => run("Making the card…", async () => {
    await shareTailorCard(profile!, d);
    if (d.status === "idea") { await db.from("designs").update({ status: "tailor" }).eq("id", d.id); onChange(); }
  });

  const made = () => run("Adding to your closet…", async () => {
    const id = crypto.randomUUID();
    const ext = d.image_path.split(".").pop() ?? "png";
    const path = `${d.owner_id}/items/${id}.${ext}`;
    // the closet gets its own copy of the picture, so the design and the item stay independent
    const cp = await copyPhoto(d.image_path, path);
    if (cp.error) throw cp.error;
    const f = d.fabric;
    const { error } = await db.from("items").insert({
      id, owner_id: d.owner_id, name: d.title || d.garment, category: d.category, color: f.colors?.[0]?.name?.toLowerCase() ?? "",
      color_hex: f.colors?.[0]?.hex ?? null, seasons: [], image_path: path, material: d.material || f.material || null,
      pattern: f.pattern?.split(/[,.(]/)[0]?.slice(0, 40) || null, care: f.care || null,
      ai_description: [d.garment, d.notes, f.name].filter(Boolean).join(". "), tags: ["tailor-made"],
    });
    if (error) throw error;
    const { error: e2 } = await db.from("designs").update({ status: "made", item_id: id }).eq("id", d.id);
    if (e2) throw e2;
    onChange();
  });

  const remove = async () => { if (await ask("Delete this design?", { yes: "Delete", danger: true })) run("Deleting…", async () => {
    // the design first: if that fails, its pictures are left alone
    const { error } = await db.from("designs").delete().eq("id", d.id);
    if (error) throw error;
    await removePhotos([d.image_path, d.fabric_path, d.detail_path]);
    onChange();
  }); };

  const f = d.fabric;
  return (
    <article className="rounded-2xl bg-paper p-3">
      <div className="stage relative grid aspect-square place-items-center rounded-2xl p-3">
        {urls[d.image_path] && <img loading="lazy" decoding="async" src={urls[d.image_path]} alt={d.garment} className="garment max-h-full max-w-full object-contain" />}
        {d.fabric_path && urls[d.fabric_path] && (
          <img loading="lazy" decoding="async" src={urls[d.fabric_path]} alt="Fabric" className="absolute bottom-3 right-3 h-16 w-16 rounded-xl object-cover shadow-md ring-2 ring-white" />
        )}
        <span className="absolute left-3 top-3 rounded-full bg-paper/90 px-2.5 py-1 text-xs font-medium shadow-sm">{STATUS[d.status]}</span>
      </div>
      <div className="px-1 pt-3">
        <h3 className="font-display text-lg font-bold leading-tight">{d.title || d.garment}</h3>
        <p className="text-sm text-mute">{d.garment}{d.material ? ` in ${d.material.toLowerCase()}` : ""}</p>
        {d.notes && <p className="mt-1 text-sm">“{d.notes}”</p>}
        <button className="btn btn-ghost btn-sm mt-2" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide fabric details" : "Fabric details"}</button>
        {open && (
          <dl className="mt-1 space-y-0.5 text-sm">
            <div><dt className="inline text-mute">Colours </dt><dd className="inline">{f.colors?.map((c) => c.name).join(", ")}</dd></div>
            <div><dt className="inline text-mute">Pattern </dt><dd className="inline">{f.pattern}</dd></div>
            {f.embellishment && !/^none$/i.test(f.embellishment) && <div><dt className="inline text-mute">Embellishment </dt><dd className="inline">{f.embellishment}</dd></div>}
            {f.border && !/^none$/i.test(f.border) && <div><dt className="inline text-mute">Border </dt><dd className="inline">{f.border}</dd></div>}
            <div><dt className="inline text-mute">Feel </dt><dd className="inline">{f.texture}, {f.sheen}, {f.weight} weight</dd></div>
            {f.care && <div><dt className="inline text-mute">Care </dt><dd className="inline">{f.care}</dd></div>}
          </dl>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {d.status !== "made" && <button className="btn btn-primary !py-1.5 text-sm" onClick={tailor} disabled={!!busy}>Send to tailor</button>}
          {d.status === "tailor" && <button className="btn btn-ghost !py-1.5 text-sm" onClick={made} disabled={!!busy}>It&apos;s ready: add to closet</button>}
          {d.status === "idea" && <button className="btn btn-ghost !py-1.5 text-sm" onClick={made} disabled={!!busy}>Already made</button>}
          {d.status === "made" && d.item_id && <Link href={`/item/${d.item_id}`} className="btn btn-ghost !py-1.5 text-sm">In your closet</Link>}
          {d.status === "made" && <button className="btn btn-ghost !py-1.5 text-sm" onClick={tailor} disabled={!!busy}>Tailor card</button>}
          <button className="btn btn-ghost !py-1.5 text-sm" onClick={remove} disabled={!!busy}>Delete</button>
        </div>
        {busy && <p className="mt-2 text-sm text-mute">{busy}</p>}
        <ErrorNote>{error}</ErrorNote>
      </div>
    </article>
  );
}
