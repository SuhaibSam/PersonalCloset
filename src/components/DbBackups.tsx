"use client";

import { useCallback, useEffect, useState } from "react";
import { Sheet } from "@/components/Picker";
import { ErrorNote, Spinner } from "@/components/ui";
import { supabase } from "@/lib/supabase";

// Admin dashboard → Database backups: the nightly copies (newest first), "Back up now",
// a download link, and "Bring back what's missing" from one night (everyone, or one person).

type File = { key: string; day: string; size: number };
type Restored = { day: string; checked: number; restored: number; skipped: number; tables: Record<string, number> };

async function call(method: "GET" | "POST", body?: unknown) {
  const { data } = await supabase().auth.getSession();
  const r = await fetch("/api/admin/backups", {
    method, cache: "no-store",
    headers: { authorization: `Bearer ${data.session?.access_token ?? ""}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `That didn't work (${r.status}).`);
  return j;
}

const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const TABLE: Record<string, string> = {
  profiles: "accounts", items: "pieces", outfits: "outfits", designs: "designs", outfit_wears: "worn outfits", wear_log: "wear days",
  wear_selfies: "mirror photos", body_profiles: "measurements", user_prefs: "settings", friendships: "friends", partnerships: "partners",
  polls: "polls", poll_options: "poll options", poll_voters: "poll invites", poll_votes: "votes", photos_r2: "photo records",
  push_tokens: "notification sign-ups", ai_limits: "AI limits", drive_backups: "Drive settings", item_repairs: "repairs", hijab_styles: "hijab styles", outfit_styles: "outfit styles",
};

export function DbBackups() {
  const [files, setFiles] = useState<File[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<File | null>(null);

  const load = useCallback(() => { call("GET").then((j) => setFiles(j.backups)).catch((e) => setError((e as Error).message)); }, []);
  useEffect(load, [load]);

  const now = async () => {
    setBusy("now"); setError(null); setNote(null);
    try { const j = await call("POST", { action: "now" }); setNote(`Backed up ${j.rows.toLocaleString()} rows (${kb(j.bytes)}).${j.problems.length ? ` Skipped: ${j.problems.join("; ")}` : ""}`); load(); }
    catch (e) { setError((e as Error).message); }
    setBusy(null);
  };
  const download = async (f: File) => {
    setBusy(f.key); setError(null);
    try { const { url } = await call("POST", { action: "download", key: f.key }); location.href = url; }
    catch (e) { setError((e as Error).message); }
    setBusy(null);
  };

  return (
    <div className="pb-4">
      <p className="text-sm text-mute">
        Every night at 2am (Dubai time), everyone&apos;s clothes, outfits and settings are copied to Cloudflare. The last 14 nights are kept. Photos aren&apos;t in it, because they&apos;re already kept in Cloudflare.
      </p>
      <ErrorNote>{error}</ErrorNote>
      {note && <p className="mt-2 rounded-xl bg-ok-soft px-3 py-2 text-sm" role="status">{note}</p>}
      {!files && !error && <div className="py-4"><Spinner /></div>}
      {files && files.length === 0 && <p className="mt-3 text-sm text-mute">No backups yet. The first one runs tonight, or tap Back up now.</p>}
      {files && files.length > 0 && (
        <ul className="mt-3 divide-y divide-line/70">
          {files.map((f, i) => (
            <li key={f.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
              <span className="min-w-[10rem] flex-1">
                <span className="block text-sm font-semibold">{dayName(f.day)}{i === 0 && <span className="ml-2 whitespace-nowrap rounded-full bg-chalk px-2 py-0.5 text-xs font-medium">Newest</span>}</span>
                <span className="block text-xs text-mute">{kb(f.size)}</span>
              </span>
              <span className="flex shrink-0 gap-2">
                <button className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={() => download(f)}>{busy === f.key ? "…" : "Download"}</button>
                <button className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={() => setRestoring(f)}>Restore</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <button className="btn btn-primary btn-sm mt-3" disabled={busy !== null} onClick={now}>{busy === "now" ? "Backing up…" : "Back up now"}</button>
      {restoring && <RestoreSheet file={restoring} onClose={() => setRestoring(null)} />}
    </div>
  );
}

function RestoreSheet({ file, onClose }: { file: File; onClose: () => void }) {
  const [who, setWho] = useState<"one" | "all">("one");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Restored | null>(null);

  const go = async () => {
    if (!sure) return setSure(true);
    setBusy(true); setError(null);
    try { setDone(await call("POST", { action: "restore", key: file.key, username: who === "one" ? username : null })); }
    catch (e) { setError((e as Error).message); setSure(false); }
    setBusy(false);
  };
  const ready = who === "all" || /^@?[a-z0-9_]{3,24}$/i.test(username.trim());

  return (
    <Sheet title={`Restore from ${dayName(file.day)}`} labelledBy="db-restore" onClose={onClose}
      footer={done ? <button className="btn btn-primary w-full justify-center" onClick={onClose}>Done</button> : (
        <>
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className={`btn ${sure ? "btn-danger" : "btn-primary"}`} disabled={busy || !ready} onClick={go}>
            {busy ? "Restoring…" : sure ? "Tap again" : "Restore"}
          </button>
        </>
      )}>
      <div className="space-y-4 px-4 pb-2">
        {done ? (
          <div role="status">
            <p className="font-semibold">{done.restored ? `Brought back ${done.restored.toLocaleString()} thing${done.restored === 1 ? "" : "s"}.` : "Nothing was missing."}</p>
            {Object.keys(done.tables).length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {Object.entries(done.tables).map(([t, n]) => <li key={t}>{n.toLocaleString()} {TABLE[t] ?? t}</li>)}
              </ul>
            )}
            {done.skipped > 0 && <p className="mt-2 text-sm text-mute">{done.skipped} couldn&apos;t come back, usually because the account they belonged to has been deleted.</p>}
            <p className="mt-2 text-sm text-mute">Pieces deleted more than 30 days ago may have lost their photos.</p>
          </div>
        ) : (
          <>
            <p className="text-sm text-mute">
              This only adds back what&apos;s missing now, like a deleted piece or outfit. Nothing that exists now is changed or overwritten.
            </p>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Whose things">
              {([["one", "One person"], ["all", "Everyone"]] as const).map(([v, l]) => (
                <button key={v} role="radio" aria-checked={who === v} className="chip justify-center" aria-pressed={who === v} onClick={() => { setWho(v); setSure(false); }}>{l}</button>
              ))}
            </div>
            {who === "one" && (
              <label className="block">
                <span className="text-sm font-semibold">Their username</span>
                <input className="field mt-1" value={username} onChange={(e) => { setUsername(e.target.value); setSure(false); }} placeholder="@username…" autoCapitalize="none" autoCorrect="off" />
              </label>
            )}
            <ErrorNote>{error}</ErrorNote>
          </>
        )}
      </div>
    </Sheet>
  );
}
