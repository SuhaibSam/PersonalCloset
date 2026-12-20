"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SetupNotice } from "@/components/SetupNotice";
import { GoogleButton, OrDivider } from "@/components/GoogleButton";
import { ErrorNote, Wordmark } from "@/components/ui";
import { SUPABASE_URL } from "@/lib/env";
import { isConfigured, supabase } from "@/lib/supabase";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [checkEmail, setCheckEmail] = useState(false);

  if (!isConfigured) return <SetupNotice />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const u = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(u)) return setError("Usernames use 3–24 lowercase letters, numbers or underscores.");
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    setBusy(true);
    const db = supabase();
    const { data: free, error: rpcErr } = await db.rpc("username_available", { name: u });
    // If the check itself fails, carry on: the database still enforces unique usernames.
    if (rpcErr) console.warn("username check failed", rpcErr);
    if (free === false) { setBusy(false); return setError(`@${u} is taken. Try another username.`); }
    const { data, error } = await db.auth.signUp({
      email,
      password,
      options: { data: { username: u, display_name: name.trim() }, emailRedirectTo: `${location.origin}/closet` },
    });
    setBusy(false);
    if (error) {
      return setError(/database error/i.test(error.message)
        ? "Supabase couldn't create your profile. Run the latest supabase/schema.sql in the SQL Editor, then try again."
        : /already registered/i.test(error.message)
          ? "That email already has an account. Log in instead."
          : /duplicate|unique/i.test(error.message)
            ? `@${u} is taken. Try another username.`
            : `${error.message} (server: ${SUPABASE_URL || "not set"})`);
    }
    if (data.session) router.replace("/closet");
    else setCheckEmail(true);
  }

  return (
    <main className="mx-auto max-w-sm px-5 py-14">
      <Link href="/" className="inline-block py-2.5" aria-label="HangTag home"><Wordmark /></Link>
      {checkEmail ? (
        <>
          <h1 className="mt-10 text-4xl font-extrabold">Check your email</h1>
          <p className="mt-4 text-mute">We sent a confirmation link to <b className="text-ink">{email}</b>. Open it on this device to finish setting up your closet.</p>
          <Link href="/login" className="btn btn-ghost mt-8">Back to log in</Link>
        </>
      ) : (
        <>
          <h1 className="mt-10 text-4xl font-extrabold">Start your closet</h1>
          <div className="mt-8"><GoogleButton onError={setError} /></div>
          <OrDivider />
          <form onSubmit={submit} className="space-y-4">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Your name</span>
              <input className="field" name="name" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Username</span>
              <div className="flex items-center gap-1">
                <span className="text-mute">@</span>
                <input className="field" name="username" required value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} autoComplete="username" spellCheck={false} autoCapitalize="none" autoCorrect="off" maxLength={24} />
              </div>
              <span className="mt-1 block text-xs text-mute">Friends find you by this.</span>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Email</span>
              <input className="field" type="email" name="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" spellCheck={false} autoCapitalize="none" />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Password</span>
              <input className="field" type="password" name="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} />
            </label>
            <ErrorNote>{error}</ErrorNote>
            <button className="btn btn-primary w-full !py-3" disabled={busy}>{busy ? "Creating account…" : "Create account"}</button>
            <div className="flex items-center justify-center gap-2 text-sm text-mute">
              <span>Already have one?</span>
              <Link href="/login" className="btn btn-ghost btn-sm">Log in</Link>
            </div>
          </form>
        </>
      )}
    </main>
  );
}
