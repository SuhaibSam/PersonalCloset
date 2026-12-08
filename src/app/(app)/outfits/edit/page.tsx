"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { ClosetBrowser } from "@/components/ClosetBrowser";
import { OutfitBoard, slotFor } from "@/components/OutfitBoard";
import { ErrorNote, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { displayPath, personName, type Item, type LayoutEntry, type Outfit, type Profile } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";

function Editor() {
  const params = useSearchParams();
  const router = useRouter();
  const { session, profile } = useAuth();
  const uid = session!.user.id;
  const outfitId = params.get("id");
  const [wearer, setWearer] = useState<Profile | null>(null);
  const [theirs, setTheirs] = useState<Item[]>([]);
  const [mine, setMine] = useState<Item[]>([]);
  const [source, setSource] = useState<"theirs" | "mine">("theirs");
  const [layout, setLayout] = useState<LayoutEntry[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [meta, setMeta] = useState({ title: "", occasion: "", planned_for: "", note: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const db = supabase();
      let forId = params.get("for") || uid;
      if (outfitId) {
        const { data: o } = await db.from("outfits").select("*").eq("id", outfitId).maybeSingle<Outfit>();
        if (o) {
          forId = o.owner_id;
          setLayout(o.layout ?? []);
          setMeta({ title: o.title, occasion: o.occasion, planned_for: o.planned_for ?? "", note: o.note });
        }
      }
      const { data: p } = await db.from("profiles").select("*").eq("id", forId).maybeSingle<Profile>();
      setWearer(p ?? null);
      const { data: a } = await db.from("items").select("*").eq("owner_id", forId).order("created_at", { ascending: false });
      setTheirs(a ?? []);
      if (forId !== uid) {
        const { data: b } = await db.from("items").select("*").eq("owner_id", uid).order("created_at", { ascending: false });
        setMine(b ?? []);
      }
      setLoading(false);
    })();
  }, [params, outfitId, uid]);

  const all = useMemo(() => Object.fromEntries([...theirs, ...mine].map((i) => [i.id, i])), [theirs, mine]);
  const urls = useSignedUrls(layout.map((l) => (all[l.item_id] ? displayPath(all[l.item_id]) : null)));
  const selectedIds = useMemo(() => new Set(layout.map((l) => l.item_id)), [layout]);

  if (loading) return <Spinner label="Opening the outfit board…" />;
  if (!wearer) return <p className="text-mute">You can only make outfits for yourself or your linked partner.</p>;

  const forPartner = wearer.id !== uid;
  const first = personName(wearer).split(" ")[0];

  const toggle = (item: Item) => {
    if (selectedIds.has(item.id)) {
      setLayout(layout.filter((l) => l.item_id !== item.id));
      if (selected === item.id) setSelected(null);
    } else {
      setLayout([...layout, slotFor(item.category, layout, item.id)]);
      setSelected(item.id);
    }
  };
  const sel = layout.find((l) => l.item_id === selected);
  const patchSel = (p: Partial<LayoutEntry>) => setLayout(layout.map((l) => (l.item_id === selected ? { ...l, ...p } : l)));

  async function save() {
    if (!layout.length) return setError("Add at least one piece to the board.");
    setSaving(true); setError("");
    const db = supabase();
    const row = {
      ...meta,
      title: meta.title.trim() || (forPartner ? `An outfit from ${personName(profile)}` : "Untitled outfit"),
      planned_for: meta.planned_for || null,
      layout,
      status: forPartner ? "suggested" : "saved",
      reply: "",
    };
    const res = outfitId
      ? await db.from("outfits").update(row).eq("id", outfitId)
      : await db.from("outfits").insert({ ...row, owner_id: wearer!.id, created_by: uid });
    setSaving(false);
    if (res.error) return setError(res.error.message.includes("row-level security") ? `You need to be linked as partners to make outfits for ${first}.` : res.error.message);
    router.push("/outfits");
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div>
        <h1 className="mb-4 text-3xl font-bold">{forPartner ? `An outfit for ${first}` : "New outfit"}</h1>
        <OutfitBoard
          layout={layout} items={all} urls={urls} pathOf={displayPath}
          editable selected={selected} onSelect={setSelected} onChange={setLayout}
          className="mx-auto max-w-md border border-line"
        />
        <div className="mx-auto mt-3 flex min-h-11 max-w-md flex-wrap items-center gap-3">
          {sel ? (
            <>
              <label className="flex flex-1 items-center gap-2 text-sm">
                Size
                <input type="range" min={8} max={90} value={sel.w} onChange={(e) => patchSel({ w: Number(e.target.value) })} className="flex-1" />
              </label>
              <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => patchSel({ z: Math.max(...layout.map((l) => l.z)) + 1 })}>Bring to front</button>
              <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => toggle(all[sel.item_id])}>Take off</button>
            </>
          ) : (
            <p className="text-sm text-mute">{layout.length ? "Drag pieces to arrange them. Tap one to resize it." : "Tap clothes on the right to put them on the board."}</p>
          )}
        </div>

        <div className="mx-auto mt-5 max-w-md space-y-3">
          <input className="field" placeholder="Name it, e.g. Friday dinner" value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} aria-label="Outfit name" />
          <div className="grid grid-cols-2 gap-3">
            <input className="field" placeholder="Occasion" value={meta.occasion} onChange={(e) => setMeta({ ...meta, occasion: e.target.value })} aria-label="Occasion" />
            <input className="field" type="date" value={meta.planned_for} onChange={(e) => setMeta({ ...meta, planned_for: e.target.value })} aria-label="Date to wear it" />
          </div>
          <textarea className="field min-h-20" placeholder={forPartner ? `A note for ${first}` : "Notes"} value={meta.note} onChange={(e) => setMeta({ ...meta, note: e.target.value })} aria-label="Note" />
          <ErrorNote>{error}</ErrorNote>
          <button className={`btn w-full !py-3 ${forPartner ? "btn-rose" : "btn-primary"}`} onClick={save} disabled={saving}>
            {saving ? "Saving…" : forPartner ? `Send to ${first}` : "Save outfit"}
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-paper p-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
        {forPartner && (
          <div className="mb-4 flex gap-2">
            <button className="chip" aria-pressed={source === "theirs"} onClick={() => setSource("theirs")}>{first}'s closet</button>
            <button className="chip" aria-pressed={source === "mine"} onClick={() => setSource("mine")}>Your closet</button>
          </div>
        )}
        {(source === "theirs" ? theirs : mine).length === 0 ? (
          <p className="py-8 text-center text-sm text-mute">
            {source === "theirs" && forPartner ? `${first} hasn't added any shared clothes yet.` : "No clothes here yet. Add some first."}
          </p>
        ) : (
          <ClosetBrowser items={source === "theirs" ? theirs : mine} onPick={toggle} selectedIds={selectedIds} dense />
        )}
      </div>
    </div>
  );
}

export default function OutfitEditPage() {
  return <Suspense fallback={<Spinner />}><Editor /></Suspense>;
}
