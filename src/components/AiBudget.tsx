"use client";

import { useCallback, useEffect, useState } from "react";
import { aiStatus } from "@/lib/ai";
import { supabase } from "@/lib/supabase";
import { Picker } from "./Picker";
import { ErrorNote, Spinner } from "./ui";

// Me → AI budget (site owner only): the monthly AI budget, and how much each person may use.

const RATE = 3.6725; // AED per USD
const aed = (usd: number) => usd * RATE;
// AED, rounded the way people say it (amounts set in AED come back from USD a hair off: 14.998 → 15)
const fmt = (n: number) => {
  if (Math.abs(n - Math.round(n)) < 0.15 || n >= 100) return String(Math.round(n));
  return n.toFixed(n < 10 ? 2 : 1).replace(/0+$/, "").replace(/\.$/, "");
};

type Row = { user_id: string; name: string; username: string; spent_usd: number; limit_usd: number | null; unlimited: boolean; is_owner: boolean };
type Choice = "default" | "none" | "custom";

export function AiBudget() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [def, setDef] = useState<number | null>(null);
  const [site, setSite] = useState<{ spent: number; limit: number } | null>(null);
  const [keyProblem, setKeyProblem] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = supabase();
    const [{ data, error: e1 }, { data: d }, status] = await Promise.all([
      db.rpc("ai_admin_overview"), db.rpc("ai_default_limit"), aiStatus(),
    ]);
    if (e1) { setError(e1.message.includes("function") ? "Run ai_limits.sql in Supabase first." : e1.message); setRows([]); return; }
    setRows(((data ?? []) as Row[]).map((r) => ({ ...r, spent_usd: Number(r.spent_usd), limit_usd: r.limit_usd === null ? null : Number(r.limit_usd) })));
    setDef(d === null || d === undefined ? null : Number(d));
    setSite(status.site ?? null);
    setKeyProblem(status.keyProblem ?? null);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function setPerson(uid: string, choice: Choice, amountAed?: number) {
    setBusy(uid); setError("");
    const lim = choice === "custom" ? (amountAed ?? 0) / RATE : null;
    const { error: e } = await supabase().rpc("set_ai_limit", { uid, lim, unl: choice === "none" });
    if (e) setError(e.message);
    await load(); setBusy(null);
  }
  async function setDefault(amountAed: number | null) {
    setBusy("default"); setError("");
    const { error: e } = await supabase().rpc("set_ai_default", { lim: amountAed === null ? null : amountAed / RATE });
    if (e) setError(e.message);
    await load(); setBusy(null);
  }

  if (!rows) return <Spinner label="Loading…" />;

  const effective = (r: Row): number | null => (r.unlimited ? null : r.limit_usd !== null ? r.limit_usd : r.is_owner ? null : def);
  // how much of the monthly budget is promised to people with a limit
  const promised = rows.reduce((s, r) => s + (effective(r) ?? 0), 0);
  const capAed = site ? aed(site.limit) : null;

  return (
    <div className="space-y-5">
      {keyProblem && <p className="rounded-2xl bg-rose-soft p-4 text-sm text-rose">AI usage isn&apos;t being counted, so these numbers read 0. {keyProblem}</p>}
      {site && capAed !== null && (
        <div className="rounded-2xl bg-chalk p-4 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-semibold">This month</span>
            <span className="tabular-nums text-mute">{fmt(aed(site.spent))} of {fmt(capAed)} AED used</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
            <div className="h-full bg-ink" style={{ width: `${Math.min(100, (site.spent / site.limit) * 100)}%` }} />
          </div>
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-y-1 tabular-nums">
            <dt className="text-mute">Monthly budget</dt><dd className="text-right">{fmt(capAed)} AED</dd>
            <dt className="text-mute">Set aside in limits below</dt><dd className="text-right">− {fmt(aed(promised))} AED</dd>
            <dt className="font-semibold">Left for people with no limit</dt><dd className="text-right font-semibold">{fmt(Math.max(0, capAed - aed(promised)))} AED</dd>
          </dl>
          {promised > site.limit && <p className="mt-2 text-rose">The limits add up to more than the monthly budget. When the budget runs out, AI stops for everyone.</p>}
          <p className="mt-2 text-xs text-mute">The monthly budget is AI_MONTHLY_LIMIT_USD in Vercel.</p>
        </div>
      )}

      <div>
        <p className="font-semibold">Everyone else</p>
        <p className="mb-2 text-sm text-mute">For people you haven&apos;t given their own limit.</p>
        <Allowance
          label="Limit for everyone else"
          value={def === null ? { choice: "none" } : { choice: "custom", amount: aed(def) }}
          choices={["none", "custom"]}
          busy={busy === "default"}
          onChange={(c, a) => setDefault(c === "custom" ? a ?? 0 : null)}
        />
      </div>

      <ul className="divide-y divide-line/70">
        {rows.map((r) => {
          const lim = effective(r);
          const choice: Choice = r.unlimited ? "none" : r.limit_usd !== null ? "custom" : "default";
          return (
            <li key={r.user_id} className="py-3">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate font-semibold">{r.name}{r.is_owner && <span className="font-normal text-mute"> (you)</span>}</span>
                <span className="shrink-0 text-sm tabular-nums text-mute">
                  {fmt(aed(r.spent_usd))}{lim !== null ? ` of ${fmt(aed(lim))}` : ""} AED
                </span>
              </div>
              {lim !== null && (
                <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
                  <div className={`h-full ${r.spent_usd >= lim ? "bg-rose" : "bg-ink"}`} style={{ width: `${Math.min(100, lim ? (r.spent_usd / lim) * 100 : 100)}%` }} />
                </div>
              )}
              <Allowance
                label={`Limit for ${r.name}`}
                value={choice === "custom" ? { choice, amount: aed(r.limit_usd!) } : { choice }}
                choices={["default", "none", "custom"]}
                defaultLabel={r.is_owner ? "No limit (you)" : def === null ? "Default (no limit)" : `Default (${fmt(aed(def))} AED)`}
                busy={busy === r.user_id}
                onChange={(c, a) => setPerson(r.user_id, c, a)}
              />
            </li>
          );
        })}
      </ul>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}

/** "Default / No limit / Amount" with an AED box for the amount (saved when you leave the box). */
function Allowance({ label, value, choices, defaultLabel = "Default", busy, onChange }: {
  label: string; value: { choice: Choice; amount?: number }; choices: Choice[]; defaultLabel?: string; busy: boolean;
  onChange: (c: Choice, amountAed?: number) => void;
}) {
  const [choice, setChoice] = useState<Choice>(value.choice);
  const [amount, setAmount] = useState(value.amount !== undefined ? fmt(value.amount) : "");
  useEffect(() => { setChoice(value.choice); setAmount(value.amount !== undefined ? fmt(value.amount) : ""); }, [value.choice, value.amount]);

  const names: Record<Choice, string> = { default: defaultLabel, none: "No limit", custom: "Amount" };
  const commit = () => { const n = Number(amount); if (Number.isFinite(n) && n >= 0) onChange("custom", n); };

  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <Picker label={label} value={choice} options={choices.map((c) => ({ value: c, label: names[c] }))}
          onChange={(v) => {
            const c = v as Choice; setChoice(c);
            if (c !== "custom") onChange(c);
            else if (amount) commit();
          }} />
      </div>
      {choice === "custom" && (
        <label className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          <input className="field w-20 text-right tabular-nums" inputMode="decimal" value={amount} placeholder="0" aria-label={`${label} in AED`}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
          <span className="text-sm text-mute">AED</span>
        </label>
      )}
      {busy && <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-ink" aria-label="Saving" />}
    </div>
  );
}
