"use client";

import { useEffect, useState } from "react";
import { setDefaultBuild } from "@/lib/ai";
import { useAuth } from "@/lib/auth";
import { FIELDS, fromUnit, shapeFrom, toUnit, type MKey, type Measurements } from "@/lib/body";
import { supabase } from "@/lib/supabase";
import { bodyOf } from "@/lib/types";
import { forgetShape } from "@/features/avatar";
import { ErrorNote } from "./ui";
import { ask } from "./Ask";

type Units = "cm" | "in";

/** Me → Your measurements (optional, private): the invisible mannequin gets your proportions. */
/** `bare`: no card or heading (when shown inside a collapsible row on Me). */
export function BodyMeasurements({ bare = false }: { bare?: boolean } = {}) {
  const { profile } = useAuth();
  const kind = bodyOf(profile?.avatar);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [missingTable, setMissingTable] = useState(false);
  const [units, setUnits] = useState<Units>("cm");
  const [saved, setSaved] = useState<Measurements>({});
  const [build, setBuild] = useState("");
  const [vals, setVals] = useState<Partial<Record<MKey, string>>>({});
  const [active, setActive] = useState<MKey>("height");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!profile) return;
    supabase().from("body_profiles").select("*").eq("user_id", profile.id).maybeSingle().then(({ data, error }) => {
      if (error) { setMissingTable(/body_profiles/.test(error.message)); setLoaded(true); return; }
      if (data) {
        setUnits(data.units === "in" ? "in" : "cm");
        setSaved(data.measurements ?? {});
        setBuild(data.shape?.build ?? "");
      }
      setLoaded(true);
    });
  }, [profile]);

  function startEditing() {
    setVals(Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, String(toUnit(v as number, units))])));
    setOpen(true); setNote(""); setError("");
  }

  function switchUnits(u: Units) {
    if (u === units) return;
    setVals((v) => Object.fromEntries(Object.entries(v).map(([k, s]) => {
      const n = parseFloat(String(s));
      return [k, Number.isFinite(n) ? String(toUnit(fromUnit(n, units), u)) : s];
    })));
    setUnits(u);
  }

  const cmOf = (k: MKey) => { const n = parseFloat(vals[k] ?? ""); return Number.isFinite(n) && n > 0 ? fromUnit(n, units) : undefined; };
  const unusual = (k: MKey) => { const v = cmOf(k); const f = FIELDS.find((x) => x.key === k)!; return v !== undefined && (v < f.range[0] || v > f.range[1]); };

  async function save() {
    if (!profile) return;
    const m: Measurements = {};
    for (const f of FIELDS) { const v = cmOf(f.key); if (v !== undefined) m[f.key] = Math.round(v * 10) / 10; }
    const shape = shapeFrom(m, kind);
    setBusy(true); setError("");
    const db = supabase();
    const { error } = shape
      ? await db.from("body_profiles").upsert({ user_id: profile.id, units, measurements: m, shape, updated_at: new Date().toISOString() })
      : await db.from("body_profiles").delete().eq("user_id", profile.id);
    setBusy(false);
    if (error) return setError(error.message);
    setSaved(m); setBuild(shape?.build ?? ""); setDefaultBuild(shape?.build);
    forgetShape(profile.id);
    setOpen(false);
    setNote(shape ? "Saved. Your outfit looks now use your proportions. To update a piece's studio photo, redraw it (Closet → Select → Redraw)." : "Removed. Outfits use an average build again.");
  }

  async function card() {
    if (!profile) return;
    setBusy(true); setError("");
    try {
      const { shareTailorCard } = await import("@/lib/tailor");
      await shareTailorCard(profile);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function remove() {
    if (!profile || !(await ask("Remove your measurements? Outfits go back to an average build.", { yes: "Remove", danger: true }))) return;
    setBusy(true);
    const { error } = await supabase().from("body_profiles").delete().eq("user_id", profile.id);
    setBusy(false);
    if (error) { setNote(`Couldn't remove them: ${error.message}`); return; }
    setSaved({}); setBuild(""); setVals({}); setDefaultBuild(""); forgetShape(profile.id);
    setOpen(false); setNote("Removed. Outfits use an average build again.");
  }

  const has = Object.keys(saved).length > 0;
  const field = FIELDS.find((f) => f.key === active)!;

  return (
    <section className={bare ? "" : "mt-5 rounded-2xl bg-paper p-5"}>
      {!bare && <h2 className="text-lg font-bold">Your measurements</h2>}
      <p className="mt-1 text-sm text-mute">
        Optional. The invisible mannequin takes your proportions, so outfits and studio photos look the way clothes sit on you. Only you can see these numbers.
      </p>

      {missingTable && <ErrorNote>Run the latest supabase/schema.sql to turn on measurements.</ErrorNote>}

      {!open && loaded && !missingTable && (
        <>
          {has
            ? <p className="mt-3 text-sm">Your mannequin: <b>{build}</b>.</p>
            : <p className="mt-3 text-sm text-mute">Not added. Outfits use an average {kind === "women" ? "women's" : kind === "men" ? "men's" : ""} build.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn btn-ghost" onClick={startEditing}>{has ? "Edit measurements" : "Add measurements"}</button>
            {has && <button className="btn btn-ghost" onClick={card} disabled={busy}>{busy ? "Making the card…" : "Tailor card"}</button>}
            {has && <button className="btn btn-ghost" onClick={remove} disabled={busy}>Remove</button>}
          </div>
          {note && <p className="mt-3 text-sm text-mute" role="status">{note}</p>}
          <ErrorNote>{error}</ErrorNote>
        </>
      )}

      {open && (
        <div className="mt-4">
          {!kind && <p className="mb-3 rounded-xl bg-chalk p-3 text-sm">Tip: choose Women&apos;s or Men&apos;s shape under <b>Studio photos</b> above, so the measurements you leave empty are filled in more accurately.</p>}
          <div className="mb-4 flex items-center gap-2">
            <span className="text-sm text-mute">Units</span>
            <button className="chip" aria-pressed={units === "cm"} onClick={() => switchUnits("cm")}>cm</button>
            <button className="chip" aria-pressed={units === "in"} onClick={() => switchUnits("in")}>inches</button>
          </div>

          <div className="grid gap-5 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <div className="flex flex-row items-start gap-3 sm:flex-col">
              <Figure active={active} />
              <p className="text-sm" aria-live="polite"><b>{field.label(kind)}</b><br /><span className="text-mute">{field.tip}</span></p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {FIELDS.map((f) => (
                <label key={f.key} className="block">
                  <span className="mb-1 block text-sm font-medium">{f.label(kind)}</span>
                  <span className="flex items-center gap-2">
                    <input className="field min-w-0" inputMode="decimal" value={vals[f.key] ?? ""} placeholder="—"
                      onFocus={() => setActive(f.key)}
                      onChange={(e) => setVals({ ...vals, [f.key]: e.target.value.replace(",", ".").replace(/[^0-9.]/g, "") })} />
                    <span className="shrink-0 text-sm text-mute">{units}</span>
                  </span>
                  {unusual(f.key) && <span className="mt-1 block text-xs text-err">That looks unusual. Check it, or leave it empty.</span>}
                </label>
              ))}
            </div>
          </div>
          <p className="mt-4 text-xs text-mute">Fill in as many as you like. Anything empty is worked out from your height, and small measuring mistakes are smoothed out.</p>
          <ErrorNote>{error}</ErrorNote>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save measurements"}</button>
            <button className="btn btn-ghost" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** A simple figure showing where each measurement is taken; the one being filled in is highlighted. */
function Figure({ active }: { active: MKey }) {
  const on = (k: MKey) => ({ stroke: k === active ? "var(--color-cobalt)" : "var(--fig-mark)", strokeWidth: k === active ? 3 : 1.4, strokeDasharray: k === active ? undefined : "3 3", fill: "none" });
  return (
    <svg viewBox="0 0 130 270" className="h-56 w-auto shrink-0 [--fig-body:#eceef1] [--fig-edge:#9aa0ad] [--fig-mark:#c3c7d1] dark:[--fig-body:#2a3040] dark:[--fig-edge:#6c7387] dark:[--fig-mark:#535a6c]" aria-hidden="true">
      {/* body */}
      <g fill="var(--fig-body)" stroke="var(--fig-edge)" strokeWidth="1.5" strokeLinejoin="round">
        <circle cx="60" cy="22" r="13" />
        <path d="M54 34 h12 v8 l20 6 q6 2 7 9 l8 78 q1 6 -4 6 h-3 q-4 0 -5 -5 l-8 -62 l-2 34 l4 22 l-3 104 q0 6 -6 6 h-4 q-5 0 -5 -6 l-3 -84 h-2 l-3 84 q0 6 -5 6 h-4 q-6 0 -6 -6 l-3 -104 l4 -22 l-2 -34 l-8 62 q-1 5 -5 5 h-3 q-5 0 -4 -6 l8 -78 q1 -7 7 -9 l20 -6 z" />
      </g>
      {/* measurements */}
      <path d="M118 9 V258 M113 9 h10 M113 258 h10" {...on("height")} />
      <ellipse cx="60" cy="40" rx="8" ry="2.6" {...on("neck")} />
      <path d="M33 52 H87" {...on("shoulders")} />
      <ellipse cx="60" cy="70" rx="25" ry="4" {...on("chest")} />
      <ellipse cx="60" cy="106" rx="18" ry="3.4" {...on("waist")} />
      <ellipse cx="60" cy="134" rx="23" ry="4" {...on("hips")} />
      <path d="M32 54 L26 135" {...on("arm")} />
      <path d="M58 160 L54 258" {...on("inseam")} />
      <ellipse cx="49" cy="166" rx="11" ry="3" {...on("thigh")} />
    </svg>
  );
}
