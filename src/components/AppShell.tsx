"use client";

import { updateWidget } from "@/lib/widget";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { aiStatus, setDefaultBody, setDefaultBuild } from "@/lib/ai";
import { useAuth } from "@/lib/auth";
import { isConfigured, supabase } from "@/lib/supabase";
import { bodyOf } from "@/lib/types";
import { ChooseUsername } from "./ChooseUsername";
import { JoinWithInvite } from "./JoinWithInvite";
import { installedAppVersion, latestRelease, newer, rememberAppVersion } from "@/lib/appVersion";
import { nativeAppVersion } from "@/lib/native";
import { startPush } from "@/lib/push";
import { LoadingScreen, useIntroDone } from "./LoadingScreen";
import { SetupNotice } from "./SetupNotice";
import { Guide, guideSeen } from "./Guide";
import { WhatsNew } from "./WhatsNew";
import { SpeedReporter } from "./SpeedReporter";
import { markUpdatesSeen } from "@/lib/whatsNew";
import { deviceInfo, installErrorReports, LAST_PAGE } from "@/lib/errorReports";
import { offlineCopiesFor } from "@/lib/offline";
import { Wordmark } from "./ui";

const NAV = [
  { href: "/closet", label: "Closet", icon: "M4 6h16M7 6v12M17 6v12M5 18h14" },
  { href: "/outfits", label: "Outfits", icon: "M8 4l4 2 4-2 3 4-3 2v10H8V10L5 8z", badge: "outfits" as const },
  { href: "/add", label: "Add", icon: "M12 5v14M5 12h14", primary: true },
  { href: "/friends", label: "Friends", icon: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7 0a2.5 2.5 0 1 0 0-5M3 19c0-3 3-5 6-5s6 2 6 5m2-5c2 0 4 1.5 4 4", badge: "friends" as const },
  { href: "/settings", label: "Me", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 8c0-3.5 3-6 7-6s7 2.5 7 6", badge: "me" as const },
];

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { ready, session, badges: counts, profile, refresh } = useAuth();
  const updateReady = useUpdateReady();
  const badges = { ...counts, me: updateReady ? 1 : 0 };
  const router = useRouter();
  const path = usePathname();
  const introDone = useIntroDone(); // let the opening animation finish on launch

  useEffect(() => { installErrorReports(); }, []); // problems on this phone go to the owner's dashboard

  // offline: say so, and keep the offline copies to the person signed in
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const check = () => setOffline(navigator.onLine === false);
    check();
    window.addEventListener("online", check); window.addEventListener("offline", check);
    return () => { window.removeEventListener("online", check); window.removeEventListener("offline", check); };
  }, []);
  const who = session?.user.id;
  useEffect(() => { if (who) offlineCopiesFor(who); }, [who]);

  // Get every tab ready in the background as soon as the app starts (during the opening
  // animation), so tapping one switches instantly instead of waiting for it to download.
  useEffect(() => {
    for (const href of [...NAV.map((n) => n.href), "/today", "/tryon", "/outfits/edit"]) router.prefetch(href);
  }, [router]);

  // The tab you tap lights up straight away, even before its page is ready.
  const [tapped, setTapped] = useState<string | null>(null);
  useEffect(() => { setTapped(null); }, [path]);
  useEffect(() => { // for feedback: where they were before they opened it
    if (path && !path.startsWith("/feedback") && !path.startsWith("/settings")) try { sessionStorage.setItem(LAST_PAGE, path); } catch { /* no storage */ }
  }, [path]);
  useEffect(() => { // never stay dimmed if a page couldn't open (e.g. offline)
    if (!tapped) return;
    const t = setTimeout(() => setTapped(null), 10_000);
    return () => clearTimeout(t);
  }, [tapped]);

  useEffect(() => { if (session) aiStatus(); }, [session]);
  useEffect(() => { rememberAppVersion(); }, []);
  // your time zone, so evening reminders come at 8 pm where you are (saved when it changes)
  // Checked when HangTag opens and every time it comes back to the front, so moving country
  // (or travelling) updates it by itself: the phone's time zone changes, and so does this.
  useEffect(() => {
    if (!session) return;
    const uid = session.user.id;
    const save = () => {
      // also when they were last here and on what (for the owner's dashboard), at most every 30 minutes
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const key = `hangtag-tz:${uid}`, seenKey = `hangtag-seen:${uid}`;
      try {
        if (localStorage.getItem(key) === tz && Date.now() - Number(localStorage.getItem(seenKey) ?? 0) < 30 * 60_000) return;
      } catch { /* no storage */ }
      const now = new Date().toISOString();
      supabase().from("user_prefs").upsert({ user_id: uid, tz, updated_at: now, last_seen: now, app: deviceInfo() })
        .then(async ({ error }) => {
          // before feedback_errors.sql is run there's no last_seen column: save the time zone alone
          if (error && /last_seen|app/.test(error.message)) ({ error } = await supabase().from("user_prefs").upsert({ user_id: uid, tz, updated_at: now }));
          if (!error) try { localStorage.setItem(key, tz); localStorage.setItem(seenKey, String(Date.now())); } catch { /* no storage */ }
        });
    };
    save();
    const again = () => { if (document.visibilityState === "visible") save(); };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [session]);

  // the home-screen widget: when HangTag opens, and whenever it comes back to the front
  useEffect(() => {
    if (!session) return;
    updateWidget(true);
    const again = () => { if (document.visibilityState === "visible") updateWidget(); };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [session]);
  // notifications (Android app): ask once, then a tap opens the right page
  useEffect(() => {
    if (session) startPush((url) => router.push(url), () => { refresh(); });
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps
  // service worker: lets other apps share photos to HangTag (Share → HangTag)
  useEffect(() => { if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {}); }, []);
  useEffect(() => { setDefaultBody(bodyOf(profile?.avatar)); }, [profile]);
  useEffect(() => {
    if (!profile?.id) return;
    supabase().rpc("body_shape", { uid: profile.id }).then(({ data }) => setDefaultBuild((data as { build?: string } | null)?.build));
  }, [profile?.id]);

  useEffect(() => {
    if (ready && isConfigured && !session) router.replace(`/login?next=${encodeURIComponent(path)}`);
  }, [ready, session, router, path]);

  if (!isConfigured) return <SetupNotice />;
  if (!ready || !session || !introDone) {
    return <LoadingScreen />;
  }

  if (profile && profile.approved === false) return <JoinWithInvite />;
  if (profile && profile.username_confirmed === false) return <ChooseUsername />;

  const here = (href: string) => path === href || path.startsWith(href + "/");
  const active = (href: string) => (tapped ? tapped === href : here(href));
  const tap = (href: string) => () => { if (!here(href)) setTapped(href); };
  const switching = tapped !== null && !here(tapped);
  // the welcome tour opens by itself for new members (joined in the last two weeks), once
  const isNew = Boolean(profile?.created_at && Date.now() - new Date(profile.created_at).getTime() < 14 * 86_400_000);

  return (
    <div className="min-h-dvh pb-24 md:pb-10">
      {/* keyboard users: jump past the header straight to the page (shows only when tabbed to) */}
      <a href="#main" className="sr-only z-[80] rounded-full bg-ink text-sm font-semibold text-on-ink focus:not-sr-only focus:fixed focus:px-4 focus:py-2 focus:left-3 focus:top-[calc(env(safe-area-inset-top,0px)+0.75rem)]">Skip to content</a>
      {/* the tour covers everything, so whoever sees it doesn't get "What's new" on top */}
      <Guide autoOpen={isNew} onDone={() => markUpdatesSeen(session.user.id)} />
      <WhatsNew uid={session.user.id} auto={!(isNew && !guideSeen())} owner={Boolean(profile?.can_invite)} />
      <SpeedReporter token={session.access_token} />
      <header className="sticky top-[env(safe-area-inset-top,0px)] z-30 border-b border-line/70 bg-chalk/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <Link href="/closet" aria-label="HangTag home"><Wordmark /></Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                onClick={tap(n.href)}
                className={`relative rounded-full px-3.5 py-1.5 text-sm font-medium ${n.primary ? "bg-ink text-on-ink hover:bg-cobalt" : active(n.href) ? "bg-paper shadow-[inset_0_0_0_1px_var(--color-line)]" : "text-mute hover:text-ink"}`}
              >
                {n.primary ? "+ Add clothes" : n.label}
                {n.badge && badges[n.badge] > 0 && (
                  <span className="ml-1.5 rounded-full bg-rose px-1.5 text-[11px] font-semibold text-on-ink">{n.badge === "me" ? "Update" : badges[n.badge]}</span>
                )}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      {offline && (
        <div className="sticky top-[calc(env(safe-area-inset-top,0px)+3.5rem)] z-20 bg-ink px-4 py-2 text-center text-sm text-on-ink" role="status">
          You&apos;re offline. You can look around; changes need the internet.
        </div>
      )}
      {switching && <div className="fixed inset-x-0 top-[env(safe-area-inset-top,0px)] z-40 h-0.5 animate-pulse bg-cobalt" aria-hidden="true" />}
      <main id="main" tabIndex={-1} className={`mx-auto max-w-6xl scroll-mt-20 px-4 pt-6 outline-none transition-opacity duration-150 ${switching ? "pointer-events-none opacity-40" : ""}`}>{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label="Main">
        <div className="mx-auto grid max-w-md grid-cols-5">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} onClick={tap(n.href)} className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] ${active(n.href) ? "text-ink" : "text-mute"}`}>
              {n.primary ? (
                <span className="-mt-5 grid h-12 w-12 place-items-center rounded-full bg-ink text-on-ink shadow-lg"><Icon d={n.icon} /></span>
              ) : (
                <Icon d={n.icon} />
              )}
              <span className={active(n.href) ? "font-semibold" : ""}>{n.label}</span>
              {n.badge && badges[n.badge] > 0 && (
                <span className="absolute right-[22%] top-1 h-2 w-2 rounded-full bg-rose" aria-label={n.badge === "me" ? "App update available" : `${badges[n.badge]} new`} />
              )}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}

/** True in the Android app when a newer version is on GitHub (the dot on Me). Checked hourly. */
function useUpdateReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      const v = (await nativeAppVersion().catch(() => null)) ?? installedAppVersion();
      if (!v) return;
      try {
        const r = await latestRelease();
        if (alive) setReady(Boolean(r.apk && newer(r.version, v)));
      } catch { /* offline or GitHub busy: try again later */ }
    };
    check();
    const t = setInterval(check, 3_600_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return ready;
}
