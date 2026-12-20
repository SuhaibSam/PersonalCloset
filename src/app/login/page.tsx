"use client";

import { safePath } from "@/lib/safePath";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { SetupNotice } from "@/components/SetupNotice";
import { GoogleButton, OrDivider } from "@/components/GoogleButton";
import { ErrorNote, Wordmark } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { isConfigured, supabase } from "@/lib/supabase";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safePath(params.get("next"));
  const { session } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(params.get("error") ?? ""); // e.g. back from a cancelled Google sign-in in the app
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (session) router.replace(next);
  }, [session, router, next]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    const { error } = await supabase().auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) setError(error.message === "Invalid login credentials" ? "That email and password don't match." : error.message);
  }

  async function reset() {
    if (!email) return setError("Type your email first, then tap “Forgot password”.");
    const { error } = await supabase().auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/settings` });
    if (error) setError(error.message); else setSent(true);
  }

  return (
    <>
    {params.get("deleted") === "1" && (
      <p className="mt-6 rounded-xl bg-ok-soft px-4 py-3 text-sm text-ink" role="status">Your account and everything in it have been deleted. Thank you for using HangTag.</p>
    )}
    <div className="mt-8"><GoogleButton next={next} onError={setError} /></div>
    <OrDivider />
    <form onSubmit={submit} className="space-y-4">
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Email</span>
        <input className="field" type="email" name="email" autoComplete="email" spellCheck={false} autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Password</span>
        <input className="field" type="password" name="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <ErrorNote>{error}</ErrorNote>
      {sent && <p className="text-sm text-mute">Check your inbox for a link to reset your password.</p>}
      <button className="btn btn-primary w-full !py-3" disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
      <div className="flex justify-center">
        <button type="button" onClick={reset} className="btn btn-ghost btn-sm">Forgot password</button>
      </div>
      <div className="flex items-center justify-center gap-2 text-sm text-mute">
        <span>New here?</span>
        <Link href="/signup" className="btn btn-ghost btn-sm">Create an account</Link>
      </div>
    </form>
    </>
  );
}

export default function LoginPage() {
  if (!isConfigured) return <SetupNotice />;
  return (
    <main className="mx-auto max-w-sm px-5 py-14">
      <Link href="/" className="inline-block py-2.5" aria-label="HangTag home"><Wordmark /></Link>
      <h1 className="mt-10 text-4xl font-extrabold">Welcome back</h1>
      <Suspense><LoginForm /></Suspense>
    </main>
  );
}
