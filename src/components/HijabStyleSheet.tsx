"use client";

import { useEffect, useRef, useState } from "react";
import { Sheet } from "@/components/Picker";
import { ErrorNote } from "@/components/ui";
import { FABRICS, GOOD_FOR, type HijabStyle } from "@/lib/hijabSuggest";
import { deleteStyle, saveStyle } from "@/lib/hijabStyles";

// Add or edit a hijab style: name, photo, steps (one per line), what it's good for, fabrics, pins.

export function HijabStyleSheet({ uid, style, photoUrl, onSaved, onDeleted, onClose }: {
  uid: string; style: HijabStyle | null; photoUrl?: string;
  onSaved: (s: HijabStyle) => void; onDeleted: (id: string) => void; onClose: () => void;
}) {
  const [name, setName] = useState(style?.name ?? "");
  const [steps, setSteps] = useState(style?.steps ?? "");
  const [goodFor, setGoodFor] = useState<string[]>(style?.good_for ?? []);
  const [fabrics, setFabrics] = useState<string[]>(style?.fabrics ?? []);
  const [pins, setPins] = useState<number | null>(style?.pins ?? null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const save = async () => {
    if (!name.trim()) return setError("Give it a name, like “Everyday wrap”.");
    setBusy(true); setError(null);
    try {
      onSaved(await saveStyle(uid, { id: style?.id, name, steps, good_for: goodFor, fabrics, pins, photo_path: style?.photo_path ?? null }, photo));
      onClose();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const remove = async () => {
    if (!style) return;
    if (!sure) return setSure(true);
    setBusy(true);
    try { await deleteStyle(style); onDeleted(style.id); onClose(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const shown = preview ?? photoUrl;

  return (
    <Sheet title={style ? "Edit style" : "New hijab style"} labelledBy="hijab-style" onClose={onClose}
      footer={
        <div className="w-full space-y-2">
          <ErrorNote>{error}</ErrorNote>
          <div className="flex justify-end gap-2">
            {style && <button className={`btn ${sure ? "btn-danger" : "btn-ghost"}`} disabled={busy} onClick={remove}>{sure ? "Tap again" : "Delete"}</button>}
            <button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </div>
      }>
      <div className="space-y-5 px-4 pb-2">
        <div className="flex items-center gap-4">
          <button type="button" className="stage grid h-28 w-24 shrink-0 place-items-center overflow-hidden rounded-2xl" onClick={() => pickRef.current?.click()} aria-label={shown ? "Change the photo" : "Add a photo"}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {shown ? <img src={shown} alt="" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
              : <svg viewBox="0 0 24 24" className="h-8 w-8 text-mute" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>}
          </button>
          <div className="min-w-0 flex-1">
            <label className="block">
              <span className="text-sm font-semibold">Name</span>
              <input className="field mt-1" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Everyday wrap…" />
            </label>
            <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={() => pickRef.current?.click()}>{shown ? "Change photo" : "Add a photo"}</button>
            <input ref={pickRef} type="file" accept="image/*" className="hidden" aria-label="Style photo"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { setPhoto(f); setPreview(URL.createObjectURL(f)); } }} />
          </div>
        </div>

        <label className="block">
          <span className="text-sm font-semibold">How to tie it</span>
          <span className="block text-xs text-mute">One step per line.</span>
          <textarea className="field mt-1 min-h-32" value={steps} maxLength={1500} onChange={(e) => setSteps(e.target.value)}
            placeholder={"Underscarf on\nLonger side over the left shoulder\nWrap round and pin at the side"} />
        </label>

        <section>
          <h3 className="text-sm font-semibold">Good for</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {GOOD_FOR.map((g) => <button key={g.id} type="button" className="chip" aria-pressed={goodFor.includes(g.id)} onClick={() => setGoodFor((l) => flip(l, g.id))}>{g.label}</button>)}
          </div>
        </section>
        <section>
          <h3 className="text-sm font-semibold">Works with</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {FABRICS.map((f) => <button key={f} type="button" className="chip" aria-pressed={fabrics.includes(f)} onClick={() => setFabrics((l) => flip(l, f).slice(0, 8))}>{f}</button>)}
          </div>
        </section>
        <section>
          <h3 className="text-sm font-semibold">Pins</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {[0, 1, 2, 3, 4].map((n) => (
              <button key={n} type="button" className="chip min-w-11 justify-center" aria-pressed={pins === n} onClick={() => setPins(pins === n ? null : n)}>{n === 0 ? "None" : n === 4 ? "4+" : n}</button>
            ))}
          </div>
        </section>
      </div>
    </Sheet>
  );
}

/** A style saved without a photo: a simple drawing of a head in a hijab. */
export function NoPhoto() {
  return (
    <svg viewBox="0 0 60 70" className="h-1/2 w-1/2 text-mute/50" aria-hidden="true">
      <path d="M12 40 q0 -32 18 -32 q18 0 18 32 l4 22 q-22 8 -44 0 z" fill="currentColor" />
      <circle cx="30" cy="34" r="10" fill="var(--color-paper)" />
    </svg>
  );
}

/** Pick which style goes with an outfit. */
export function StylePicker({ styles, urls, current, suggested, onPick, onClose }: {
  styles: HijabStyle[]; urls: Record<string, string>; current: string | null; suggested: string | null;
  onPick: (id: string | null) => void; onClose: () => void;
}) {
  return (
    <Sheet title="Hijab style" labelledBy="style-picker" onClose={onClose}
      footer={<button className="btn btn-ghost w-full justify-center" onClick={() => { onPick(null); onClose(); }}>No style for this outfit</button>}>
      <ul className="grid grid-cols-2 gap-3 px-4 pb-2 sm:grid-cols-3">
        {styles.map((s) => (
          <li key={s.id}>
            <button type="button" className={`w-full rounded-2xl p-2 text-left ring-2 ${current === s.id ? "bg-chalk ring-cobalt" : "ring-transparent hover:bg-chalk/60"}`}
              aria-pressed={current === s.id} onClick={() => { onPick(s.id); onClose(); }}>
              <span className="stage grid aspect-[4/5] place-items-center overflow-hidden rounded-xl">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {s.photo_path ? urls[s.photo_path] && <img loading="lazy" decoding="async" src={urls[s.photo_path]} alt="" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} /> : <NoPhoto />}
              </span>
              <span className="mt-1.5 block truncate text-sm font-semibold">{s.name}</span>
              {suggested === s.id && <span className="text-xs font-medium text-cobalt">Suggested</span>}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
