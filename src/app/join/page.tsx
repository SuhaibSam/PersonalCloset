"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { LoadingScreen } from "@/components/LoadingScreen";
import { SetupNotice } from "@/components/SetupNotice";
import { Wordmark } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { saveInvite } from "@/lib/invite";
import { isConfigured, supabase } from "@/lib/supabase";

/** /join?code=ABCD1234 — an invite link from a friend. */
export default function JoinPage() {
  return <Suspense fallback={<LoadingScreen />}><Join /></Suspense>;
}

function Join() {
  const router = useRouter();
  const { ready, session } = useAuth();
  const [code, setCode] = useState("");
  const [from, setFrom] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const c = (new URLSearchParams(location.search).get("code") ?? "").trim().toUpperCase();
    setCode(c);
    if (!c || !isConfigured) { setFrom(null); return; }
    saveInvite(c);
    supabase().rpc("invite_info", { invite: c }).then(({ data }) => setFrom((data as string | null) ?? null));
  }, []);

  // Already signed in: the app uses the saved code as soon as it opens.
  useEffect(() => { if (ready && session && from !== undefined) router.replace("/closet"); }, [ready, session, from, router]);

  if (!isConfigured) return <SetupNotice />;
  if (!ready || session || from === undefined) return <LoadingScreen />;

  return (
    <main className="mx-auto max-w-sm px-5 py-14">
      <Link href="/"><Wordmark /></Link>
      {from ? (
        <>
          <h1 className="mt-10 text-4xl font-extrabold">{from} invited you to HangTag</h1>
          <p className="mt-4 text-mute">Keep your clothes in your pocket, plan outfits and share your closet with friends. You&apos;ll be friends with {from} as soon as you join.</p>
          <p className="mt-4 text-sm text-mute">Your invite code is <b className="tracking-widest text-ink">{code}</b>. If you open the confirmation email on another phone, enter it there.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className="btn btn-primary !px-6 !py-3">Create your account</Link>
            <Link href="/login" className="btn btn-ghost !py-3">I have an account</Link>
          </div>
        </>
      ) : (
        <>
          <h1 className="mt-10 text-4xl font-extrabold">This invite doesn&apos;t work</h1>
          <p className="mt-4 text-mute">{code ? "It has already been used or has run out (invites last 14 days)." : "The link is missing its code."} Ask your friend to send you a new one.</p>
          <Link href="/" className="btn btn-ghost mt-8">Go to HangTag</Link>
        </>
      )}
    </main>
  );
}
