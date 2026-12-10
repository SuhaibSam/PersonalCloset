"use client";

import type { Session } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { isConfigured, supabase } from "./supabase";
import type { Profile } from "./types";

type Ctx = {
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  partner: Profile | null;
  badges: { friends: number; outfits: number };
  refresh: () => Promise<void>;
};

const AuthCtx = createContext<Ctx>({
  ready: false, session: null, profile: null, partner: null,
  badges: { friends: 0, outfits: 0 }, refresh: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(!isConfigured);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [partner, setPartner] = useState<Profile | null>(null);
  const [badges, setBadges] = useState({ friends: 0, outfits: 0 });

  const load = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null); setPartner(null); setBadges({ friends: 0, outfits: 0 });
      return;
    }
    const db = supabase();
    const uid = s.user.id;
    const [{ data: me }, { data: links }, { count: fr }, { count: sug }] = await Promise.all([
      db.from("profiles").select("*").eq("id", uid).maybeSingle(),
      db.from("partnerships").select("*").eq("status", "accepted"),
      db.from("friendships").select("id", { count: "exact", head: true }).eq("addressee_id", uid).eq("status", "pending"),
      db.from("outfits").select("id", { count: "exact", head: true }).eq("owner_id", uid).in("status", ["suggested", "idea"]),
    ]);
    const { count: pr } = await db.from("partnerships").select("id", { count: "exact", head: true }).eq("addressee_id", uid).eq("status", "pending");
    setProfile(me ?? null);
    const link = links?.[0];
    if (link) {
      const pid = link.requester_id === uid ? link.addressee_id : link.requester_id;
      const { data: p } = await db.from("profiles").select("*").eq("id", pid).maybeSingle();
      setPartner(p ?? null);
    } else setPartner(null);
    setBadges({ friends: (fr ?? 0) + (pr ?? 0), outfits: sug ?? 0 });
  }, []);

  useEffect(() => {
    if (!isConfigured) return;
    const db = supabase();
    db.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await load(data.session).catch(console.error);
      setReady(true);
    });
    const { data: sub } = db.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        // defer: don't call Supabase inside the auth callback
        setTimeout(() => load(s).catch(console.error), 0);
      }
    });
    // Signing in with Google can finish in a browser tab outside the installed app.
    // When the app comes back to the front, pick up a session that appeared meanwhile.
    let current: string | null = null;
    let last = Date.now();
    db.auth.getSession().then(({ data }) => { current = data.session?.access_token ?? null; });
    const recheck = async () => {
      if (document.visibilityState !== "visible") return;
      const { data } = await db.auth.getSession();
      const token = data.session?.access_token ?? null;
      const changed = token !== current;
      if (changed) {
        current = token;
        setSession(data.session);
      }
      // new requests may have come in meanwhile: refresh the badges (at most every 20 seconds,
      // as switching windows on a computer fires this a lot)
      if (!changed && Date.now() - last < 20_000) return;
      last = Date.now();
      await load(data.session).catch(console.error);
    };
    const tick = setInterval(() => { if (document.visibilityState === "visible") recheck(); }, 120_000);
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("focus", recheck);
    return () => {
      clearInterval(tick);
      sub.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("focus", recheck);
    };
  }, [load]);

  const refresh = useCallback(() => load(session), [load, session]);

  return <AuthCtx.Provider value={{ ready, session, profile, partner, badges, refresh }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
