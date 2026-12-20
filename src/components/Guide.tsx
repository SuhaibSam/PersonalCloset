"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

// A short visual tour for new members: what HangTag does and where to find it.
// Shown once, automatically, to new accounts; "Skip" ends it straight away.
// Me → "How HangTag works" opens it again. Add big new features here too (and to lib/whatsNew.ts).

const DONE_KEY = "hangtag.guide.done";
const OPEN_EVENT = "hangtag-guide";

/** Open the tour from anywhere (Me page). */
export const openGuide = () => window.dispatchEvent(new Event(OPEN_EVENT));

/** Has this device finished (or skipped) the tour? */
export const guideSeen = () => { try { return localStorage.getItem(DONE_KEY) === "1"; } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(DONE_KEY, "1"); } catch { /* private mode */ } };

type Step = TourStep;

const STEPS: Step[] = [
  {
    title: "Your whole closet, on your phone",
    body: "Photograph your clothes once. Then plan outfits, see what to wear each morning, keep track of your laundry and share your closet with friends. Here's a quick tour.",
    art: ArtWelcome,
  },
  {
    title: "Add clothes with one photo",
    body: "Tap + and take a photo: one piece, or a whole bed full. HangTag finds every piece, cuts it out and turns each one into a clean studio photo.",
    art: ArtAdd,
  },
  {
    title: "Put outfits together",
    body: "In Outfits, pick pieces and see them worn together on your mannequin. Plan a look for a day, and tap “I wore this” so HangTag knows what you actually wear.",
    art: ArtOutfit,
  },
  {
    title: "What should I wear today?",
    body: "Each morning HangTag suggests outfits from your own clothes, matched to the weather and to what you haven't worn in a while.",
    art: ArtToday,
  },
  {
    title: "Laundry and clear out",
    body: "Tap “I wore this” and tops, bottoms and dresses go in the wash, so ideas skip them until they're clean. Clear out (in Me) finds what you haven't worn in six months: keep it, donate, sell or give it away.",
    art: ArtCare,
  },
  {
    title: "Remember every occasion",
    body: "Add where you went and who was there. Planning for the same people again? HangTag tells you if they've seen those pieces. Plan a look for a day and you'll get a “Did you wear it?” reminder that evening.",
    art: () => <ArtEvents />,
  },
  {
    title: "Try it on before you buy",
    body: "In a shop or on a website? Snap the piece or use a screenshot, and see it with clothes you already own. In the Android app, Share → HangTag works from any app.",
    art: ArtTryOn,
  },
  {
    title: "Friends and your partner",
    body: "Friends can browse your closet and send you outfit ideas (mark a piece “Only me” to hide it). Link your partner to plan outfits for each other. You'll get a notification for every request.",
    art: ArtFriends,
  },
  {
    title: "Your closet, kept safe",
    body: "Download a backup any time, or turn on automatic backups to your own Google Drive. New phone? Restore everything from Me: clothes, outfits and fabric designs.",
    art: ArtBackup,
  },
  {
    title: "You're ready",
    body: "Start with a few favourites: it takes a minute. Every December, HangTag Wrapped shows your year in clothes. This tour and What's new are in Me any time.",
    art: ArtReady,
  },
];

export function Guide({ autoOpen, onDone }: { autoOpen: boolean; onDone?: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => { if (autoOpen && !guideSeen()) setOpen(true); }, [autoOpen]);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);

  const close = useCallback(() => { markSeen(); setOpen(false); onDone?.(); }, [onDone]);
  if (!open) return null;

  return (
    <Tour
      steps={STEPS.map((st, n) => n === STEPS.length - 1 ? { ...st, extra: (
        <ul className="mt-4 space-y-1.5 text-sm text-mute">
          <li><b className="text-ink">Fabric studio</b>: see a fabric made into a garment.</li>
          <li><b className="text-ink">Wear stats</b>: what you wear most, and least.</li>
          <li><b className="text-ink">Widget</b>: today's outfit on your home screen (Android app).</li>
        </ul>
      ) } : st)}
      onClose={close}
      finish={(
        <>
          <button className="btn btn-primary w-full justify-center" onClick={() => { close(); router.push("/add"); }}>Add my first clothes</button>
          <button className="btn btn-ghost w-full justify-center" onClick={close}>Look around first</button>
        </>
      )}
    />
  );
}

export type TourStep = { title: string; body: string; art: () => React.ReactElement; extra?: React.ReactNode };

/**
 * A full-screen, swipeable set of illustrated steps with hang tags for progress: the welcome
 * tour, and "What's new" after an update. `finish` replaces Back/Skip/Next on the last step.
 */
export function Tour({ steps, onClose, finish, firstNext = "Show me" }: { steps: TourStep[]; onClose: () => void; finish: React.ReactNode; firstNext?: string }) {
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const box = useRef<HTMLDivElement>(null);
  const touch = useRef<number | null>(null);

  const go = useCallback((n: number) => {
    if (n < 0) return;
    if (n >= steps.length) { onClose(); return; }
    setDir(n > i ? 1 : -1); setI(n);
  }, [i, onClose, steps.length]);

  useEffect(() => {
    box.current?.focus(); // for screen readers and keyboards, without a focus ring on a button
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(i + 1);
      else if (e.key === "ArrowLeft") go(i - 1);
    };
    window.addEventListener("keydown", key);
    const lock = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = lock; };
  }, [i, go, onClose]);

  const step = steps[i];
  const last = i === steps.length - 1;
  const Art = step.art;

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-chalk pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]"
      role="dialog" aria-modal="true" aria-labelledby="tour-title" ref={box} tabIndex={-1} style={{ outline: "none" }}
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (touch.current === null) return;
        const dx = e.changedTouches[0].clientX - touch.current;
        touch.current = null;
        if (Math.abs(dx) > 50) go(dx < 0 ? i + 1 : i - 1);
      }}
    >
      <Tags count={steps.length} at={i} onPick={go} />

      <div className="mx-auto flex w-full max-w-md flex-1 flex-col overflow-y-auto px-5">
        <div key={i} className={`my-auto flex flex-col py-2 motion-safe:animate-[guide-in_260ms_ease-out] ${dir < 0 ? "[--from:-16px]" : "[--from:16px]"}`}>
          <div className="stage mt-4 grid aspect-[5/4] place-items-center overflow-hidden rounded-3xl border border-line/70 [@media(max-height:700px)]:max-h-[30dvh]">
            <Art />
          </div>
          <h2 id="tour-title" className="mt-6 text-[1.7rem] font-extrabold leading-tight">{step.title}</h2>
          <p className="mt-2 max-w-[38ch] text-[1.02rem] leading-relaxed text-mute">{step.body}</p>
          {step.extra}
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-md flex-wrap items-center gap-3 px-5 py-5">
        {last ? finish : (
          <>
          {i > 0 && <button className="btn btn-ghost" onClick={() => go(i - 1)}>Back</button>}
          <button className="btn btn-ghost btn-sm ml-auto" onClick={onClose}>Skip</button>
          <button className="btn btn-primary min-w-[7.5rem] justify-center" onClick={() => go(i + 1)}>{i === 0 ? firstNext : "Next"}</button>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Progress: a black string strung from the top-left corner to the top-right corner, with a
 * hang tag for each step. Tags sway gently; the current one is filled and swings when reached.
 */
function Tags({ count, at, onPick }: { count: number; at: number; onPick: (n: number) => void }) {
  const SAG = 26; // how far the middle of the string hangs down (px)
  const y = (t: number) => 2 + 4 * SAG * t * (1 - t); // the string's height at a point along it (0-1)
  return (
    <div className="relative h-[5.6rem] w-full shrink-0" aria-label={`Step ${at + 1} of ${count}`}>
      <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 90" preserveAspectRatio="none" aria-hidden="true">
        <path d={`M0 2 Q50 ${2 + 2 * SAG} 100 2`} fill="none" stroke="var(--color-ink)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinecap="round" />
      </svg>
      {Array.from({ length: count }, (_, n) => {
        const tappable = count <= 12;
        const t = (n + 1) / (count + 1);
        const current = n === at, done = n < at;
        // with many steps the tags get too close to tap one by one: then they only show where you are
        // (Back and Next still move between them)
        const Tag = tappable ? "button" : "span";
        return (
          <Tag
            key={n}
            onClick={tappable ? () => onPick(n) : undefined}
            aria-label={tappable ? `Step ${n + 1}` : undefined}
            aria-hidden={tappable ? undefined : true}
            aria-current={current ? "step" : undefined}
            className="absolute -translate-x-1/2 p-1"
            style={{ left: `${t * 100}%`, top: `${y(t) - 1}px` }}
          >
            <span
              key={current ? `on-${at}` : "off"}
              className={`block origin-top ${current ? "motion-safe:animate-[guide-tag-pop_1.1s_ease-out]" : "motion-safe:animate-[guide-sway_3.6s_ease-in-out_infinite]"}`}
              style={current ? undefined : { animationDelay: `${-n * 0.55}s` }}
            >
              <svg viewBox="0 0 20 34" className={`transition-[height,width] duration-300 ${current ? "h-11 w-[1.6rem]" : "h-8 w-[1.15rem]"}`} aria-hidden="true">
                <line x1="10" y1="0" x2="10" y2="9" stroke="var(--color-ink)" strokeWidth="1.3" />
                <path d="M10 7 L18.5 14 V31.5 a1.5 1.5 0 0 1 -1.5 1.5 H3 a1.5 1.5 0 0 1 -1.5 -1.5 V14 Z"
                  fill={current || done ? "#ead9b2" : "#ffffff"} stroke={current ? "#1b2130" : "#b99c5e"} strokeWidth="1.3" strokeLinejoin="round" />
                <circle cx="10" cy="13.5" r="1.9" fill="var(--color-chalk)" stroke={current ? "#1b2130" : "#b99c5e"} strokeWidth="1.2" />
                {done && <path d="M6.5 23 L9 25.5 L13.5 20.5" fill="none" stroke="#8a7140" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
              </svg>
            </span>
          </Tag>
        );
      })}
    </div>
  );
}

// ── Illustrations (drawn, so they load instantly and stay sharp) ────────────────────────

export const INK = "#1b2130", COBALT = "#2e46d1", ROSE = "#d93a72", MANILA = "#ead9b2", MANILA_D = "#b99c5e", LINE = "#d6d9e0", MUTE = "#646b80";

export const Tee = ({ x, y, s = 1, fill, r = 0 }: { x: number; y: number; s?: number; fill: string; r?: number }) => (
  <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
    <path d="M-14 -20 L-6 -23 Q0 -18 6 -23 L14 -20 L24 -10 L17 -3 L12 -7 V22 H-12 V-7 L-17 -3 L-24 -10 Z" fill={fill} stroke="rgba(0,0,0,.12)" strokeWidth="1" strokeLinejoin="round" />
  </g>
);
export const Trousers = ({ x, y, s = 1, fill, r = 0 }: { x: number; y: number; s?: number; fill: string; r?: number }) => (
  <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
    <path d="M-12 -24 H12 L15 26 H3 L0 -6 L-3 26 H-15 Z" fill={fill} stroke="rgba(0,0,0,.12)" strokeWidth="1" strokeLinejoin="round" />
  </g>
);
const Shoe = ({ x, y, s = 1, fill = "#6b4a33" }: { x: number; y: number; s?: number; fill?: string }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M-12 -5 Q-12 -9 -7 -9 L0 -8 Q4 -4 12 -2 Q15 0 14 4 H-12 Z" fill={fill} />
    <rect x="-12" y="3" width="26" height="3" rx="1.5" fill="#f3efe7" />
  </g>
);
const Card = ({ x, y, children }: { x: number; y: number; children: React.ReactNode }) => (
  <g transform={`translate(${x} ${y})`}>
    <rect x="-26" y="-30" width="52" height="60" rx="8" fill="#fff" stroke={LINE} />
    {children}
  </g>
);

function ArtWelcome() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <path d="M40 44 Q150 70 260 44" fill="none" stroke={MANILA_D} strokeWidth="1.5" />
      <g className="motion-safe:animate-[guide-swing_3.2s_ease-in-out_infinite]" style={{ transformOrigin: "150px 58px" }}>
        <line x1="150" y1="58" x2="150" y2="86" stroke={MANILA_D} strokeWidth="1.5" />
        <path d="M150 80 L196 116 V196 a6 6 0 0 1 -6 6 H110 a6 6 0 0 1 -6 -6 V116 Z" fill={MANILA} stroke={MANILA_D} strokeWidth="2" strokeLinejoin="round" />
        <circle cx="150" cy="110" r="7" fill="#fff" stroke={MANILA_D} strokeWidth="2" />
        <text x="150" y="158" textAnchor="middle" fontFamily="var(--font-display)" fontWeight="800" fontSize="22" fill={INK}>HangTag</text>
        <text x="150" y="178" textAnchor="middle" fontSize="10.5" fill={MUTE}>your closet</text>
      </g>
      <Tee x={62} y={150} s={0.9} fill={COBALT} r={-8} />
      <Trousers x={242} y={150} s={0.9} fill="#3b4a6b" r={7} />
    </svg>
  );
}

function ArtAdd() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* the photo */}
      <rect x="22" y="48" width="110" height="140" rx="12" fill="#d9d3c7" />
      <rect x="22" y="48" width="110" height="140" rx="12" fill="none" stroke={INK} strokeWidth="3" />
      <Tee x={58} y={95} s={0.8} fill={COBALT} r={-14} />
      <Trousers x={100} y={140} s={0.75} fill="#3b4a6b" r={18} />
      <Shoe x={55} y={165} s={0.9} />
      <circle cx="77" cy="202" r="0" />
      {/* arrow */}
      <path d="M142 118 H168" stroke={MANILA_D} strokeWidth="3" strokeLinecap="round" />
      <path d="M162 110 L170 118 L162 126" fill="none" stroke={MANILA_D} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {/* the cut-outs */}
      <Card x={214} y={62}><Tee x={0} y={0} s={0.8} fill={COBALT} /></Card>
      <Card x={250} y={130}><Trousers x={0} y={0} s={0.75} fill="#3b4a6b" /></Card>
      <Card x={200} y={170}><Shoe x={0} y={0} s={1.2} /></Card>
    </svg>
  );
}

function ArtOutfit() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <Trousers x={150} y={150} s={1.6} fill="#3b4a6b" />
      <Tee x={150} y={84} s={1.5} fill={COBALT} />
      <Shoe x={134} y={206} s={0.9} /><Shoe x={168} y={206} s={0.9} />
      <g transform="translate(36 40)">
        <rect width="62" height="24" rx="12" fill={INK} /><text x="31" y="16" textAnchor="middle" fontSize="11" fontWeight="600" fill="#fff">Look</text>
        <rect y="32" width="62" height="24" rx="12" fill="#fff" stroke={LINE} /><text x="31" y="48" textAnchor="middle" fontSize="11" fill={INK}>Board</text>
      </g>
      <g transform="translate(212 176)">
        <rect width="72" height="28" rx="14" fill="#e6f4ea" /><text x="36" y="18" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#1e6b3a">✓ Worn today</text>
      </g>
    </svg>
  );
}

function ArtToday() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <rect x="30" y="34" width="240" height="78" rx="16" fill={INK} />
      <circle cx="68" cy="73" r="15" fill="#f5c451" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <line key={a} x1="68" y1="73" x2={68 + Math.cos((a * Math.PI) / 180) * 24} y2={73 + Math.sin((a * Math.PI) / 180) * 24} stroke="#f5c451" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="0 18 6" />
      ))}
      <text x="100" y="68" fontFamily="var(--font-display)" fontWeight="800" fontSize="22" fill="#fff">31°  Sunny</text>
      <text x="100" y="88" fontSize="11" fill="rgba(255,255,255,.7)">What should I wear today?</text>
      {[0, 1, 2].map((k) => (
        <g key={k} transform={`translate(${62 + k * 88} 172)`}>
          <rect x="-38" y="-46" width="76" height="92" rx="12" fill="#fff" stroke={k === 0 ? COBALT : LINE} strokeWidth={k === 0 ? 2 : 1} />
          <Tee x={0} y={-16} s={0.62} fill={["#f2efe6", COBALT, ROSE][k]} />
          <Trousers x={0} y={22} s={0.55} fill={["#c9b48a", "#3b4a6b", "#23262e"][k]} />
        </g>
      ))}
    </svg>
  );
}

function ArtTryOn() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <rect x="28" y="30" width="96" height="180" rx="16" fill="#fff" stroke={INK} strokeWidth="3" />
      <rect x="40" y="46" width="72" height="88" rx="8" fill="#f1ede6" />
      <Tee x={76} y={92} s={0.95} fill={ROSE} />
      <rect x="40" y="144" width="48" height="7" rx="3.5" fill={LINE} />
      <text x="40" y="168" fontFamily="var(--font-display)" fontWeight="800" fontSize="14" fill={INK}>AED 120</text>
      <rect x="40" y="178" width="72" height="20" rx="10" fill={INK} /><text x="76" y="192" textAnchor="middle" fontSize="9.5" fill="#fff">Add to bag</text>
      <path d="M134 118 H160" stroke={MANILA_D} strokeWidth="3" strokeLinecap="round" />
      <path d="M154 110 L162 118 L154 126" fill="none" stroke={MANILA_D} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <Trousers x={222} y={146} s={1.25} fill="#3b4a6b" />
      <Tee x={222} y={96} s={1.2} fill={ROSE} />
      <Shoe x={209} y={192} s={0.8} /><Shoe x={236} y={192} s={0.8} />
      <g transform="translate(184 208)"><rect width="76" height="22" rx="11" fill={INK} /><text x="38" y="15" textAnchor="middle" fontSize="10" fontWeight="600" fill="#fff">I bought it</text></g>
    </svg>
  );
}

function ArtFriends() {
  const person = (x: number, y: number, fill: string, letter: string) => (
    <g transform={`translate(${x} ${y})`}>
      <circle r="30" fill={fill} /><text y="9" textAnchor="middle" fontFamily="var(--font-display)" fontWeight="800" fontSize="26" fill="#fff">{letter}</text>
    </g>
  );
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <path d="M78 92 Q150 40 222 92" fill="none" stroke={LINE} strokeWidth="2" strokeDasharray="4 6" />
      <path d="M78 150 Q150 205 222 150" fill="none" stroke={ROSE} strokeWidth="2.5" />
      <path d="M150 168 c-6 -8 -18 -6 -18 4 c0 8 18 18 18 18 c0 0 18 -10 18 -18 c0 -10 -12 -12 -18 -4 Z" fill={ROSE} />
      {person(60, 120, COBALT, "S")}
      {person(240, 120, ROSE, "A")}
      <g transform="translate(150 66)"><Card x={0} y={0}><Tee x={0} y={0} s={0.7} fill={COBALT} /></Card></g>
      <g transform="translate(96 196)">
        <rect width="108" height="30" rx="10" fill="#fff" stroke={LINE} />
        <circle cx="16" cy="15" r="6" fill={COBALT} />
        <text x="28" y="19" fontSize="10" fill={INK}>Friend request</text>
      </g>
    </svg>
  );
}

function ArtCare() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* washing machine */}
      <rect x="34" y="40" width="112" height="140" rx="14" fill="#fff" stroke={INK} strokeWidth="3" />
      <line x1="34" y1="70" x2="146" y2="70" stroke={LINE} strokeWidth="2" />
      <circle cx="54" cy="55" r="5" fill={MANILA_D} /><rect x="96" y="51" width="36" height="8" rx="4" fill={LINE} />
      <circle cx="90" cy="124" r="38" fill="#e8eefc" stroke={INK} strokeWidth="3" />
      <g className="motion-safe:animate-[guide-swing_3.2s_ease-in-out_infinite]" style={{ transformOrigin: "90px 124px" }}>
        <Tee x={90} y={124} s={0.85} fill={COBALT} r={-20} />
      </g>
      <g transform="translate(38 194)"><rect width="104" height="26" rx="13" fill="#dbe7fb" /><text x="52" y="17" textAnchor="middle" fontSize="11" fontWeight="600" fill={INK}>In the wash</text></g>
      {/* clear out */}
      <Card x={222} y={96}><Trousers x={0} y={0} s={0.75} fill="#c9b48a" /></Card>
      <g transform="translate(176 146)">
        {["Keep", "Donate", "Sell"].map((t, k) => (
          <g key={t} transform={`translate(0 ${k * 30})`}>
            <rect width="92" height="24" rx="12" fill={k === 1 ? INK : "#fff"} stroke={k === 1 ? INK : LINE} />
            <text x="46" y="16" textAnchor="middle" fontSize="10.5" fontWeight="600" fill={k === 1 ? "#fff" : INK}>{t}</text>
          </g>
        ))}
      </g>
    </svg>
  );
}

export function ArtEvents({ reminder = true }: { reminder?: boolean } = {}) {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* the occasion */}
      <rect x="26" y="34" width="150" height="150" rx="16" fill="#fff" stroke={LINE} strokeWidth="1.5" />
      <rect x="26" y="34" width="150" height="34" rx="16" fill={ROSE} />
      <rect x="26" y="52" width="150" height="16" fill={ROSE} />
      <text x="101" y="57" textAnchor="middle" fontFamily="var(--font-display)" fontWeight="800" fontSize="14" fill="#fff">Eid lunch</text>
      <Tee x={70} y={112} s={0.75} fill={COBALT} />
      <Trousers x={70} y={150} s={0.55} fill="#3b4a6b" />
      {["Mum", "Sara", "Aunt"].map((p, k) => (
        <g key={p} transform={`translate(110 ${88 + k * 28})`}>
          <rect width="54" height="22" rx="11" fill="#f1ede6" /><text x="27" y="15" textAnchor="middle" fontSize="10" fill={INK}>{p}</text>
        </g>
      ))}
      {/* the evening reminder */}
      {reminder && <g transform="translate(128 160)">
        <rect width="150" height="54" rx="14" fill={INK} />
        <circle cx="24" cy="27" r="11" fill={MANILA} />
        <path d="M19 27 l4 4 l7 -8" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <text x="42" y="24" fontSize="11" fontWeight="700" fill="#fff">Did you wear it?</text>
        <text x="42" y="39" fontSize="9.5" fill="rgba(255,255,255,.7)">Today’s planned outfit</text>
      </g>}
    </svg>
  );
}

export function ArtBackup() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      {/* phone */}
      <rect x="40" y="44" width="80" height="150" rx="14" fill="#fff" stroke={INK} strokeWidth="3" />
      <Card x={80} y={100}><Tee x={0} y={0} s={0.7} fill={COBALT} /></Card>
      <rect x="58" y="146" width="44" height="7" rx="3.5" fill={LINE} /><rect x="58" y="160" width="30" height="7" rx="3.5" fill={LINE} />
      {/* arrows both ways */}
      <path d="M132 104 H170" stroke={MANILA_D} strokeWidth="3" strokeLinecap="round" />
      <path d="M164 96 L172 104 L164 112" fill="none" stroke={MANILA_D} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M170 138 H132" stroke={MANILA_D} strokeWidth="3" strokeLinecap="round" />
      <path d="M138 130 L130 138 L138 146" fill="none" stroke={MANILA_D} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {/* cloud with a folder */}
      <path d="M196 150 a26 26 0 0 1 4 -52 a34 34 0 0 1 64 8 a22 22 0 0 1 -4 44 Z" fill="#e8eefc" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M210 116 h14 l5 6 h22 v24 h-41 Z" fill={MANILA} stroke={MANILA_D} strokeWidth="2" strokeLinejoin="round" />
      <path d="M223 134 l5 5 l10 -11" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <g transform="translate(176 178)"><rect width="96" height="26" rx="13" fill="#e6f4ea" /><text x="48" y="17" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#1e6b3a">Backed up</text></g>
    </svg>
  );
}

function ArtReady() {
  return (
    <svg viewBox="0 0 300 240" className="h-full w-full" aria-hidden="true">
      <path d="M150 34 L208 80 V188 a8 8 0 0 1 -8 8 H100 a8 8 0 0 1 -8 -8 V80 Z" fill={MANILA} stroke={MANILA_D} strokeWidth="2" strokeLinejoin="round" />
      <circle cx="150" cy="72" r="8" fill="#fff" stroke={MANILA_D} strokeWidth="2" />
      <path d="M124 136 L144 156 L180 116" fill="none" stroke={INK} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
