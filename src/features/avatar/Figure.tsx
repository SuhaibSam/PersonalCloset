"use client";

import { HAIR_COLOR, SKIN_TONES, type AvatarSettings } from "./config";
import { poly, torsoPath, type Body } from "./geometry";

const shade = (hex: string, f: number) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
  return `rgb(${c.join(",")})`;
};

/** Hair drawn behind the head/body (long hair, bun, sides). Hidden by a hijab. */
export function HairBack({ s, bd }: { s: AvatarSettings; bd: Body }) {
  const { cx, cy, rx, ry } = bd.head;
  if (s.hair === "medium") return <ellipse cx={cx} cy={cy + 8} rx={rx + 7} ry={ry + 8} fill={HAIR_COLOR} />;
  if (s.hair === "long") {
    return (
      <path
        d={`M${cx - rx - 6},${cy} C${cx - rx - 10},${cy - ry - 16} ${cx + rx + 10},${cy - ry - 16} ${cx + rx + 6},${cy}
            C${cx + rx + 14},${cy + 70} ${cx + rx + 22},${cy + 150} ${cx + rx + 16},${cy + 190}
            L${cx - rx - 16},${cy + 190} C${cx - rx - 22},${cy + 150} ${cx - rx - 14},${cy + 70} ${cx - rx - 6},${cy} Z`}
        fill={HAIR_COLOR}
      />
    );
  }
  if (s.hair === "bun") return <circle cx={cx} cy={bd.head.top - 6} r={17} fill={HAIR_COLOR} />;
  return null;
}

/** Hair on top of the head (in front of the head shape). */
export function HairFront({ s, bd }: { s: AvatarSettings; bd: Body }) {
  if (s.hair === "none") return null;
  const { cx, cy, rx, ry } = bd.head;
  const drop = s.hair === "short" ? 4 : 12;
  return (
    <path
      d={`M${cx - rx - 2},${cy - 2 + drop}
          C${cx - rx - 5},${cy - ry - 20} ${cx + rx + 5},${cy - ry - 20} ${cx + rx + 2},${cy - 2 + drop}
          C${cx + rx - 4},${cy - ry + 10} ${cx - rx + 4},${cy - ry + 10} ${cx - rx - 2},${cy - 2 + drop} Z`}
      fill={HAIR_COLOR}
    />
  );
}

/** The faceless mannequin body: legs, arms, torso, neck, head, hands, feet. */
export function BodyShape({ s, bd, id }: { s: AvatarSettings; bd: Body; id: string }) {
  const skin = SKIN_TONES[s.skin] ?? SKIN_TONES[2];
  const edge = shade(skin, 0.82);
  const limb = (pts: { x: number; y: number }[], w: number) => (
    <path d={poly(pts)} stroke={`url(#${id}-g)`} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" fill="none" />
  );
  const { arm, leg, hand, foot, head, neck, ears } = bd;
  const handAngle = (d: number) => d * bd.arm.angle;
  return (
    <g>
      <defs>
        <linearGradient id={`${id}-g`} gradientUnits="userSpaceOnUse" x1="40" y1="0" x2="360" y2="0">
          <stop offset="0" stopColor={edge} />
          <stop offset="0.3" stopColor={skin} />
          <stop offset="0.5" stopColor={shade(skin, 1.04)} />
          <stop offset="0.7" stopColor={skin} />
          <stop offset="1" stopColor={edge} />
        </linearGradient>
      </defs>
      {/* legs: thigh then calf */}
      {limb(leg.L.slice(0, 2), leg.thigh)}
      {limb(leg.R.slice(0, 2), leg.thigh)}
      {limb(leg.L.slice(1), leg.calf)}
      {limb(leg.R.slice(1), leg.calf)}
      <ellipse cx={foot.L.x} cy={foot.L.y} rx={foot.rx} ry={foot.ry} fill={`url(#${id}-g)`} transform={`rotate(-8 ${foot.L.x} ${foot.L.y})`} />
      <ellipse cx={foot.R.x} cy={foot.R.y} rx={foot.rx} ry={foot.ry} fill={`url(#${id}-g)`} transform={`rotate(8 ${foot.R.x} ${foot.R.y})`} />
      {/* arms */}
      {limb(arm.L.slice(0, 2), arm.upper)}
      {limb(arm.R.slice(0, 2), arm.upper)}
      {limb(arm.L.slice(1), arm.fore)}
      {limb(arm.R.slice(1), arm.fore)}
      <ellipse cx={hand.L.x} cy={hand.L.y} rx={hand.rx} ry={hand.ry} fill={`url(#${id}-g)`} transform={`rotate(${handAngle(1)} ${hand.L.x} ${hand.L.y})`} />
      <ellipse cx={hand.R.x} cy={hand.R.y} rx={hand.rx} ry={hand.ry} fill={`url(#${id}-g)`} transform={`rotate(${handAngle(-1)} ${hand.R.x} ${hand.R.y})`} />
      {/* torso, neck, head */}
      <path d={torsoPath(bd)} fill={`url(#${id}-g)`} />
      <rect x={bd.cx - neck.half} y={neck.top} width={neck.half * 2} height={neck.bottom - neck.top + 6} rx={neck.half * 0.6} fill={`url(#${id}-g)`} />
      <ellipse cx={ears.L.x} cy={ears.L.y - 4} rx={6} ry={11} fill={edge} />
      <ellipse cx={ears.R.x} cy={ears.R.y - 4} rx={6} ry={11} fill={edge} />
      <ellipse cx={head.cx} cy={head.cy} rx={head.rx} ry={head.ry} fill={`url(#${id}-g)`} />
    </g>
  );
}
