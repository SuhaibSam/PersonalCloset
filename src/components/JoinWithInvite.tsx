"use client";

import { clearOfflineCopies } from "@/lib/offline";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { clearInvite, savedInvite } from "@/lib/invite";
import { supabase } from "@/lib/supabase";
import { ErrorNote, Wordmark } from "./ui";

/** Shown to people who signed up without an invite. HangTag is for friends: an invite lets you in. */
export function JoinWithInvite() {
  const { refresh } = useAuth();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tried = useRef(false);

  const redeem = useCallback(async (c: string) => {
    if (!c.trim()) return;
    setBusy(true); setError("");
    const { error } = await supabase().rpc("redeem_invite", { invite: c.trim() });
    setBusy(false);
    if (error) {
      clearInvite();
      return setError(/valid|used/i.test(error.message) ? "That invite code isn't valid, or it has already been used. Ask your friend for a new one." : error.message);
    }
    clearInvite();
    await refresh();
  }, [refresh]);

  // Came from an invite link: use it straight away.
  useEffect(() => {
    if (tried.current) return;
    tried.current = true;
    const c = savedInvite();
    if (c) { setCode(c); redeem(c); }
  }, [redeem]);

  return (
    <main className="mx-auto max-w-sm px-5 py-14">
      <Wordmark />
      <h1 className="mt-10 text-4xl font-extrabold">Enter your invite code</h1>
      <p className="mt-3 text-mute">HangTag is invite-only. Ask Suhaib for an invite link or code.</p>
      <form onSubmit={(e) => { e.preventDefault(); redeem(code); }} className="mt-8 space-y-4">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Invite code</span>
          <input className="field font-semibold uppercase tracking-widest" name="inviteCode" required value={code} maxLength={12} spellCheck={false} autoCapitalize="characters" autoCorrect="off"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} autoComplete="off" />
        </label>
        <ErrorNote>{error}</ErrorNote>
        <button className="btn btn-primary w-full !py-3" disabled={busy}>{busy ? "Checking…" : "Join"}</button>
      </form>
      <button className="btn btn-ghost mt-8" onClick={async () => { await clearOfflineCopies(); await supabase().auth.signOut(); }}>Log out</button>
    </main>
  );
}
