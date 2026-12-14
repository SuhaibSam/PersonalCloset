"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { isNativeApp } from "@/lib/native";
import { LATEST, markUpdatesSeen, OPEN_WHATS_NEW, seenUpdate, UPDATES, type NewArt, type NewThing } from "@/lib/whatsNew";
import { ArtBackup, ArtEvents, COBALT, INK, LINE, MANILA, MANILA_D, MUTE, ROSE, Tee, Tour, Trousers, type TourStep } from "./Guide";

/**
 * "What's new in HangTag": an illustrated tour of what an update added, like the welcome tour.
 * Opens by itself once after an update (for anyone who hasn't seen it), and from Me → What's new
 * any time. New members get the welcome tour instead (it covers everything).
 */
export function WhatsNew({ uid, auto, owner = false }: { uid: string; auto: boolean; owner?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<"auto" | "all" | null>(null);

  useEffect(() => {
    if (!auto || seenUpdate(uid) === LATEST.id) return;
    // an update with nothing for them (only owner things): nothing to show
    if (!pick(seenUpdate(uid), "auto").flatMap((u) => u.things).some((t) => owner || !t.owner)) { markUpdatesSeen(uid); return; }
    // a moment after the app has opened, so it doesn't land on top of the first screen's loading
    const t = setTimeout(() => setOpen("auto"), 900);
    return () => clearTimeout(t);
  }, [auto, uid, owner]);
  useEffect(() => {
    const show = () => setOpen("all");
    window.addEventListener(OPEN_WHATS_NEW, show);
    return () => window.removeEventListener(OPEN_WHATS_NEW, show);
  }, []);

  const close = useCallback(() => { markUpdatesSeen(uid); setOpen(null); }, [uid]);
  if (!open) return null;

  // after an update: every update they haven't seen yet (usually just the newest)
  const updates = pick(seenUpdate(uid), open).filter((u) => u.things.some((t) => owner || !t.owner));
  const things = updates.flatMap((u) => u.things).filter((t) => owner || !t.owner);
  if (!things.length) return null;
  const native = isNativeApp();
  const go = (href: string) => { close(); router.push(href); };

  // new features and fixes are told apart: an update with only fixes is "Fixed in HangTag"
  const fixes = things.filter((t) => t.fix).length, news = things.length - fixes;
  const count = (n: number, one: string, many: string) => (n === 1 ? `one ${one}` : `${n} ${many}`);
  const summary = [news && count(news, "new thing", "new things"), fixes && count(fixes, "fix", "fixes")].filter(Boolean).join(" and ");
  const steps: TourStep[] = [
    {
      title: news ? (fixes ? "What's new and fixed" : "What's new in HangTag") : "Fixed in HangTag",
      body: `${updates[0].date}: ${summary}. Here's a quick look${things.length > 1 ? " at each one" : ""}.`,
      art: news ? ArtNew : ArtFixed,
    },
    ...things.map((t): TourStep => ({
      title: t.title,
      body: t.body,
      art: ART[t.art],
      extra: <Extra t={t} native={native} onGo={go} />,
    })),
  ];

  return (
    <Tour
      steps={steps}
      onClose={close}
      firstNext="Show me"
      finish={<button className="btn btn-primary w-full justify-center" onClick={close}>Got it</button>}
    />
  );
}

/** The updates to show: after an update, the ones not seen yet (never seen any: the last few);
 *  from Me, the last two, so a small update doesn't hide the big one before it. */
function pick(seen: string | null, open: "auto" | "all") {
  if (open === "all") return UPDATES.slice(0, 2);
  const upTo = seen ? UPDATES.findIndex((u) => u.id === seen) : -1;
  return upTo > 0 ? UPDATES.slice(0, upTo) : upTo === -1 ? UPDATES.slice(0, 3) : [LATEST];
}

function Extra({ t, native, onGo }: { t: NewThing; native: boolean; onGo: (href: string) => void }) {
  if (!t.go && !t.fix && !(t.android && !native)) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {t.fix && <span className="rounded-full bg-ok-soft px-2.5 py-1 text-xs font-semibold text-ink">Fixed</span>}
      {t.go && <button className="btn btn-ghost btn-sm" onClick={() => onGo(t.go!.href)}>{t.go.label ?? "Open it"}</button>}
      {t.android && !native && <span className="rounded-full bg-info-soft px-2.5 py-1 text-xs font-medium text-ink">In the Android app</span>}
    </div>
  );
}

// ── Pictures (drawn, like the welcome tour's) ─────────────────────────────────────────────

const ART: Record<NewArt, () => React.ReactElement> = {
  clearout: ArtClearOut,
  laundry: ArtWash,
  people: () => <ArtEvents reminder={false} />,
  reminder: ArtReminder,
  backup: ArtBackup,
  widget: ArtWidget,
  looks: ArtLooks,
  feedback: ArtFeedback,
  dashboard: ArtDashboard,
  measure: ArtMeasure,
  poll: ArtPoll,
  offline: ArtOffline,
  account: ArtAccount,
  limits: ArtLimits,
  fields: ArtFields,
};

function ArtFields() {
  const chip = (x: number, y: number, t: string) => (
    <g transform={`translate(${x} ${y})`}><rect x="-42" y="-12" width="84" height="24" rx="12" fill="#fff" stroke={LINE} /><text y="4" textAnchor="middle" fontSize="10" fontWeight="600" fill={INK}>{t}</text></g>
  );
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* a watch */}
      <g transform="translate(56 92)">
        <rect x="-11" y="-48" width="22" height="96" rx="6" fill="#3b4a6b" />
        <circle r="26" fill="#fff" stroke={INK} strokeWidth="4" />
        <path d="M0 0 V-14 M0 0 L10 6" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
      </g>
      {chip(56, 176, "Case size")}
      {/* a shoe */}
      <g transform="translate(150 100)">
        <path d="M-40 18 C-40 -6 -30 -22 -18 -22 C-10 -22 -6 -10 6 -6 C22 0 40 4 40 18 Z" fill={ROSE} />
        <rect x="-42" y="16" width="84" height="8" rx="4" fill={INK} />
      </g>
      {chip(150, 176, "Shoe size")}
      {/* a hijab */}
      <g transform="translate(244 96)">
        <path d="M0 -40 C-20 -40 -26 -22 -26 -6 C-26 6 -34 14 -38 24 Q0 40 38 24 C34 14 26 6 26 -6 C26 -22 20 -40 0 -40 Z" fill="#9dbbe8" />
        <ellipse cx="0" cy="-10" rx="11" ry="15" fill="#fff" />
      </g>
      {chip(244, 176, "Fabric")}
      <path d="M20 214 H280" stroke={LINE} strokeDasharray="4 6" />
    </svg>
  );
}

function ArtPoll() {
  const card = (x: number, fill: string, votes: number, win: boolean) => (
    <g transform={`translate(${x} 26)`}>
      <rect width="104" height="176" rx="14" fill="#fff" stroke={win ? COBALT : LINE} strokeWidth={win ? 3 : 1.5} />
      <g transform="translate(52 62)"><Tee x={0} y={0} s={0.8} fill={fill} /></g>
      <g transform="translate(52 108)"><Trousers x={0} y={0} s={0.6} fill="#3b4a6b" /></g>
      <rect x="12" y="148" width="80" height="8" rx="4" fill="#eef0f4" />
      <rect x="12" y="148" width={votes * 20} height="8" rx="4" fill={COBALT} />
      <text x="12" y="170" fontSize="10" fill={MUTE}>{votes} vote{votes === 1 ? "" : "s"}</text>
      {win && <g transform="translate(86 4)"><circle r="13" fill={COBALT} /><path d="M-5 0 l3.5 3.5 l6.5 -7" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></g>}
    </g>
  );
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {card(32, ROSE, 1, false)}{card(164, COBALT, 4, true)}
      <g transform="translate(150 222)"><rect x="-70" y="-14" width="140" height="24" rx="12" fill={INK} /><text y="3" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#fff">Which one for tonight?</text></g>
    </svg>
  );
}

function ArtOffline() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <rect x="86" y="14" width="128" height="214" rx="20" fill="#fff" stroke={INK} strokeWidth="3" />
      <rect x="96" y="40" width="108" height="20" rx="6" fill={INK} />
      <text x="150" y="54" textAnchor="middle" fontSize="8.5" fill="#fff">You're offline</text>
      {[0, 1, 2, 3].map((k) => (
        <g key={k} transform={`translate(${104 + (k % 2) * 50} ${70 + Math.floor(k / 2) * 66})`}>
          <rect width="42" height="58" rx="8" fill="#f1ede6" />
          <Tee x={21} y={29} s={0.5} fill={[COBALT, ROSE, "#c9b48a", "#3b4a6b"][k]} />
        </g>
      ))}
      {/* no signal */}
      <g transform="translate(244 58)">
        <path d="M-22 -2 a32 32 0 0 1 44 0 M-14 8 a20 20 0 0 1 28 0" fill="none" stroke={MUTE} strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="0" cy="17" r="3.5" fill={MUTE} />
        <path d="M-24 -16 L24 26" stroke={ROSE} strokeWidth="3.5" strokeLinecap="round" />
      </g>
    </svg>
  );
}

function ArtAccount() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <rect x="40" y="52" width="160" height="110" rx="16" fill="#fff" stroke={LINE} strokeWidth="1.5" />
      <circle cx="76" cy="90" r="18" fill="#dbe7fb" /><text x="76" y="95" textAnchor="middle" fontSize="13" fontWeight="700" fill={COBALT}>S</text>
      <rect x="104" y="80" width="76" height="8" rx="4" fill={INK} opacity=".8" /><rect x="104" y="95" width="52" height="7" rx="3.5" fill={LINE} />
      <rect x="58" y="124" width="124" height="22" rx="11" fill="#fff" stroke="#b4342d" /><text x="120" y="139" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#b4342d">Delete my account</text>
      {/* a bin */}
      <g transform="translate(232 150)">
        <rect x="-22" y="-30" width="44" height="54" rx="6" fill="#fff" stroke={INK} strokeWidth="3" />
        <path d="M-28 -36 H28 M-8 -36 v-6 h16 v6" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M-9 -18 v32 M0 -18 v32 M9 -18 v32" stroke={MUTE} strokeWidth="2.2" strokeLinecap="round" />
      </g>
    </svg>
  );
}

function ArtLimits() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <rect x="26" y="26" width="248" height="128" rx="14" fill="#fff" stroke={LINE} />
      {[["Database", 0.22, COBALT], ["File storage", 0.48, COBALT], ["Photo storage", 0.84, MANILA_D]].map(([t, v, c], k) => (
        <g key={String(t)} transform={`translate(42 ${48 + k * 36})`}>
          <text x="0" y="0" fontSize="10" fontWeight="600" fill={INK}>{t}</text>
          <text x="216" y="0" textAnchor="end" fontSize="9.5" fill={MUTE}>{Math.round(Number(v) * 100)}%</text>
          <rect x="0" y="7" width="216" height="9" rx="4.5" fill="#eef0f4" />
          <rect x="0" y="7" width={216 * Number(v)} height="9" rx="4.5" fill={String(c)} />
        </g>
      ))}
      <g transform="translate(150 192)">
        <rect x="-86" y="-20" width="172" height="40" rx="20" fill="#e6f4ea" />
        <circle cx="-62" cy="0" r="11" fill="#1e6b3a" /><path d="M-67 0 l3.5 3.5 l6.5 -7" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <text x="-44" y="4" fontSize="11" fontWeight="700" fill="#1e6b3a">Checks passed</text>
      </g>
    </svg>
  );
}

function ArtMeasure() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* a tailor's tape */}
      <g transform="translate(20 34) rotate(-8)">
        <rect width="262" height="34" rx="4" fill={MANILA} stroke={MANILA_D} strokeWidth="1.5" />
        {Array.from({ length: 26 }, (_, k) => (
          <line key={k} x1={10 + k * 10} y1="0" x2={10 + k * 10} y2={k % 5 === 0 ? 16 : 9} stroke={INK} strokeWidth={k % 5 === 0 ? 1.6 : 1} />
        ))}
        {[0, 5, 10, 15, 20].map((n, k) => <text key={n} x={10 + k * 50} y="29" textAnchor="middle" fontSize="9" fontWeight="600" fill={INK}>{30 + n / 5}</text>)}
      </g>
      {/* the numbers, as typed */}
      {[["Bust", "36 in"], ["Waist", "25 in"], ["Height", "5 ft 1 in"]].map(([k, v], i) => (
        <g key={k} transform={`translate(54 ${104 + i * 40})`}>
          <rect width="192" height="32" rx="10" fill="#fff" stroke={LINE} />
          <text x="14" y="21" fontSize="11" fill={MUTE}>{k}</text>
          <text x="178" y="21" textAnchor="end" fontSize="13" fontWeight="700" fill={INK}>{v}</text>
        </g>
      ))}
    </svg>
  );
}

function ArtFeedback() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <rect x="44" y="14" width="132" height="216" rx="20" fill="#fff" stroke={INK} strokeWidth="3" />
      {/* their message, with a screenshot */}
      <g transform="translate(60 40)">
        <rect width="100" height="64" rx="12" fill="#f1ede6" />
        <rect x="10" y="12" width="70" height="7" rx="3.5" fill={MUTE} opacity=".45" />
        <rect x="10" y="25" width="56" height="7" rx="3.5" fill={MUTE} opacity=".45" />
        <rect x="10" y="38" width="28" height="18" rx="4" fill="#dfe6f5" stroke={LINE} />
        <Tee x={24} y={47} s={0.28} fill={COBALT} />
      </g>
      <g transform="translate(60 118)">
        <rect width="100" height="22" rx="11" fill={INK} /><text x="50" y="15" textAnchor="middle" fontSize="10" fontWeight="600" fill="#fff">Send feedback</text>
      </g>
      {/* the reply, as a notification */}
      <g transform="translate(120 150)"><g className="motion-safe:animate-[guide-in_600ms_ease-out]">
        <rect width="150" height="60" rx="14" fill={INK} />
        <rect x="12" y="12" width="16" height="16" rx="5" fill={MANILA} stroke={MANILA_D} />
        <text x="36" y="24" fontSize="10.5" fontWeight="700" fill="#fff">HangTag replied</text>
        <text x="12" y="45" fontSize="9.5" fill="rgba(255,255,255,.75)">Fixed it, thanks for telling us!</text>
      </g></g>
    </svg>
  );
}

function ArtDashboard() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {[["5", "People"], ["212", "Clothes"], ["18 AED", "AI"]].map(([v, l], k) => (
        <g key={l} transform={`translate(${24 + k * 86} 24)`}>
          <rect width="78" height="58" rx="12" fill="#fff" stroke={LINE} />
          <text x="12" y="28" fontFamily="var(--font-display)" fontWeight="800" fontSize="17" fill={INK}>{v}</text>
          <text x="12" y="45" fontSize="9.5" fill={MUTE}>{l}</text>
        </g>
      ))}
      <g transform="translate(24 96)">
        <rect width="250" height="120" rx="14" fill="#fff" stroke={LINE} />
        <text x="14" y="24" fontSize="11" fontWeight="700" fill={INK}>Needs a look</text>
        {[["2 new feedback messages", ROSE], ["1 open problem", MANILA_D], ["Sara: backup done", "#1e6b3a"]].map(([t, c], k) => (
          <g key={t} transform={`translate(14 ${42 + k * 25})`}>
            <circle cx="5" cy="0" r="5" fill={c} />
            <text x="18" y="4" fontSize="10" fill={INK}>{t}</text>
            <rect x="182" y="-9" width="40" height="18" rx="9" fill="#fff" stroke={LINE} />
            <text x="202" y="4" textAnchor="middle" fontSize="8.5" fontWeight="600" fill={INK}>Look</text>
          </g>
        ))}
      </g>
    </svg>
  );
}

function ArtFixed() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <path d="M40 44 Q150 70 260 44" fill="none" stroke={MANILA_D} strokeWidth="1.5" />
      <g className="motion-safe:animate-[guide-swing_3.2s_ease-in-out_infinite]" style={{ transformOrigin: "150px 58px" }}>
        <line x1="150" y1="58" x2="150" y2="86" stroke={MANILA_D} strokeWidth="1.5" />
        <path d="M150 80 L196 116 V196 a6 6 0 0 1 -6 6 H110 a6 6 0 0 1 -6 -6 V116 Z" fill={MANILA} stroke={MANILA_D} strokeWidth="2" strokeLinejoin="round" />
        <circle cx="150" cy="110" r="7" fill="#fff" stroke={MANILA_D} strokeWidth="2" />
        <text x="150" y="160" textAnchor="middle" fontFamily="var(--font-display)" fontWeight="800" fontSize="24" fill={INK}>Fixed</text>
        <text x="150" y="180" textAnchor="middle" fontSize="10.5" fill={MUTE}>in HangTag</text>
      </g>
      {/* a needle and thread: mended */}
      <g transform="translate(222 132) rotate(35)">
        <rect x="-3" y="-46" width="6" height="70" rx="3" fill="#c3c7d1" />
        <ellipse cx="0" cy="-38" rx="1.6" ry="5" fill="#fff" />
      </g>
      <path d="M208 98 C 240 80, 262 120, 236 140 S 214 190, 248 204" fill="none" stroke={ROSE} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M58 150 l6 6 l12 -14" fill="none" stroke="#1e6b3a" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ArtNew() {
  const spark = (x: number, y: number, r: number) => (
    <path d={`M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r} Z`} fill={MANILA_D} />
  );
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <path d="M40 44 Q150 70 260 44" fill="none" stroke={MANILA_D} strokeWidth="1.5" />
      <g className="motion-safe:animate-[guide-swing_3.2s_ease-in-out_infinite]" style={{ transformOrigin: "150px 58px" }}>
        <line x1="150" y1="58" x2="150" y2="86" stroke={MANILA_D} strokeWidth="1.5" />
        <path d="M150 80 L196 116 V196 a6 6 0 0 1 -6 6 H110 a6 6 0 0 1 -6 -6 V116 Z" fill={MANILA} stroke={MANILA_D} strokeWidth="2" strokeLinejoin="round" />
        <circle cx="150" cy="110" r="7" fill="#fff" stroke={MANILA_D} strokeWidth="2" />
        <text x="150" y="162" textAnchor="middle" fontFamily="var(--font-display)" fontWeight="800" fontSize="28" fill={INK}>New</text>
        <text x="150" y="182" textAnchor="middle" fontSize="10.5" fill={MUTE}>in HangTag</text>
      </g>
      {spark(70, 96, 12)}{spark(92, 150, 7)}{spark(232, 110, 10)}{spark(214, 170, 6)}
    </svg>
  );
}

function ArtClearOut() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* a rail of clothes, one picked out */}
      <line x1="24" y1="40" x2="276" y2="40" stroke={INK} strokeWidth="3" strokeLinecap="round" />
      {[0, 1, 2, 3].map((k) => (
        <g key={k} transform={`translate(${52 + k * 62} 40)`} opacity={k === 1 ? 0.25 : 1}>
          <path d="M0 0 v8 M-14 18 L0 8 L14 18" fill="none" stroke={MUTE} strokeWidth="2" strokeLinecap="round" />
          <Tee x={0} y={42} s={0.85} fill={[COBALT, "#c9b48a", ROSE, "#3b4a6b"][k]} />
        </g>
      ))}
      {/* the piece not worn in months, and the choice */}
      <g transform="translate(150 150)">
        <rect x="-126" y="-26" width="120" height="92" rx="12" fill="#fff" stroke={LINE} />
        <Tee x={-66} y={10} s={0.9} fill="#c9b48a" />
        <text x="-66" y="56" textAnchor="middle" fontSize="9.5" fill={MUTE}>Not worn in 8 months</text>
        {["Keep", "Donate", "Sell", "Give away"].map((t, k) => (
          <g key={t} transform={`translate(10 ${-26 + k * 24})`}>
            <rect width="100" height="20" rx="10" fill={k === 1 ? INK : "#fff"} stroke={k === 1 ? INK : LINE} />
            <text x="50" y="14" textAnchor="middle" fontSize="10" fontWeight="600" fill={k === 1 ? "#fff" : INK}>{t}</text>
          </g>
        ))}
      </g>
    </svg>
  );
}

function ArtWash() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* washing machine, with the worn shirt going round */}
      <rect x="30" y="30" width="124" height="160" rx="14" fill="#fff" stroke={INK} strokeWidth="3" />
      <line x1="30" y1="62" x2="154" y2="62" stroke={LINE} strokeWidth="2" />
      <circle cx="50" cy="46" r="5" fill={MANILA_D} /><rect x="102" y="42" width="40" height="8" rx="4" fill={LINE} />
      <circle cx="92" cy="122" r="44" fill="#e8eefc" stroke={INK} strokeWidth="3" />
      <g className="motion-safe:animate-[guide-swing_3.2s_ease-in-out_infinite]" style={{ transformOrigin: "92px 122px" }}>
        <Tee x={92} y={122} s={0.95} fill={COBALT} r={-20} />
      </g>
      <g transform="translate(40 200)"><rect width="104" height="26" rx="13" fill="#dbe7fb" /><text x="52" y="17" textAnchor="middle" fontSize="11" fontWeight="600" fill={INK}>In the wash</text></g>
      {/* back in the closet, clean */}
      <path d="M166 118 H194" stroke={MANILA_D} strokeWidth="3" strokeLinecap="round" />
      <path d="M188 110 L196 118 L188 126" fill="none" stroke={MANILA_D} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <g transform="translate(244 112)">
        <rect x="-36" y="-44" width="72" height="88" rx="12" fill="#fff" stroke={LINE} />
        <Tee x={0} y={-6} s={0.95} fill={COBALT} />
        <path d="M18 -36 l3 6 l6 1 l-5 4 l1 6 l-5 -3 l-5 3 l1 -6 l-5 -4 l6 -1 Z" fill={MANILA_D} />
      </g>
      <g transform="translate(206 168)"><rect width="76" height="26" rx="13" fill={INK} /><text x="38" y="17" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#fff">Mark clean</text></g>
    </svg>
  );
}

function ArtReminder() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* an evening phone screen */}
      <rect x="70" y="18" width="160" height="214" rx="22" fill="#1f2640" stroke={INK} strokeWidth="3" />
      <circle cx="196" cy="54" r="14" fill="#f3e3b5" /><circle cx="203" cy="49" r="12" fill="#1f2640" />
      <text x="150" y="80" textAnchor="middle" fontFamily="var(--font-display)" fontWeight="800" fontSize="30" fill="#fff">8:00</text>
      <text x="150" y="98" textAnchor="middle" fontSize="10" fill="rgba(255,255,255,.65)">Evening</text>
      {/* the notification */}
      <g transform="translate(82 116)"><g className="motion-safe:animate-[guide-in_600ms_ease-out]">
        <rect width="136" height="92" rx="14" fill="#fff" />
        <rect x="10" y="10" width="16" height="16" rx="5" fill={MANILA} stroke={MANILA_D} />
        <text x="32" y="22" fontSize="9" fill={MUTE}>HangTag</text>
        <text x="10" y="44" fontSize="11.5" fontWeight="700" fill={INK}>Did you wear it?</text>
        <text x="10" y="58" fontSize="9.5" fill={MUTE}>Your outfit for today</text>
        <rect x="10" y="66" width="56" height="18" rx="9" fill={INK} /><text x="38" y="78" textAnchor="middle" fontSize="9" fontWeight="600" fill="#fff">I wore it</text>
        <rect x="72" y="66" width="54" height="18" rx="9" fill="#fff" stroke={LINE} /><text x="99" y="78" textAnchor="middle" fontSize="9" fill={INK}>Not today</text>
      </g></g>
    </svg>
  );
}

function ArtWidget() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <rect x="62" y="10" width="176" height="230" rx="24" fill="#dfe6f5" stroke={INK} strokeWidth="3" />
      {/* the widget */}
      <rect x="80" y="34" width="140" height="118" rx="18" fill="#fff" />
      <text x="94" y="54" fontSize="10" fontWeight="700" fill={INK}>Today</text>
      <text x="94" y="68" fontSize="9" fill={MUTE}>31° Sunny</text>
      <g transform="translate(176 96)">
        <Trousers x={0} y={22} s={0.75} fill="#3b4a6b" />
        <Tee x={0} y={-10} s={0.75} fill={ROSE} />
      </g>
      <rect x="94" y="122" width="56" height="18" rx="9" fill={INK} /><text x="122" y="134" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#fff">I wore this</text>
      {/* app icons */}
      {[0, 1, 2, 3].map((k) => (
        <rect key={k} x={86 + k * 34} y="170" width="24" height="24" rx="7" fill={["#fff", MANILA, "#fff", "#fff"][k]} stroke={k === 1 ? MANILA_D : LINE} />
      ))}
      {[0, 1, 2, 3].map((k) => (
        <rect key={k} x={86 + k * 34} y="204" width="24" height="24" rx="7" fill="#fff" stroke={LINE} />
      ))}
    </svg>
  );
}

function ArtLooks() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* a peplum top: its longer back tucked behind the skirt */}
      <g transform="translate(92 0)">
        <path d="M-40 236 L-26 136 H26 L40 236 Z" fill="#0f5b57" />
        <path d="M-30 128 Q0 150 30 128 L34 140 Q0 158 -34 140 Z" fill="#d9d3bd" opacity=".9" />
        <path d="M-20 40 Q0 50 20 40 L40 52 L50 92 L38 96 L32 74 L30 104 Q42 118 46 132 Q0 148 -46 132 Q-42 118 -30 104 L-32 74 L-38 96 L-50 92 L-40 52 Z" fill="#e9eadb" stroke="rgba(0,0,0,.12)" />
        {[[-10, 70], [12, 84], [-18, 112], [16, 120], [0, 96]].map(([x, y], k) => <circle key={k} cx={x} cy={y} r="4" fill="#8fb38a" />)}
      </g>
      {/* a hijab sitting on the shoulders */}
      <g transform="translate(212 0)">
        <path d="M-38 236 L-30 118 H30 L38 236 Z" fill="#7aa3e0" />
        <path d="M0 22 C-26 22 -34 44 -34 66 C-34 82 -46 92 -54 106 Q-50 124 -28 130 Q0 140 28 130 Q50 124 54 106 C46 92 34 82 34 66 C34 44 26 22 0 22 Z" fill="#9dbbe8" stroke="rgba(0,0,0,.12)" />
        <ellipse cx="0" cy="62" rx="15" ry="21" fill="#fff" />
        <path d="M-40 112 Q0 132 40 112" fill="none" stroke="rgba(0,0,0,.12)" strokeWidth="2" />
      </g>
    </svg>
  );
}
