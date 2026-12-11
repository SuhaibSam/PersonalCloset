"use client";

import { useCallback, useEffect, useState } from "react";
import { aiStatus, type SiteBudget } from "@/lib/ai";
import { supabase } from "@/lib/supabase";
import { DatePicker, Picker } from "./Picker";
import { ErrorNote, Panel, Spinner } from "./ui";
import { ask } from "./Ask";

// Me → AI budget (site owner only): the wallet (your Google AI Studio credits, as you enter them)
// or, before the first top-up, the monthly budget from Vercel; and how much each person may use.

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
  const [site, setSite] = useState<SiteBudget | null>(null);
  const [pool, setPool] = useState<{ spent: number; limit: number } | null>(null); // the shared pool (people with no limit, you)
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
    setPool(!status.personal && status.spent !== undefined && status.limit !== undefined ? { spent: status.spent, limit: status.limit } : null);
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
  // ── the wallet ──
  const [form, setForm] = useState<"topup" | "correct" | null>(null);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  async function wallet(body: Record<string, unknown>) {
    setBusy("wallet"); setError("");
    try {
      const { data: { session } } = await supabase().auth.getSession();
      const r = await fetch("/api/ai/wallet", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${session?.access_token ?? ""}` }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Couldn't save (${r.status}).`);
      setForm(null); setAmount(""); setDate("");
      await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  }
  const saveForm = () => {
    const n = Number(amount);
    if (!Number.isFinite(n) || n < 0 || (form === "topup" && n === 0)) { setError("Enter an amount in AED."); return; }
    wallet(form === "topup" ? { action: "topup", amount_aed: n, ...(date ? { date } : {}) } : { action: "correct", balance_aed: n });
  };

  async function setDefault(amountAed: number | null) {
    setBusy("default"); setError("");
    const { error: e } = await supabase().rpc("set_ai_default", { lim: amountAed === null ? null : amountAed / RATE });
    if (e) setError(e.message);
    await load(); setBusy(null);
  }

  if (!rows) return <Spinner label="Loading…" />;

  // what they can still use this month (with the wallet: their allowance plus what they saved)
  const avail = (r: Row, lim: number) => site?.people?.[r.user_id]?.available ?? Math.max(0, lim - r.spent_usd);
  const effective = (r: Row): number | null => (r.unlimited ? null : r.limit_usd !== null ? r.limit_usd : r.is_owner ? null : def);
  // how much of the monthly budget is promised to people with a limit
  const promised = rows.reduce((s, r) => s + (effective(r) ?? 0), 0);
  const capAed = site ? aed(site.limit) : null;
  const w = site?.wallet ?? null;
  const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const walletForm = form ? (
    <div className="mt-3 space-y-2 rounded-2xl bg-paper p-3">
      <p className="font-semibold">{form === "topup" ? "Add a top-up" : "Correct the balance"}</p>
      <p className="text-xs text-mute">{form === "topup"
        ? "The amount you added in Google AI Studio (Billing), in AED, and the day you added it."
        : "The balance Google AI Studio shows now, in AED. HangTag's count is a close estimate; this lines it up."}</p>
      <div className="flex items-center gap-2">
        <input className="field w-28 text-right tabular-nums" inputMode="decimal" value={amount} placeholder="0" autoFocus aria-label="Amount in AED"
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") saveForm(); }} />
        <span className="text-mute">AED</span>
        {form === "topup" && <DatePicker label="Day you added it" value={date} onChange={setDate} placeholder="Today" className="min-w-0 flex-1" />}
      </div>
      <div className="flex gap-2">
        <button className="btn btn-primary !py-2 text-sm" disabled={busy === "wallet" || !amount} onClick={saveForm}>{busy === "wallet" ? "Saving…" : "Save"}</button>
        <button className="btn btn-ghost !py-2 text-sm" onClick={() => setForm(null)}>Cancel</button>
      </div>
    </div>
  ) : site?.mode === "wallet" ? (
    <div className="mt-3 flex flex-wrap gap-2">
      <button className="btn btn-primary !py-2 text-sm" onClick={() => { setForm("topup"); setAmount(""); setDate(""); }}>Add a top-up</button>
      <button className="btn btn-ghost !py-2 text-sm" onClick={() => { setForm("correct"); setAmount(w ? fmt(aed(w.balance)) : ""); }}>Correct the balance</button>
    </div>
  ) : null;

  return (
    <div className="space-y-5">
      {keyProblem && <p className="rounded-2xl bg-rose-soft p-4 text-sm text-rose">AI usage isn&apos;t being counted, so these numbers read 0. {keyProblem}</p>}
      {site?.mode === "wallet" && w ? (
        <div className="rounded-2xl bg-chalk p-4 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-semibold">Wallet</span>
            <span className="text-xs text-mute">your Google AI Studio credit</span>
          </div>
          <p className="mt-1 font-display text-3xl font-bold tabular-nums">{fmt(aed(w.balance))} AED</p>
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-y-1 tabular-nums">
            <dt className="text-mute">Set aside for allowances</dt><dd className="text-right">− {fmt(aed(site.reserved ?? 0))} AED</dd>
            <dt className="font-semibold">Yours (no limit)</dt><dd className="text-right font-semibold">{fmt(aed(site.pool?.left ?? 0))} AED left</dd>
          </dl>
          <p className="mt-2 text-xs text-mute">
            {fmt(aed(site.spent))} AED used this month.{w.expired > 0.0005 ? ` ${fmt(aed(w.expired))} AED expired unused.` : ""}{" "}
            Allowances people don&apos;t use carry over for up to 12 months, and stay theirs.
          </p>
          {walletForm}
          <div className="mt-2">
            <Panel title="Top-ups" hint={`${w.entries.filter((e) => e.kind === "topup").length} added. Each lasts 12 months, oldest used first.`}>
              <ul className="divide-y divide-line/70">
                {[...w.entries].reverse().map((e) => (
                  <li key={e.id} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold tabular-nums">
                        {e.kind === "topup" ? `+ ${fmt(aed(e.amount_usd))} AED` : `Correction ${e.amount_usd >= 0 ? "+" : "−"} ${fmt(aed(Math.abs(e.amount_usd)))} AED`}
                      </span>
                      <span className="block text-xs text-mute">
                        {day(e.created_at)}{e.kind === "topup" ? (e.left > 0.0005
                          ? `. ${fmt(aed(e.left))} AED left, ${new Date(e.expires_at) > new Date() ? `expires ${day(e.expires_at)}` : "expired"}`
                          : ". All used") : ""}
                      </span>
                    </span>
                    <button className="shrink-0 text-xs font-medium text-mute hover:text-rose disabled:opacity-50" disabled={busy !== null}
                      onClick={async () => { if (await ask("Remove this entry? Only do this if it was added by mistake.", { yes: "Remove", danger: true })) wallet({ action: "remove", id: e.id }); }}>Remove</button>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      ) : site && capAed !== null && (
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
            <dt className="font-semibold">For people with no limit (you)</dt><dd className="text-right font-semibold">{fmt(Math.max(0, capAed - aed(promised)))} AED</dd>
          </dl>
          {pool && (
            <div className="mt-3 border-t border-line/70 pt-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-semibold">Yours</span>
                <span className="tabular-nums text-mute">{fmt(aed(pool.spent))} of {fmt(aed(pool.limit))} AED used</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
                <div className="h-full bg-cobalt" style={{ width: `${pool.limit > 0 ? Math.min(100, (pool.spent / pool.limit) * 100) : 100}%` }} />
              </div>
            </div>
          )}
          {promised > site.limit && <p className="mt-2 text-rose">The allowances add up to more than the monthly budget, so nothing is left for people with no limit (you included), and AI stops for everyone once the whole budget is used.</p>}
          <p className="mt-2 text-xs text-mute">The monthly budget is AI_MONTHLY_LIMIT_USD in Vercel. Switch to a wallet to match your Google AI Studio credit instead: enter what you top up, HangTag counts down from it, and unused allowances carry over.</p>
          {walletForm ?? (
            <button className="btn btn-ghost mt-3 !py-2 text-sm" onClick={() => { setForm("topup"); setAmount(""); setDate(""); }}>Switch to a wallet</button>
          )}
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
                  {fmt(aed(r.spent_usd))}{lim !== null ? ` of ${fmt(aed(r.spent_usd + avail(r, lim)))}` : ""} AED
                </span>
              </div>
              {lim !== null && (
                <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
                  <div className={`h-full ${avail(r, lim) <= 0.0005 ? "bg-rose" : "bg-ink"}`} style={{ width: `${Math.min(100, r.spent_usd + avail(r, lim) > 0 ? (r.spent_usd / (r.spent_usd + avail(r, lim))) * 100 : 100)}%` }} />
                </div>
              )}
              {lim !== null && (site?.people?.[r.user_id]?.carried ?? 0) > 0.0005 && (
                <p className="mb-2 text-xs text-mute">Includes {fmt(aed(site!.people![r.user_id].carried))} AED saved from earlier months.</p>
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
