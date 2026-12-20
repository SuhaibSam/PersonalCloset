"use client";

import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { ErrorNote, Wordmark } from "./ui";

/** Shown once to people who signed in with Google, so friends can find them by a username they chose. */
export function ChooseUsername() {
  const { profile, refresh } = useAuth();
  const [name, setName] = useState(profile?.display_name ?? "");
  const [username, setUsername] = useState(profile?.username?.startsWith("user_") ? "" : profile?.username ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const u = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(u)) return setError("Usernames use 3–24 lowercase letters, numbers or underscores.");
    setBusy(true); setError("");
    const { error } = await supabase().from("profiles")
      .update({ username: u, display_name: name.trim(), username_confirmed: true }).eq("id", profile!.id);
    setBusy(false);
    if (error) return setError(error.code === "23505" ? `@${u} is taken. Try another one.` : error.message);
    await refresh();
  }

  return (
    <main className="mx-auto max-w-sm px-5 py-14">
      <Wordmark />
      <h1 className="mt-10 text-4xl font-extrabold">Pick your username</h1>
      <p className="mt-3 text-mute">Friends find you by it. You can change it later under Me.</p>
      <form onSubmit={save} className="mt-8 space-y-4">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Your name</span>
          <input className="field" name="name" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Username</span>
          <div className="flex items-center gap-1">
            <span className="text-mute">@</span>
            <input className="field" name="username" required value={username} maxLength={24} spellCheck={false} autoCapitalize="none" autoCorrect="off"
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} autoComplete="username" />
          </div>
        </label>
        <ErrorNote>{error}</ErrorNote>
        <button className="btn btn-primary w-full !py-3" disabled={busy}>{busy ? "Saving…" : "Continue"}</button>
      </form>
    </main>
  );
}
