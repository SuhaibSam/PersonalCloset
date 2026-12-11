"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isNativeApp, openInBrowser } from "@/lib/native";
import { ErrorNote } from "./ui";
import { ask } from "./Ask";

// Me → Back up and restore → Automatic backups: once a week, to a "HangTag backup" folder in
// the person's own Google Drive. Off until they turn it on.

type Status = {
  configured?: boolean; connected?: boolean; enabled?: boolean; email?: string | null;
  last_done_at?: string | null; last_error?: string | null; copied?: number;
  done?: boolean; total?: number; left?: number; error?: string;
};

async function call(method: "GET" | "POST", body?: object): Promise<Status & { url?: string }> {
  const { data: { session } } = await supabase().auth.getSession();
  const r = await fetch("/api/drive", {
    method, headers: { authorization: `Bearer ${session?.access_token ?? ""}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return r.json().catch(() => ({ error: `Request failed (${r.status})` }));
}

const when = (d: string) => new Date(d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

export function DriveBackup() {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState<"" | "connect" | "run" | "toggle" | "disconnect">("");
  const [progress, setProgress] = useState("");
  const [bar, setBar] = useState<number | null>(null); // 0–1, while backing up
  const [error, setError] = useState("");

  const load = useCallback(async () => setSt(await call("GET")), []);
  useEffect(() => { load(); }, [load]);
  // back from Google in the app (opened in Chrome): check again when HangTag comes back to the front
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [load]);

  async function connect() {
    setBusy("connect"); setError("");
    const r = await call("POST", { action: "connect", app: isNativeApp() });
    setBusy("");
    if (!r.url) return setError(r.error ?? "Couldn't start.");
    if (isNativeApp()) await openInBrowser(r.url); // Google doesn't allow signing in inside an app's web view
    else location.href = r.url;
  }

  async function runNow() {
    setBusy("run"); setError(""); setProgress("Looking for new photos…");
    try {
      for (let i = 0; i < 400; i++) {
        const r = await call("POST", { action: "run" });
        if (r.error) { setError(r.error); setSt(r); break; }
        setSt(r);
        if (r.done) { setProgress(""); break; }
        const copied = (r.total ?? 0) - (r.left ?? 0);
        setProgress(`Copied ${copied} of ${r.total} photos…`);
        setBar(r.total ? copied / r.total : 0);
      }
    } finally { setBusy(""); setProgress(""); setBar(null); }
  }

  async function toggle() {
    setBusy("toggle"); setError("");
    const r = await call("POST", { action: st?.enabled ? "pause" : "resume" });
    setBusy(""); if (r.error) setError(r.error); else setSt(r);
  }

  async function disconnect() {
    if (!(await ask("Stop backing up to Google Drive? The backups already in your Drive stay there.", { yes: "Disconnect", danger: true }))) return;
    setBusy("disconnect"); setError("");
    const r = await call("POST", { action: "disconnect" });
    setBusy(""); if (r.error) setError(r.error); else setSt(r);
  }

  if (!st || st.configured === false) return null; // not set up on this site

  return (
    <div className="mt-5 border-t border-line/70 pt-4">
      <h3 className="font-semibold">Automatic backups</h3>
      {!st.connected ? (
        <>
          <p className="mt-1 text-sm text-mute">Once a week, HangTag copies your clothes, outfits and designs to a “HangTag backup” folder in your own Google Drive. It can only see the files it makes there. Off until you turn it on.</p>
          <button className="btn btn-ghost mt-4" onClick={connect} disabled={busy !== ""}>{busy === "connect" ? "Opening Google…" : "Back up to Google Drive"}</button>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-mute">
            {st.enabled ? "Every week" : "Paused"}, to the “HangTag backup” folder in {st.email ?? "your Google Drive"}.{" "}
            {st.last_done_at ? `Last backup: ${when(st.last_done_at)}.` : st.enabled ? "The first backup hasn't finished yet." : ""}
          </p>
          {st.last_error && <div className="mt-2"><ErrorNote>{st.last_error}</ErrorNote></div>}
          {progress && (
            <>
              <p className="mt-3 text-sm" role="status">{progress} Keep HangTag open.</p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-chalk" aria-hidden="true">
                {bar === null
                  ? <div className="h-2 w-1/3 rounded-full bg-cobalt motion-safe:animate-[busy-slide_1.2s_ease-in-out_infinite]" />
                  : <div className="h-2 rounded-full bg-cobalt transition-[width] duration-500" style={{ width: `${Math.max(4, bar * 100)}%` }} />}
              </div>
            </>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {st.enabled && <button className="btn btn-primary" onClick={runNow} disabled={busy !== ""}>{busy === "run" ? "Backing up…" : "Back up now"}</button>}
            {!st.enabled && /connect it again|Connect Google Drive again/i.test(st.last_error ?? "")
              ? <button className="btn btn-primary" onClick={connect} disabled={busy !== ""}>Connect again</button>
              : <button className="btn btn-ghost" onClick={toggle} disabled={busy !== ""}>{st.enabled ? "Pause" : "Turn back on"}</button>}
            <button className="btn btn-danger" onClick={disconnect} disabled={busy !== ""}>Disconnect</button>
          </div>
        </>
      )}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
