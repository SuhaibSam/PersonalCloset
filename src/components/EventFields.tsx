"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Sheet } from "./Picker";
import { ErrorNote } from "./ui";
import { saveSelfie } from "@/lib/selfies";
import { cleanPeople, dayLabel, type Repeat } from "@/lib/events";
import { localDay } from "@/lib/wear";

/** "What's it for?" and "Who'll be there?", with names used before to tap. */
export function EventFields({ event, people, onEvent, onPeople, known, past = false }: {
  event: string; people: string[]; onEvent: (v: string) => void; onPeople: (v: string[]) => void; known: string[]; past?: boolean;
}) {
  const [name, setName] = useState("");
  const add = (n: string) => { const next = cleanPeople([...people, n]); onPeople(next); setName(""); };
  const has = (n: string) => people.some((p) => p.toLowerCase() === n.toLowerCase());
  const offer = known.filter((n) => !has(n)).slice(0, 8);
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-sm font-medium">{past ? "Where did you wear it?" : "What's it for?"}</span>
        <input className="field" placeholder="e.g. Eid at Khala's, Sara's wedding…" value={event} maxLength={120} onChange={(e) => onEvent(e.target.value)} />
      </label>
      <div>
        <span className="mb-1 block text-sm font-medium">{past ? "Who was there?" : "Who'll be there?"}</span>
        {people.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-1.5">
            {people.map((p) => (
              <li key={p}>
                <button type="button" className="chip inline-flex items-center gap-1.5" aria-pressed="true" aria-label={`Remove ${p}`}
                  onClick={() => onPeople(people.filter((x) => x !== p))}>{p} <span aria-hidden="true">✕</span></button>
              </li>
            ))}
          </ul>
        )}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add(name); }}>
          <input className="field" placeholder="A name or a group…" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Add a person" />
          <button className="btn btn-ghost shrink-0" disabled={!name.trim()}>Add</button>
        </form>
        {offer.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {offer.map((n) => <button key={n} type="button" className="chip" onClick={() => add(n)}>+ {n}</button>)}
          </div>
        )}
      </div>
    </div>
  );
}

/** "You wore the Green kurta with Sara at Eid at Khala's, 31 Mar 2025." */
export function RepeatWarning({ repeats }: { repeats: Repeat[] }) {
  if (!repeats.length) return null;
  return (
    <div className="rounded-2xl bg-warn-soft px-4 py-3 text-sm" role="status">
      <p className="font-semibold">They&apos;ve seen this before</p>
      <ul className="mt-1 space-y-1">
        {repeats.slice(0, 4).map((r) => (
          <li key={r.wear.id}>
            {r.pieces.map((p) => p.name).join(" and ")}: worn {r.wear.event ? <>to <b>{r.wear.event}</b></> : <>in “{r.wear.title}”</>}, {dayLabel(r.wear.day)}
            {r.people.length > 0 && <> with {r.people.join(", ")}</>}.
          </li>
        ))}
      </ul>
      {repeats.length > 4 && <p className="mt-1 text-mute">And {repeats.length - 4} more.</p>}
    </div>
  );
}

/** After "I wore this": where and who, both optional. */
export function WearMemorySheet({ title, event: e0, people: p0, known, onSave, onClose, selfie }: {
  title: string; event: string; people: string[]; known: string[];
  onSave: (event: string, people: string[]) => Promise<void>; onClose: () => void;
  /** Wear-it selfies: lets you add a mirror photo (only you see it). */
  selfie?: { uid: string; outfit: { id: string; title: string } | null };
}) {
  const id = useId();
  const [event, setEvent] = useState(e0);
  const [people, setPeople] = useState(p0);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const save = async () => {
    setBusy(true); setError(null);
    try {
      if (photo && selfie) await saveSelfie(selfie.uid, photo, localDay(), selfie.outfit);
      await onSave(event, people);
      onClose();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Sheet title={`Wore “${title}”`} onClose={onClose} labelledBy={id}
      footer={<>
        <button className="btn btn-ghost" onClick={onClose}>Skip</button>
        <button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      </>}>
      <div className="space-y-4 px-3 pb-2">
        <p className="text-sm text-mute">Counted as worn today. Add where and who (optional), and HangTag will warn you before you wear it in front of them again.</p>
        <EventFields event={event} people={people} onEvent={setEvent} onPeople={setPeople} known={known} past />
        {selfie && (
          <div className="flex items-center gap-3 rounded-xl bg-chalk/60 p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {preview
              ? <img src={preview} alt="Your mirror photo" className="h-20 w-16 shrink-0 rounded-lg object-cover" />
              : <svg viewBox="0 0 24 24" className="h-8 w-8 shrink-0 text-mute" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{photo ? "Photo added" : "Add a mirror photo"}</p>
              <p className="text-xs text-mute">Only you see it, in your Lookbook.</p>
            </div>
            <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => { if (photo) { setPhoto(null); setPreview(null); } else pickRef.current?.click(); }}>{photo ? "Remove" : "Choose"}</button>
            <input ref={pickRef} type="file" accept="image/*" className="hidden" aria-label="Mirror photo"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { setPhoto(f); setPreview(URL.createObjectURL(f)); } }} />
          </div>
        )}
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Sheet>
  );
}

/** From the evening notification: "Did you wear it today?" */
export function DidYouWearSheet({ title, day, onYes, onClose }: { title: string; day: string; onYes: () => Promise<void>; onClose: () => void }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title="Did you wear it?" onClose={onClose} labelledBy={id}
      footer={<>
        <button className="btn btn-ghost" onClick={onClose}>Not this time</button>
        <button className="btn btn-primary" disabled={busy} onClick={async () => { setBusy(true); try { await onYes(); } finally { setBusy(false); } }}>
          {busy ? "Saving…" : "Yes, I wore it"}
        </button>
      </>}>
      <p className="px-3 pb-2">You planned <b>{title}</b> for {day === localDay() ? "today" : dayLabel(day)}.</p>
    </Sheet>
  );
}
