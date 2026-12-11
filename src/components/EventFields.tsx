"use client";

import { useId, useState } from "react";
import { Sheet } from "./Picker";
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
        <input className="field" placeholder="e.g. Eid at Khala's, Sara's wedding" value={event} maxLength={120} onChange={(e) => onEvent(e.target.value)} />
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
          <input className="field" placeholder="A name, or a group like “Dad's family”" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Add a person" />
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
export function WearMemorySheet({ title, event: e0, people: p0, known, onSave, onClose }: {
  title: string; event: string; people: string[]; known: string[];
  onSave: (event: string, people: string[]) => Promise<void>; onClose: () => void;
}) {
  const id = useId();
  const [event, setEvent] = useState(e0);
  const [people, setPeople] = useState(p0);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title={`Wore “${title}”`} onClose={onClose} labelledBy={id}>
      <div className="space-y-4 px-3 pb-2">
        <p className="text-sm text-mute">Counted as worn today. Add where and who (optional), and HangTag will warn you before you wear it in front of them again.</p>
        <EventFields event={event} people={people} onEvent={setEvent} onPeople={setPeople} known={known} past />
        <div className="flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={onClose}>Skip</button>
          <button className="btn btn-primary" disabled={busy}
            onClick={async () => { setBusy(true); try { await onSave(event, people); onClose(); } finally { setBusy(false); } }}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </Sheet>
  );
}

/** From the evening notification: "Did you wear it today?" */
export function DidYouWearSheet({ title, day, onYes, onClose }: { title: string; day: string; onYes: () => Promise<void>; onClose: () => void }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title="Did you wear it?" onClose={onClose} labelledBy={id}>
      <div className="space-y-4 px-3 pb-2">
        <p>You planned <b>{title}</b> for {day === localDay() ? "today" : dayLabel(day)}.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button className="btn btn-ghost" onClick={onClose}>Not this time</button>
          <button className="btn btn-primary" disabled={busy} onClick={async () => { setBusy(true); try { await onYes(); } finally { setBusy(false); } }}>
            {busy ? "Saving…" : "Yes, I wore it"}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
