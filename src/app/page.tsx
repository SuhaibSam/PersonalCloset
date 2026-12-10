"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { LoadingScreen } from "@/components/LoadingScreen";
import { SetupNotice } from "@/components/SetupNotice";
import { Wordmark } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { isConfigured } from "@/lib/supabase";

const RAIL = [
  { name: "Navy blazer", color: "#1e2850", rot: -7 },
  { name: "White sneakers", color: "#f5f5f2", rot: 5 },
  { name: "Olive cargo pants", color: "#6e6e37", rot: -3 },
  { name: "Black slip dress", color: "#141416", rot: 8 },
  { name: "Denim jacket", color: "#4b6991", rot: -5 },
];

export default function Home() {
  const { ready, session } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (ready && session) router.replace("/closet");
  }, [ready, session, router]);

  if (!isConfigured) return <SetupNotice />;
  // Logged-in people (and the installed app) see the hanger while we head to the closet.
  if (!ready || session) return <LoadingScreen />;

  return (
    <main className="mx-auto flex min-h-dvh max-w-6xl flex-col px-5">
      <header className="flex h-16 items-center justify-between">
        <Wordmark />
        <Link href="/login" className="btn btn-ghost !py-1.5">Log in</Link>
      </header>

      <section className="grid flex-1 items-center gap-12 py-10 md:grid-cols-[1.1fr_1fr]">
        <div>
          <h1 className="max-w-[14ch] text-5xl font-extrabold leading-[0.98] sm:text-7xl">Every piece you own, on one rail.</h1>
          <p className="mt-6 max-w-[46ch] text-lg text-mute">
            Take a photo of your clothes: one piece or a whole bed full. HangTag finds each item, cuts it out,
            straightens it and hangs it in your closet. Then plan outfits, share with friends, and dress each other.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className="btn btn-primary !px-6 !py-3 text-base">Create an account</Link>
            <Link href="/login" className="btn btn-ghost !px-6 !py-3 text-base">I have an account</Link>
          </div>
        </div>

        <div aria-hidden="true" className="relative">
          <div className="mx-2 h-2 rounded-full bg-gradient-to-b from-[#b9bdc7] to-[#8d93a1] shadow-[0_2px_3px_rgba(0,0,0,.15)]" />
          <div className="flex justify-around">
            {RAIL.map((t, i) => (
              <div key={t.name} className="swing flex flex-col items-center" style={{ ["--rot" as string]: `${t.rot}deg`, animationDelay: `${i * 90}ms` }}>
                <div className="w-px bg-manila-dark" style={{ height: `${40 + (i % 3) * 26}px` }} />
                <div className="tag-v">
                  <span className="h-3 w-3 rounded-full ring-1 ring-black/15 dark:ring-white/25" style={{ background: t.color }} />
                  <span className="whitespace-nowrap text-sm font-medium [writing-mode:vertical-rl]">{t.name}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="grid gap-8 border-t border-line py-10 sm:grid-cols-3">
        {[
          ["Many items, one photo", "Lay out a few pieces or snap an outfit you're wearing. Each one becomes its own item."],
          ["Your friends' closets", "Share your closet with friends and browse theirs. Hide anything you'd rather keep to yourself."],
          ["Dress each other", "Link with your partner, put together an outfit for them, and see what they pick for you."],
        ].map(([h, p]) => (
          <div key={h}>
            <h2 className="text-lg font-bold">{h}</h2>
            <p className="mt-1.5 text-mute">{p}</p>
          </div>
        ))}
      </section>

      <style>{`
        .swing { transform-origin: top center; animation: swing 1.6s cubic-bezier(.3,1.6,.5,1) both; }
        @keyframes swing { 0% { transform: rotate(calc(var(--rot) * 4)); } 100% { transform: rotate(var(--rot)); } }
      `}</style>
    </main>
  );
}
