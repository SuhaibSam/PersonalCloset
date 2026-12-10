"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { ErrorNote, Spinner } from "./ui";

// Me → Health check (site owner only): tests the setup for real (database access, AI,
// photo storage, notifications) and lists anything that needs fixing.

type Check = { name: string; ok: boolean; detail: string; optional?: boolean };

export function HealthCheck() {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true); setError("");
    try {
      const { data: { session } } = await supabase().auth.getSession();
      const r = await fetch("/api/health", { headers: { authorization: `Bearer ${session?.access_token ?? ""}` }, cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Check failed (${r.status})`);
      setChecks(j.checks);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const problems = checks?.filter((c) => !c.ok && !c.optional).length ?? 0;

  return (
    <div className="space-y-3 text-sm">
      {checks && (
        <>
          <p className={`font-semibold ${problems ? "text-rose" : "text-[#1e6b3a]"}`}>
            {problems ? `${problems} thing${problems === 1 ? "" : "s"} to fix` : "Everything works"}
          </p>
          <ul className="divide-y divide-line/70">
            {checks.map((c) => (
              <li key={c.name} className="flex gap-3 py-2.5">
                <span aria-hidden="true" className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white ${c.ok ? "bg-[#1e6b3a]" : c.optional ? "bg-mute" : "bg-rose"}`}>{c.ok ? "✓" : "!"}</span>
                <span className="min-w-0">
                  <span className="block font-semibold">{c.name}{!c.ok && c.optional && <span className="font-normal text-mute"> (optional)</span>}</span>
                  <span className="block text-mute">{c.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <ErrorNote>{error}</ErrorNote>
      {busy ? <Spinner label="Checking…" /> : <button className="btn btn-ghost" onClick={run}>{checks ? "Check again" : "Run the check"}</button>}
    </div>
  );
}
