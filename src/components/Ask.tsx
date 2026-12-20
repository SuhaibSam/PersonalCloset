"use client";

import { useEffect, useId, useState } from "react";
import { Sheet } from "./Picker";

// HangTag's own "Are you sure?" and "Something went wrong" messages, instead of the browser's.
// (In the Android app the browser's version is a grey box headed with the website's address.)
//   if (!(await ask("Delete this design?", { yes: "Delete", danger: true }))) return;
//   await tell("Couldn't save it: …");

type Request = { message: string; yes?: string; no?: string; danger?: boolean; only?: boolean; done: (ok: boolean) => void };
let show: ((r: Request) => void) | null = null;
const waiting: Request[] = [];

export function ask(message: string, o: { yes?: string; no?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((done) => { const r = { message, ...o, done }; if (show) show(r); else waiting.push(r); });
}

export function tell(message: string): Promise<void> {
  return new Promise((done) => { const r = { message, only: true, yes: "OK", done: () => done() }; if (show) show(r); else waiting.push(r); });
}

/** Mounted once, in the root layout. */
export function AskHost() {
  const [queue, setQueue] = useState<Request[]>([]);
  const id = useId();
  useEffect(() => {
    show = (r) => setQueue((q) => [...q, r]);
    if (waiting.length) setQueue((q) => [...q, ...waiting.splice(0)]);
    return () => { show = null; };
  }, []);
  const r = queue[0];
  if (!r) return null;
  const answer = (ok: boolean) => { r.done(ok); setQueue((q) => q.slice(1)); };
  return (
    <Sheet title={r.only ? "Something went wrong" : "Are you sure?"} onClose={() => answer(false)} labelledBy={id}
      footer={<>
        {/* for a delete, Enter (or a stray tap of the keyboard) cancels; it never confirms */}
        {!r.only && <button className="btn btn-ghost" autoFocus={r.danger} onClick={() => answer(false)}>{r.no ?? "Cancel"}</button>}
        <button className={`btn ${r.danger ? "btn-danger" : "btn-primary"}`} autoFocus={!r.danger} onClick={() => answer(true)}>{r.yes ?? "OK"}</button>
      </>}>
      <p className="px-3 pb-2 text-[0.95rem] leading-relaxed text-ink">{r.message}</p>
    </Sheet>
  );
}
