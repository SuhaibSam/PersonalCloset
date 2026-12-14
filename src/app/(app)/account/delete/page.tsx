"use client";

import { clearOfflineCopies } from "@/lib/offline";
import Link from "next/link";
import { useState } from "react";
import { ErrorNote, PageTitle } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";

// Me → Delete my account. Everything goes, for good, after typing DELETE.

const GONE = [
  "Your clothes, with every photo, cut-out and studio photo",
  "Your outfits, plans and what you wore when",
  "Fabric Studio designs and your measurements",
  "Friends and partner links, and anything they made for you",
  "Polls, votes, feedback and notifications",
  "The link to your Google Drive (backups already saved there stay in your Drive)",
];

export default function DeleteAccountPage() {
  const { profile } = useAuth();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = typed.trim().toUpperCase() === "DELETE";

  const remove = async () => {
    if (!ready || busy) return;
    setBusy(true); setError(null);
    try {
      const db = supabase();
      const { data } = await db.auth.getSession();
      const r = await fetch("/api/account", {
        method: "POST",
        headers: { authorization: `Bearer ${data.session?.access_token ?? ""}`, "content-type": "application/json" },
        body: JSON.stringify({ confirm: typed }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `That didn't work (${r.status}).`);
      try { localStorage.clear(); sessionStorage.clear(); } catch { /* no storage */ }
      await clearOfflineCopies();
      await db.auth.signOut().catch(() => undefined);
      location.replace("/login?deleted=1");
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  if (profile?.can_invite) {
    return (
      <div className="mx-auto max-w-xl">
        <PageTitle>Delete my account</PageTitle>
        <p className="rounded-2xl bg-paper p-4">You run HangTag, so your account can&apos;t be deleted from here. It would leave everyone else without an owner.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl">
      <PageTitle>Delete my account</PageTitle>
      <p className="-mt-2 text-mute">This removes your account and everything in it, for good. It can&apos;t be undone.</p>

      <section className="mt-5 rounded-2xl bg-paper p-4">
        <h2 className="font-semibold">What will be deleted</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
          {GONE.map((g) => <li key={g}>{g}</li>)}
        </ul>
        <div className="mt-4 rounded-xl bg-chalk p-3 text-sm">
          <p>Want to keep a copy? Download a backup first. You could restore it in a new account later.</p>
          <Link href="/settings#backup" className="btn btn-ghost btn-sm mt-2.5">Download a backup first</Link>
        </div>
      </section>

      <section className="mt-4 rounded-2xl bg-paper p-4">
        <label className="block">
          <span className="text-sm font-medium">Type DELETE to confirm</span>
          <input className="field mt-1.5" value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="DELETE" />
        </label>
        <ErrorNote>{error}</ErrorNote>
        <button className="btn btn-danger mt-4 w-full justify-center" disabled={!ready || busy} onClick={remove}>
          {busy ? "Deleting everything…" : "Delete my account forever"}
        </button>
        <Link href="/settings" className="btn btn-ghost mt-2 w-full justify-center">Keep my account</Link>
      </section>
    </div>
  );
}
