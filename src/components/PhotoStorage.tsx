"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { forgetAllUrls } from "@/lib/photos";
import { ErrorNote, Spinner } from "./ui";
import { ask } from "./Ask";

// Admin dashboard → Photo storage (site owner only): move everyone's photos from Supabase to Cloudflare R2,
// then delete Supabase's old copies. Safe to stop and continue at any time.

type Lost = { path: string; kind: string; piece: string; owner: string };
type Status = {
  configured?: boolean; problem?: string; error?: string;
  total?: number; inCloud?: number; toCopy?: number; toClean?: number;
  // check / forget
  checked?: number; toCheck?: number; finished?: boolean; repaired?: number; lost?: Lost[]; fixed?: number; missing?: number;
};

async function step(s: "status" | "copy" | "clean" | "check" | "forget", more: object = {}): Promise<Status> {
  const { data: { session } } = await supabase().auth.getSession();
  const r = await fetch("/api/photos/move", {
    method: "POST", headers: { authorization: `Bearer ${session?.access_token ?? ""}`, "content-type": "application/json" }, body: JSON.stringify({ step: s, ...more }),
  });
  return r.json().catch(() => ({ error: `Request failed (${r.status})` }));
}

export function PhotoStorage() {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState<"" | "copy" | "clean" | "check" | "forget">("");
  const [error, setError] = useState("");
  const [check, setCheck] = useState<Status | null>(null);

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
    } finally {
      setBusy("");
      forgetAllUrls(); // links made before the move point to the old copies
    }
  }

  async function verify(kind: "check" | "forget") {
    if (kind === "forget" && !(await ask("Point these pieces back at the photos they still have? A lost studio photo goes back to the plain cut-out, and you can make a new one from the piece's page.", { yes: "Fix the pieces" }))) return;
    const lostBefore = check?.lost ?? [];
    setBusy(kind); setError(""); setCheck(null);
    try {
      if (kind === "forget") {
        const s = await step("forget", { paths: lostBefore.map((l) => l.path) });
        if (s.error || s.problem) setError(s.error ?? s.problem ?? "");
        else { setCheck(s); setSt(s); if (s.repaired || s.fixed) forgetAllUrls(); }
        return;
      }
      // a few seconds at a time, carrying on where the last round stopped, so the count keeps moving
      const all: Lost[] = [];
      let repaired = 0;
      for (let from = 0, i = 0; i < 1000; i++) {
        const s = await step("check", { from });
        if (s.error || s.problem) { setError(s.error ?? s.problem ?? ""); break; }
        all.push(...(s.lost ?? []));
        repaired += s.repaired ?? 0;
        setSt(s);
        setCheck({ ...s, lost: all, repaired });
        if (s.finished || (s.checked ?? 0) <= from) break;
        from = s.checked ?? 0;
      }
      if (repaired) forgetAllUrls();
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
          {busy === "copy" ? `Moving… ${inCloud} of ${total}` : "Move photos to Cloudflare"}
        </button>
      )}
      {toCopy === 0 && toClean > 0 && (
        <button className="btn btn-ghost w-full justify-center" disabled={busy !== ""} onClick={() => run("clean")}>
          {busy === "clean" ? `Deleting old copies… ${toClean} left` : "Delete the old copies from Supabase"}
        </button>
      )}
      {toCopy === 0 && (
        <button className="btn btn-ghost w-full justify-center" disabled={busy !== ""} onClick={() => verify("check")}>
          {busy === "check" ? (check?.toCheck ? `Checking… ${check.checked} of ${check.toCheck}` : "Checking…") : "Check all photos"}
        </button>
      )}
      {check && (
        <div className="rounded-2xl bg-chalk p-4" role="status">
          {!check.finished && busy === "check" && (
            <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
              <div className="h-full rounded-full bg-ink transition-[width] duration-500" style={{ width: `${Math.max(4, ((check.checked ?? 0) / Math.max(1, check.toCheck ?? 1)) * 100)}%` }} />
            </div>
          )}
          {!check.finished && busy !== "check" && <p>Checked {check.checked} of {check.toCheck} photos. Tap Check all photos again to carry on.</p>}
          {check.finished && !check.lost?.length && (
            <p>All {check.toCheck} photos are safely in Cloudflare.{check.repaired ? ` ${check.repaired} that weren't there were copied back from Supabase.` : ""}{check.fixed ? ` ${check.fixed} piece${check.fixed === 1 ? " was" : "s were"} fixed.` : ""}</p>
          )}
          {!!check.lost?.length && (
            <>
              <p>{check.repaired ? `${check.repaired} photo${check.repaired === 1 ? " was" : "s were"} copied back from Supabase. ` : ""}These photos aren&apos;t in Cloudflare or Supabase any more, so they can&apos;t be brought back:</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {check.lost.map((l) => <li key={l.path}><b>{l.piece}</b>: {l.kind}{l.owner ? ` (${l.owner})` : ""}</li>)}
              </ul>
              {check.finished && check.fixed === undefined && (
                <button className="btn btn-primary mt-3" disabled={busy !== ""} onClick={() => verify("forget")}>{busy === "forget" ? "Fixing…" : "Fix the pieces"}</button>
              )}
              {check.fixed !== undefined && <p className="mt-2">Fixed {check.fixed} {check.fixed === 1 ? "piece" : "pieces"}. Open them to make a new studio photo.</p>}
            </>
          )}
        </div>
      )}
      {busy && (
        <>
          {/* something moving until there are numbers to show */}
          {(busy === "clean" || busy === "forget" || (busy === "check" && !check?.toCheck)) && (
            <div className="h-1 overflow-hidden rounded-full bg-chalk" aria-hidden="true"><div className="h-1 w-1/3 rounded-full bg-cobalt motion-safe:animate-[busy-slide_1.2s_ease-in-out_infinite]" /></div>
          )}
          <p className="text-xs text-mute">Keep this page open until it finishes. If it stops, tap the button again: it carries on where it left off.</p>
        </>
      )}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
