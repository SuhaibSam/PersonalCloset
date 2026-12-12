"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { inviteLink } from "@/lib/invite";
import { supabase } from "@/lib/supabase";
import { ErrorNote } from "./ui";
import { tell } from "./Ask";

type Invite = { code: string; created_at: string; expires_at: string; used_by: string | null; used_at: string | null };

/** Admin dashboard → People → Invite a friend: single-use invite links (valid 14 days). */
/** `bare`: no card or heading (when shown inside a collapsible row on Me). */
export function InviteFriends({ bare = false }: { bare?: boolean } = {}) {
  const { profile } = useAuth();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    const db = supabase();
    const { data, error } = await db.from("invites").select("*").order("created_at", { ascending: false }).limit(20);
    if (error) return setError(/invites/.test(error.message) ? "Run the latest supabase/schema.sql to turn on invites." : error.message);
    const list = (data ?? []) as Invite[];
    setInvites(list);
    const used = list.map((i) => i.used_by).filter(Boolean) as string[];
    if (used.length) {
      const { data: ps } = await db.from("profiles").select("id, display_name, username").in("id", used);
      setNames(Object.fromEntries((ps ?? []).map((p) => [p.id, p.display_name || `@${p.username}`])));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function create() {
    setBusy(true); setError("");
    const { data, error } = await supabase().from("invites").insert({ created_by: profile!.id }).select("code").single();
    setBusy(false);
    if (error) return setError(error.message);
    await load();
    share(data.code);
  }

  async function share(code: string) {
    const url = inviteLink(code);
    const text = `Join me on HangTag, our closet app. Your invite code is ${code}.`;
    try {
      if (navigator.share) { await navigator.share({ title: "HangTag invite", text, url }); return; }
    } catch { return; /* closed the share sheet */ }
    await navigator.clipboard?.writeText(`${text} ${url}`).catch(() => {});
    setCopied(code);
    setTimeout(() => setCopied(""), 2500);
  }

  async function cancel(code: string) {
    const { error } = await supabase().from("invites").delete().eq("code", code);
    if (error) await tell(`Couldn't cancel the invite: ${error.message}`);
    load();
  }

  const now = Date.now();
  const open = invites.filter((i) => !i.used_by && new Date(i.expires_at).getTime() > now);
  const used = invites.filter((i) => i.used_by);

  return (
    <section className={bare ? "" : "mt-5 rounded-2xl bg-paper p-5"}>
      {!bare && <h2 className="text-lg font-bold">Invite a friend</h2>}
      <p className="mt-1 text-sm text-mute">HangTag is invite-only, and only you can invite people. Each link lets one person join, and you&apos;ll be friends straight away. Links last 14 days.</p>
      <button className="btn btn-primary mt-4" onClick={create} disabled={busy}>{busy ? "Making a link…" : "Create invite link"}</button>
      <ErrorNote>{error}</ErrorNote>

      {open.length > 0 && (
        <ul className="mt-4 divide-y divide-line">
          {open.map((i) => (
            <li key={i.code} className="flex flex-wrap items-center gap-2 py-2.5">
              <span className="font-semibold tracking-widest">{i.code}</span>
              <span className="text-sm text-mute">until {new Date(i.expires_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
              <span className="ml-auto flex gap-2">
                <button className="chip" onClick={() => share(i.code)}>{copied === i.code ? "Copied" : "Share"}</button>
                <button className="chip" onClick={() => cancel(i.code)}>Cancel</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {used.length > 0 && (
        <p className="mt-3 text-sm text-mute">Joined with your invites: {used.map((i) => names[i.used_by!] ?? "a friend").join(", ")}.</p>
      )}
    </section>
  );
}
