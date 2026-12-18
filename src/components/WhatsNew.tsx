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
  wrapped: ArtWrapped,
  finish: ArtFinish,
  storage: ArtStorage,
  selfie: ArtSelfie,
  bin: ArtBin,
  bulk: ArtBulk,
  uptime: ArtUptime,
  speed: ArtSpeed,
  styleit: ArtStyleIt,
  repairs: ArtRepairs,
  gaps: ArtGaps,
  search: ArtSearch,
  dbbackup: ArtDbBackup,
  prep: ArtPrep,
  hijabstyles: ArtHijabStyles,
  anothercolour: ArtAnotherColour,
};

function ArtPrep() {
  const tick = (y: number, done: boolean, text: string) => (
    <g transform={`translate(150 ${y})`}>
      <rect width="18" height="18" rx="5" fill={done ? COBALT : "#fff"} stroke={done ? COBALT : MUTE} strokeWidth="1.8" />
      {done && <path d="M4.5 9.5 l3 3 l6 -7" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />}
      <text x="28" y="13.5" fontSize="11" fill={done ? MUTE : INK} textDecoration={done ? "line-through" : undefined}>{text}</text>
    </g>
  );
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* a moon over an iron, next to the checklist */}
      <path d="M84 34 a22 22 0 1 0 22 28 a18 18 0 0 1 -22 -28 z" fill={MANILA} />
      <g transform="translate(70 150)">
        <path d="M-46 30 Q-44 -14 6 -22 L46 -22 Q52 -22 52 -14 L52 30 Z" fill="#fff" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
        <path d="M-14 -22 Q-8 -46 20 -46 L36 -46 Q44 -46 44 -38 L44 -22" fill="none" stroke={INK} strokeWidth="3" />
        <rect x="-46" y="30" width="98" height="7" rx="3" fill={INK} />
        {[0, 1, 2].map((k) => <path key={k} d={`M${-40 + k * 10} ${-4 - k * 3} q-6 -8 0 -16 q6 -8 0 -16`} fill="none" stroke="#9dbbe8" strokeWidth="2.2" strokeLinecap="round" transform="translate(-14 -10)" />)}
        <path d="M52 -6 q22 -4 26 26" fill="none" stroke={MUTE} strokeWidth="2" strokeLinecap="round" />
      </g>
      <rect x="138" y="60" width="148" height="132" rx="14" fill="#fff" stroke={LINE} strokeWidth="1.5" />
      <text x="150" y="84" fontSize="11" fontWeight="700" fill={INK}>For tomorrow</text>
      {tick(98, true, "Iron the shirt")}
      {tick(126, false, "Wash the trousers")}
      {tick(154, false, "Collect the abaya")}
    </svg>
  );
}

function ArtHijabStyles() {
  // three little portraits, each wearing a different style, and a step card
  const head = (x: number, fill: string, k: number) => (
    <g key={k} transform={`translate(${x} 92)`}>
      <rect x="-40" y="-60" width="80" height="112" rx="14" fill="#fff" stroke={k === 1 ? COBALT : LINE} strokeWidth={k === 1 ? 2.5 : 1.5} />
      <circle cy="-14" r="13" fill="#d9b99b" />
      {k === 0 && <path d="M-22 -10 q0 -32 22 -32 q22 0 22 32 l4 34 q-26 10 -52 0 z" fill={fill} />}
      {k === 1 && <path d="M-20 -14 q0 -28 20 -28 q20 0 20 28 l10 30 l-12 18 l-24 -6 l-22 4 z" fill={fill} />}
      {k === 2 && <path d="M-19 -18 q0 -24 19 -24 q19 0 19 24 l2 18 q-10 8 -21 8 q-11 0 -21 -8 z" fill={fill} />}
      <circle cy="-14" r="11" fill="#d9b99b" />
      <path d="M-30 34 q30 -20 60 0 v12 h-60 z" fill={fill} opacity="0.85" />
    </g>
  );
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {head(58, "#9dbbe8", 0)}{head(150, ROSE, 1)}{head(242, "#3b4a6b", 2)}
      <g transform="translate(150 196)">
        <rect x="-112" y="-20" width="224" height="40" rx="12" fill={INK} />
        <text x="-96" y="-2" fontSize="9.5" fill="#c3c8d4">1. Underscarf on</text>
        <text x="-96" y="12" fontSize="9.5" fill="#c3c8d4">2. Long side over the left shoulder</text>
      </g>
    </svg>
  );
}

function ArtAnotherColour() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {[{ x: 82, fill: INK, label: "Black" }, { x: 218, fill: "#f4f1e8", label: "Cream" }].map((c, k) => (
        <g key={k} transform={`translate(${c.x} 112)`}>
          <rect x="-58" y="-82" width="116" height="164" rx="16" fill="#fff" stroke={k ? COBALT : LINE} strokeWidth={k ? 2.5 : 1.5} />
          <g transform="translate(0 -14)"><Tee x={0} y={0} s={1.5} fill={c.fill} /></g>
          <circle cx="-40" cy="44" r="6" fill={c.fill} stroke="rgba(0,0,0,.25)" />
          <text x="-28" y="48" fontSize="11" fontWeight="700" fill={INK}>{c.label} tee</text>
          <text x="-46" y="66" fontSize="9" fill={MUTE}>Zara, M, cotton</text>
        </g>
      ))}
      <path d="M144 100 h12" stroke={COBALT} strokeWidth="3" strokeLinecap="round" />
      <path d="M150 94 v12" stroke={COBALT} strokeWidth="3" strokeLinecap="round" />
      <text x="150" y="224" textAnchor="middle" fontSize="10.5" fill={MUTE}>Same details, new colour</text>
    </svg>
  );
}

function ArtStyleIt() {
  // one piece in the middle, five little outfits around it
  const looks = [
    { x: 48, y: 50, b: "#3b4a6b", s: "#fff" }, { x: 252, y: 50, b: INK, s: INK },
    { x: 40, y: 168, b: "#c9b48a", s: "#c9b48a" }, { x: 260, y: 168, b: "#9dbbe8", s: "#fff" }, { x: 150, y: 206, b: INK, s: MANILA_D },
  ];
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {looks.map((l, k) => (
        <g key={k}>
          <path d={`M150 108 L${l.x} ${l.y}`} stroke={LINE} strokeWidth="2" strokeDasharray="3 5" />
          <g transform={`translate(${l.x} ${l.y})`}>
            <circle r="30" fill="#fff" stroke={LINE} strokeWidth="1.5" />
            <g transform="translate(0 -9)"><Tee x={0} y={0} s={0.32} fill="#2f8f6b" /></g>
            <g transform="translate(0 11)"><Trousers x={0} y={0} s={0.26} fill={l.b} /></g>
            <rect x="-9" y="22" width="18" height="4" rx="2" fill={l.s} stroke={LINE} strokeWidth="0.5" />
          </g>
        </g>
      ))}
      <circle cx="150" cy="108" r="44" fill="#fff" stroke={COBALT} strokeWidth="3" />
      <g transform="translate(150 108)"><Tee x={0} y={0} s={0.7} fill="#2f8f6b" /></g>
      <g transform="translate(184 70)"><circle r="13" fill={COBALT} /><text y="5" textAnchor="middle" fontSize="14" fontWeight="800" fill="#fff">5</text></g>
    </svg>
  );
}

function ArtRepairs() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* a trouser leg with a pinned hem, a needle and thread */}
      <g transform="translate(96 108)"><Trousers x={0} y={0} s={2.6} fill="#3b4a6b" /></g>
      <path d="M58 162 h32 M102 162 h32" stroke="#fff" strokeWidth="2.5" strokeDasharray="5 4" />
      {[64, 82, 110, 128].map((x) => <circle key={x} cx={x} cy="162" r="3.6" fill={ROSE} />)}
      <path d="M150 196 L196 120" stroke="#9aa0aa" strokeWidth="3.5" strokeLinecap="round" />
      <ellipse cx="193" cy="125" rx="1.6" ry="4" transform="rotate(31 193 125)" fill="#fff" />
      <path d="M194 122 C230 96 214 160 250 140" fill="none" stroke={ROSE} strokeWidth="2" />
      {/* the pick-up ticket */}
      <g transform="translate(232 70) rotate(6)">
        <rect x="-46" y="-34" width="92" height="68" rx="10" fill={MANILA} stroke={MANILA_D} strokeWidth="2" />
        <circle cx="-34" cy="-22" r="4" fill={MANILA_D} />
        <text y="-6" textAnchor="middle" fontSize="10" fontWeight="700" fill={INK}>Pick up</text>
        <text y="13" textAnchor="middle" fontSize="15" fontWeight="800" fill={INK}>Tomorrow</text>
      </g>
    </svg>
  );
}

function ArtGaps() {
  // a rail of clothes with one empty hanger, and the piece that would fill it
  const hang = (x: number, el: React.ReactNode) => (
    <g key={x} transform={`translate(${x} 0)`}>
      <path d="M0 40 v8 M-18 62 L0 48 L18 62" fill="none" stroke={MUTE} strokeWidth="2.2" strokeLinejoin="round" />
      {el}
    </g>
  );
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <path d="M24 40 H276" stroke={INK} strokeWidth="4" strokeLinecap="round" />
      {hang(56, <g transform="translate(0 92)"><Tee x={0} y={0} s={0.62} fill={ROSE} /></g>)}
      {hang(112, <g transform="translate(0 92)"><Tee x={0} y={0} s={0.62} fill="#fff" /></g>)}
      {hang(168, <g transform="translate(0 92)"><Tee x={0} y={0} s={0.62} fill="#2f8f6b" /></g>)}
      {hang(230, <rect x="-26" y="66" width="52" height="56" rx="10" fill="none" stroke={COBALT} strokeWidth="2.5" strokeDasharray="6 5" />)}
      <g transform="translate(230 182)">
        <path d="M-10 -18 a10 10 0 0 1 20 0" fill="none" stroke="#b98a5a" strokeWidth="4" />
        <rect x="-26" y="-18" width="52" height="38" rx="7" fill="#c19a6b" />
      </g>
      <g transform="translate(110 196)">
        <rect x="-86" y="-18" width="172" height="36" rx="18" fill={INK} />
        <text y="5" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">Goes with 23 of your pieces</text>
      </g>
    </svg>
  );
}

function ArtSearch() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <rect x="22" y="26" width="256" height="42" rx="21" fill="#fff" stroke={LINE} strokeWidth="1.5" />
      <circle cx="46" cy="47" r="8" fill="none" stroke={MUTE} strokeWidth="2.5" /><path d="M52 53 l6 6" stroke={MUTE} strokeWidth="2.5" strokeLinecap="round" />
      <text x="66" y="52" fontSize="13" fill={INK}>green dress for a wedding</text>
      <g transform="translate(22 82)">
        {[["Dresses", 58], ["Green", 48], ["Dressy", 52]].map(([l, w], k, all) => {
          const x = all.slice(0, k).reduce((s, a) => s + Number(a[1]) + 8, 0);
          return <g key={String(l)} transform={`translate(${x} 0)`}><rect width={Number(w)} height="20" rx="10" fill="#eceef1" /><text x={Number(w) / 2} y="14" textAnchor="middle" fontSize="10" fontWeight="600" fill={INK}>{l}</text></g>;
        })}
      </g>
      {[0, 1, 2].map((k) => (
        <g key={k} transform={`translate(${58 + k * 92} 166)`}>
          <rect x="-38" y="-48" width="76" height="96" rx="12" fill="#fff" stroke={k === 0 ? COBALT : LINE} strokeWidth={k === 0 ? 2.5 : 1.5} />
          <path d="M-12 -34 h24 l4 10 l14 54 h-60 l14 -54 z" fill={["#2f8f6b", "#1f6b4f", "#5fae86"][k]} />
        </g>
      ))}
    </svg>
  );
}

function ArtDbBackup() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* a night sky over a database, copies stacking up in the cloud */}
      <circle cx="56" cy="44" r="16" fill={MANILA} /><circle cx="63" cy="38" r="14" fill="#fff" />
      {[[100, 30], [128, 54], [240, 36], [212, 22]].map(([x, y]) => <circle key={`${x}`} cx={x} cy={y} r="2" fill={MANILA_D} />)}
      <g transform="translate(86 150)">
        {[24, 0, -24].map((y) => (
          <g key={y}>
            <path d={`M-38 ${y - 10} v20 a38 10 0 0 0 76 0 v-20`} fill="#fff" stroke={INK} strokeWidth="3" />
            <ellipse cx="0" cy={y - 10} rx="38" ry="10" fill="#fff" stroke={INK} strokeWidth="3" />
          </g>
        ))}
      </g>
      <path d="M136 138 C160 120 172 120 192 126" fill="none" stroke={COBALT} strokeWidth="3.5" strokeLinecap="round" strokeDasharray="1 8" />
      <path d="M186 118 l10 8 l-12 5" fill="none" stroke={COBALT} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <g transform="translate(238 140)">
        <path d="M-40 20 a20 20 0 0 1 4 -38 a26 26 0 0 1 50 -2 a18 18 0 0 1 24 40 z" fill="#eef3fb" stroke="#9dbbe8" strokeWidth="2.5" />
        {[0, 1, 2].map((k) => <rect key={k} x={-24 + k * 6} y={-6 - k * 6} width="34" height="22" rx="4" fill="#fff" stroke={INK} strokeWidth="2" />)}
        <text x="11" y="-2" textAnchor="middle" fontSize="9" fontWeight="800" fill={INK}>14</text>
      </g>
      <text x="150" y="226" textAnchor="middle" fontSize="11" fill={MUTE}>Every night at 2am</text>
    </svg>
  );
}

function ArtWrapped() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* two story cards fanned behind the front one */}
      <rect x="44" y="34" width="110" height="180" rx="16" fill={COBALT} transform="rotate(-8 99 124)" />
      <rect x="146" y="34" width="110" height="180" rx="16" fill={MANILA} transform="rotate(8 201 124)" />
      <rect x="95" y="22" width="110" height="196" rx="16" fill={INK} />
      <g transform="translate(150 66)">
        <path d="M-34 0 L-20 -16 H34 V16 H-20 Z" fill={MANILA} stroke={MANILA_D} strokeWidth="2" />
        <circle cx="-19" cy="0" r="3.5" fill={MANILA_D} />
        <text x="8" y="5" textAnchor="middle" fontSize="13" fontWeight="800" fill={INK}>2026</text>
      </g>
      <text x="150" y="128" textAnchor="middle" fontSize="40" fontWeight="800" fill="#fff">212</text>
      <text x="150" y="146" textAnchor="middle" fontSize="10" fill="#c3c8d4">days dressed</text>
      <g transform="translate(110 168)">
        {[COBALT, ROSE, MANILA, "#fff"].map((c, k) => <rect key={k} x={k * 20} width="20" height="22" fill={c} />)}
        <rect width="80" height="22" fill="none" stroke="rgba(255,255,255,.5)" />
      </g>
      {[0, 1, 2, 3, 4].map((k) => <rect key={k} x={104 + k * 19} y="30" width="15" height="3" rx="1.5" fill={k < 2 ? "#fff" : "rgba(255,255,255,.3)"} />)}
    </svg>
  );
}

function ArtFinish() {
  const add = (x: number, y: number) => <g transform={`translate(${x} ${y})`}><circle r="11" fill={COBALT} /><path d="M-5 0 H5 M0 -5 V5" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" /></g>;
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <rect x="30" y="20" width="120" height="200" rx="16" fill="#fff" stroke={LINE} strokeWidth="1.5" />
      <g transform="translate(90 78)"><Tee x={0} y={0} s={0.95} fill="#2f8f6b" /></g>
      <g transform="translate(90 140)"><Trousers x={0} y={0} s={0.75} fill={INK} /></g>
      {/* suggestions */}
      {[
        { y: 30, label: "Black heels", el: <path d="M-16 6 C-16 -4 -10 -10 -4 -10 C0 -10 2 -4 8 -2 C14 0 18 2 18 6 Z" fill={INK} /> },
        { y: 92, label: "Green bag", el: <g><path d="M-8 -6 a8 8 0 0 1 16 0" fill="none" stroke="#2f8f6b" strokeWidth="3" /><rect x="-14" y="-6" width="28" height="20" rx="4" fill="#2f8f6b" /></g> },
        { y: 154, label: "Gold hoops", el: <g fill="none" stroke={MANILA_D} strokeWidth="3"><circle cx="-6" r="7" /><circle cx="8" r="7" /></g> },
      ].map((s) => (
        <g key={s.label} transform={`translate(166 ${s.y})`}>
          <rect width="116" height="52" rx="12" fill="#fff" stroke={LINE} />
          <g transform="translate(26 26)">{s.el}</g>
          <text x="50" y="30" fontSize="10" fontWeight="600" fill={INK}>{s.label}</text>
          {add(100, -2)}
        </g>
      ))}
    </svg>
  );
}

function ArtStorage() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* a storage box */}
      <g transform="translate(92 150)">
        <path d="M-62 -30 H62 L54 60 H-54 Z" fill="#c9b48a" />
        <rect x="-68" y="-44" width="136" height="18" rx="5" fill={MANILA_D} />
        <rect x="-22" y="0" width="44" height="22" rx="4" fill="#fff" /><text y="15" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={INK}>Winter</text>
      </g>
      <g transform="translate(92 74)"><path d="M-30 -24 L-12 -32 Q0 -24 12 -32 L30 -24 L38 6 L24 10 L24 40 L-24 40 L-24 10 L-38 6 Z" fill="#3b4a6b" /></g>
      <path d="M92 108 v8" stroke={MUTE} strokeWidth="2" strokeDasharray="3 3" />
      {/* card with badge */}
      <g transform="translate(220 112)">
        <rect x="-56" y="-86" width="112" height="164" rx="14" fill="#fff" stroke={LINE} strokeWidth="1.5" />
        <g transform="translate(0 -10)"><Tee x={0} y={0} s={0.85} fill={ROSE} /></g>
        <rect x="-44" y="-78" width="62" height="18" rx="9" fill="#eceef1" /><text x="-13" y="-66" textAnchor="middle" fontSize="8.5" fontWeight="600" fill={INK}>In storage</text>
        <rect x="-40" y="50" width="80" height="8" rx="4" fill={LINE} />
      </g>
    </svg>
  );
}

function ArtSelfie() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* a mirror */}
      <rect x="40" y="18" width="110" height="204" rx="55" fill="#eef3fb" stroke="#c3c8d4" strokeWidth="4" />
      <circle cx="95" cy="66" r="15" fill="#d9b99b" />
      <path d="M95 50 c-12 0 -18 8 -18 16 c0 8 -6 14 -8 20 q26 10 52 0 c-2 -6 -8 -12 -8 -20 c0 -8 -6 -16 -18 -16 z" fill="#9dbbe8" />
      <g transform="translate(95 120)"><Tee x={0} y={0} s={0.8} fill={COBALT} /></g>
      <g transform="translate(95 168)"><Trousers x={0} y={0} s={0.6} fill="#c9b48a" /></g>
      {/* lookbook grid */}
      <g transform="translate(176 38)">
        {[0, 1, 2, 3, 4, 5].map((k) => (
          <rect key={k} x={(k % 2) * 50} y={Math.floor(k / 2) * 58} width="44" height="52" rx="8" fill={[COBALT, ROSE, MANILA, "#3b4a6b", "#9dbbe8", "#c9b48a"][k]} opacity={k ? 0.85 : 1} />
        ))}
        <g transform="translate(94 -4)"><circle r="12" fill={INK} /><path d="M-4 -1 v-2 a4 4 0 0 1 8 0 v2 M-6 -1 h12 v8 h-12 z" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" /></g>
      </g>
    </svg>
  );
}

function ArtBin() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <g transform="translate(96 140)">
        <rect x="-40" y="-50" width="80" height="100" rx="10" fill="#fff" stroke={INK} strokeWidth="3.5" />
        <path d="M-50 -60 H50 M-14 -60 v-10 h28 v10" fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        <g transform="translate(0 -6)"><Tee x={0} y={0} s={0.7} fill={ROSE} /></g>
        <text y="34" textAnchor="middle" fontSize="9" fill={MUTE}>30 days</text>
      </g>
      {/* coming back out */}
      <path d="M150 112 C176 64 206 56 226 70" fill="none" stroke={COBALT} strokeWidth="3.5" strokeLinecap="round" strokeDasharray="1 8" />
      <path d="M220 60 l10 10 l-13 4" fill="none" stroke={COBALT} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <g transform="translate(234 136)">
        <rect x="-44" y="-56" width="88" height="112" rx="14" fill="#fff" stroke={LINE} strokeWidth="1.5" />
        <g transform="translate(0 -6)"><Tee x={0} y={0} s={0.8} fill={ROSE} /></g>
        <rect x="-32" y="30" width="64" height="18" rx="9" fill={INK} /><text y="42" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#fff">Restore</text>
      </g>
    </svg>
  );
}

function ArtBulk() {
  const tick = (x: number, y: number) => <g transform={`translate(${x} ${y})`}><circle r="10" fill={COBALT} /><path d="M-4 0 l3 3 l5.5 -6" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></g>;
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map((k) => {
        const x = 30 + (k % 3) * 82, y = 16 + Math.floor(k / 3) * 92, on = k !== 4;
        return (
          <g key={k}>
            <rect x={x} y={y} width="74" height="84" rx="12" fill="#fff" stroke={on ? COBALT : LINE} strokeWidth={on ? 2.5 : 1.5} />
            <g transform={`translate(${x + 37} ${y + 44})`}><Tee x={0} y={0} s={0.55} fill={[ROSE, "#3b4a6b", "#c9b48a", COBALT, "#9dbbe8", "#2f8f6b"][k]} /></g>
            {on && tick(x + 62, y + 12)}
          </g>
        );
      })}
      <g transform="translate(150 218)">
        <rect x="-120" y="-16" width="240" height="30" rx="15" fill={INK} />
        <text x="-100" y="3" fontSize="10" fill="#fff">5 selected</text>
        <rect x="46" y="-10" width="64" height="18" rx="9" fill="#fff" /><text x="78" y="3" textAnchor="middle" fontSize="9" fontWeight="700" fill={INK}>Edit 5</text>
      </g>
    </svg>
  );
}

function ArtUptime() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <rect x="26" y="40" width="248" height="96" rx="16" fill="#fff" stroke={LINE} strokeWidth="1.5" />
      <text x="44" y="66" fontSize="11" fontWeight="700" fill={INK}>Uptime</text>
      <text x="256" y="66" textAnchor="end" fontSize="11" fill={MUTE}>99.6%</text>
      {Array.from({ length: 24 }, (_, k) => (
        <rect key={k} x={44 + k * 9.2} y="80" width="6.4" height="38" rx="2" fill={k === 15 ? "#b4342d" : "#1e6b3a"} opacity={k === 15 ? 1 : 0.8} />
      ))}
      {/* a notification */}
      <g transform="translate(150 182)">
        <rect x="-118" y="-26" width="236" height="52" rx="14" fill={INK} />
        <circle cx="-94" cy="0" r="12" fill={MANILA} />
        <path d="M-99 0 l3.5 3.5 l6.5 -7" fill="none" stroke={INK} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <text x="-74" y="-4" fontSize="10.5" fontWeight="700" fill="#fff">HangTag is back up</text>
        <text x="-74" y="11" fontSize="9" fill="#c3c8d4">It wasn't working for about 20 minutes.</text>
      </g>
    </svg>
  );
}

function ArtSpeed() {
  // a speedometer, mostly in the green
  const arc = (a0: number, a1: number, color: string) => {
    const p = (a: number) => [150 + 86 * Math.cos(Math.PI * (1 - a)), 150 - 86 * Math.sin(Math.PI * (1 - a))];
    const [x0, y0] = p(a0), [x1, y1] = p(a1);
    return <path d={`M${x0} ${y0} A86 86 0 0 1 ${x1} ${y1}`} fill="none" stroke={color} strokeWidth="16" />;
  };
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {arc(0, 0.55, "#1e6b3a")}{arc(0.56, 0.8, MANILA_D)}{arc(0.81, 1, "#b4342d")}
      <path d="M150 150 L104 96" stroke={INK} strokeWidth="5" strokeLinecap="round" />
      <circle cx="150" cy="150" r="9" fill={INK} />
      <text x="150" y="186" textAnchor="middle" fontSize="22" fontWeight="800" fill={INK}>1.8 s</text>
      <text x="150" y="204" textAnchor="middle" fontSize="10" fill={MUTE}>until the page shows</text>
      <g transform="translate(150 226)"><rect x="-26" y="-9" width="52" height="16" rx="8" fill="#e6f4ea" /><text y="3" textAnchor="middle" fontSize="9" fontWeight="700" fill="#1e6b3a">Good</text></g>
    </svg>
  );
}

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
