"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { ErrorNote, Spinner } from "./ui";
import { ask } from "./Ask";

// Me → Photo storage (site owner only): move everyone's photos from Supabase to Cloudflare R2,
// then delete Supabase's old copies. Safe to stop and continue at any time.

type Status = {
  configured?: boolean; problem?: string; error?: string;
  total?: number; inCloud?: number; toCopy?: number; toClean?: number;
};

async function step(s: "status" | "copy" | "clean"): Promise<Status> {
  const { data: { session } } = await supabase().auth.getSession();
  const r = await fetch("/api/photos/move", {
    method: "POST", headers: { authorization: `Bearer ${session?.access_token ?? ""}`, "content-type": "application/json" }, body: JSON.stringify({ step: s }),
  });
  return r.json().catch(() => ({ error: `Request failed (${r.status})` }));
}

export function PhotoStorage() {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState<"" | "copy" | "clean">("");
  const [error, setError] = useState("");

  const load = useCallback(async () => setSt(await step("status")), []);
  useEffect(() => { load(); }, [load]);

  async function run(kind: "copy" | "clean") {
    if (kind === "clean" && !(await ask("Delete the old copies from Supabase? Every photo is safely in Cloudflare now, so this only frees up space.", { yes: "Delete old copies", danger: true }))) return;
    setBusy(kind); setError("");
    try {
      // a batch at a time, until there's nothing left (or something goes wrong)
      for (let i = 0; i < 500; i++) {
        const s = await step(kind);
        setSt(s);
        if (s.error || s.problem) { setError(s.error ?? s.problem ?? ""); break; }
        if (kind === "copy" ? !s.toCopy : !s.toClean) break;
      }
    } finally { setBusy(""); }
  }

  if (!st) return <Spinner label="Checking…" />;

  if (st.configured === false) {
    return (
      <div className="space-y-2 text-sm text-mute">
        <p>Photos are in Supabase Storage (1 GB free). Cloudflare R2 isn&apos;t set up yet.</p>
        <p>To set it up, add <b className="text-ink">R2_ACCOUNT_ID</b>, <b className="text-ink">R2_ACCESS_KEY_ID</b>, <b className="text-ink">R2_SECRET_ACCESS_KEY</b> and <b className="text-ink">R2_BUCKET</b> in Vercel and redeploy. Then come back here.</p>
      </div>
    );
  }
  if (st.problem || (st.error && st.total === undefined)) {
    return <div className="space-y-2 text-sm"><ErrorNote>{st.problem ?? st.error}</ErrorNote><button className="btn btn-ghost" onClick={load}>Check again</button></div>;
  }

  const total = st.total ?? 0, inCloud = st.inCloud ?? 0, toCopy = st.toCopy ?? 0, toClean = st.toClean ?? 0;
  const pct = total ? Math.round((inCloud / total) * 100) : 100;

  return (
    <div className="space-y-4 text-sm">
      {st.error && <ErrorNote>{st.error}</ErrorNote>}
      <div className="rounded-2xl bg-chalk p-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-semibold">In Cloudflare</span>
          <span className="tabular-nums text-mute">{inCloud} of {total} photos</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
          <div className="h-full bg-ink transition-[width]" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-mute">
          {total === 0
            ? "No photos found in anyone's closet yet. If there are clothes in the app, the server can't read them: check the message above, or tap Check again."
            : toCopy > 0
            ? `${toCopy} photo${toCopy === 1 ? "" : "s"} still in Supabase. Everything keeps working meanwhile: the app opens each photo from wherever it is.`
            : toClean > 0
              ? `Everything is in Cloudflare. ${toClean} old cop${toClean === 1 ? "y is" : "ies are"} still in Supabase, taking up space.`
              : "All photos are in Cloudflare. New photos go straight there."}
        </p>
      </div>

      {total === 0 && <button className="btn btn-ghost" onClick={load}>Check again</button>}
      {toCopy > 0 && (
        <button className="btn btn-primary w-full justify-center" disabled={busy !== ""} onClick={() => run("copy")}>
          {busy === "copy" ? `Moving… ${pct}%` : "Move photos to Cloudflare"}
        </button>
      )}
      {toCopy === 0 && toClean > 0 && (
        <button className="btn btn-ghost w-full justify-center" disabled={busy !== ""} onClick={() => run("clean")}>
          {busy === "clean" ? "Deleting old copies…" : "Delete the old copies from Supabase"}
        </button>
      )}
      {busy && <p className="text-xs text-mute">Keep this page open until it finishes. If it stops, tap the button again: it carries on where it left off.</p>}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
