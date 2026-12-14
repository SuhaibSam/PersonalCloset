// Body measurements → the invisible mannequin's proportions, plus a short description of
// the build for the AI. Measurements are optional and always stored in cm, exactly as entered
// (the person's numbers are never changed, and never guessed for the tailor card). Only for
// the mannequin: anything left empty gets a typical value for someone with the measurements
// they did give, and numbers far outside the usual are kept within realistic limits.

export type MKey = "height" | "neck" | "shoulders" | "chest" | "waist" | "hips" | "arm" | "inseam" | "thigh";
export type Measurements = Partial<Record<MKey, number>>;
export type BodyKind = "women" | "men" | "";

/** Proportions of the mannequin (relative to the shoulder width) + words for the AI. */
export type BodyShape = { v: 1; torso: number; hem: number; waistband: number; leg: number; build: string };

export const FIELDS: { key: MKey; label: (k: BodyKind) => string; tip: string; range: [number, number] }[] = [
  { key: "height", label: () => "Height", tip: "Stand straight against a wall, barefoot. Measure from the floor to the top of your head.", range: [130, 215] },
  { key: "neck", label: () => "Neck", tip: "Around the base of your neck, where a shirt collar sits. Keep one finger under the tape.", range: [26, 55] },
  { key: "shoulders", label: () => "Shoulders", tip: "Across your back, from the tip of one shoulder bone to the other.", range: [30, 60] },
  { key: "chest", label: (k) => (k === "women" ? "Bust" : k === "men" ? "Chest" : "Chest / bust"), tip: "Around the fullest part of your chest, under your arms, keeping the tape level.", range: [70, 150] },
  { key: "waist", label: () => "Waist", tip: "Around your natural waist, the narrowest part above your belly button. Breathe out normally.", range: [55, 150] },
  { key: "hips", label: () => "Hips", tip: "Around the fullest part of your hips and bottom, feet together.", range: [75, 155] },
  { key: "arm", label: () => "Arm length", tip: "From the tip of your shoulder, over a slightly bent elbow, to your wrist bone.", range: [45, 80] },
  { key: "inseam", label: () => "Inside leg", tip: "From your crotch down the inside of your leg to the floor (or take it from trousers that fit you well).", range: [60, 100] },
  { key: "thigh", label: () => "Thigh", tip: "Around the fullest part of one thigh, just below the crotch.", range: [40, 85] },
];

/** Typical measurements, as a share of height. */
const TYPICAL: Record<"men" | "women", Record<Exclude<MKey, "height">, number> & { height: number }> = {
  men: { height: 178, neck: 0.22, shoulders: 0.258, chest: 0.56, waist: 0.483, hips: 0.56, arm: 0.36, inseam: 0.45, thigh: 0.32 },
  women: { height: 165, neck: 0.2, shoulders: 0.236, chest: 0.557, waist: 0.436, hips: 0.606, arm: 0.345, inseam: 0.461, thigh: 0.34 },
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

/** Every measurement, with gaps filled in and each one kept within realistic limits. */
/** Around-the-body measurements: these grow together with someone's size, not with their height. */
const AROUND: MKey[] = ["neck", "chest", "waist", "hips", "thigh"];

export function completeMeasurements(m: Measurements, kind: BodyKind) {
  const t = kind === "women" ? TYPICAL.women : kind === "men" ? TYPICAL.men
    : (Object.fromEntries(Object.keys(TYPICAL.men).map((k) => [k, (TYPICAL.men[k as MKey] + TYPICAL.women[k as MKey]) / 2])) as typeof TYPICAL.men);
  const ok = (k: MKey) => { const v = m[k]; const f = FIELDS.find((x) => x.key === k)!; return typeof v === "number" && v >= f.range[0] && v <= f.range[1] ? v : undefined; };
  const h = ok("height") ?? t.height;
  const full = { height: h } as Record<MKey, number>;
  // how much bigger or smaller than typical the measurements they did give are: a missing
  // waist is guessed from their bust and hips, not from their height alone
  const given = AROUND.map((k) => (ok(k) !== undefined ? Math.log(ok(k)! / (t[k] * h)) : null)).filter((v): v is number => v !== null);
  const size = given.length ? Math.exp(given.reduce((a, b) => a + b, 0) / given.length) : 1;
  for (const f of FIELDS) {
    if (f.key === "height") continue;
    const typical = t[f.key] * h;
    const guess = AROUND.includes(f.key) ? typical * size : f.key === "shoulders" ? typical * Math.sqrt(size) : typical;
    // common sense: within 70%–145% of what's typical for this height
    full[f.key] = clamp(ok(f.key) ?? guess, typical * 0.7, typical * 1.45);
  }
  return { full, typical: (k: MKey) => (k === "height" ? t.height : t[k] * h) };
}

/** The mannequin's proportions and a build description. Null when nothing was entered. */
export function shapeFrom(m: Measurements, kind: BodyKind): BodyShape | null {
  if (!Object.values(m).some((v) => typeof v === "number" && v > 0)) return null;
  const { full: b, typical } = completeMeasurements(m, kind);
  const sh = b.shoulders;
  const front = (circ: number) => circ / 2.67; // width of the body seen from the front, from a circumference
  const torso = clamp((b.height * 0.253) / sh, 0.8, 1.25);
  const hem = clamp((1.08 * front(Math.max(b.hips, b.waist * 1.02, b.chest * 0.92))) / sh, 0.7, 1.3);
  const waistband = clamp((1.036 * front(b.waist + 0.3 * (b.hips - b.waist))) / sh, 0.6, 1.2);
  const leg = clamp((b.inseam + 23.5) / sh, 1.8, 2.9);
  return { v: 1, torso: round(torso), hem: round(hem), waistband: round(waistband), leg: round(leg), build: buildWords(b, typical, kind) };
}

function buildWords(b: Record<MKey, number>, typical: (k: MKey) => number, kind: BodyKind) {
  const r = (k: MKey) => b[k] / typical(k);
  const who = kind === "women" ? "woman" : kind === "men" ? "man" : "person";
  const tall = kind === "women" ? [156, 175] : kind === "men" ? [168, 188] : [162, 182];
  const height = b.height < tall[0] ? (kind === "women" ? "petite" : "short") : b.height > tall[1] ? "tall" : "average-height";
  const traits: string[] = [];
  if (r("shoulders") > 1.06) traits.push("broad shoulders"); else if (r("shoulders") < 0.94) traits.push("narrow shoulders");
  if (kind === "women") {
    if (r("chest") > 1.07) traits.push("a full bust"); else if (r("chest") < 0.93) traits.push("a small bust");
    if (b.hips - b.waist >= 32) traits.push("a defined waist with curvy hips");
    else if (b.hips / b.chest > 1.12) traits.push("wider hips");
    else if (b.waist > b.hips * 0.92) traits.push("a straight waist");
  } else {
    if (r("chest") > 1.08) traits.push("a broad, muscular chest");
    if (b.waist >= b.chest * 0.98) traits.push("a fuller midsection");
    else if (b.waist < b.chest * 0.82) traits.push("a trim waist");
  }
  if (r("inseam") > 1.04) traits.push("long legs"); else if (r("inseam") < 0.96) traits.push("shorter legs");
  if (r("thigh") > 1.12) traits.push("strong thighs");
  const size = (r("waist") + r("hips")) / 2;
  const frame = size > 1.15 ? "a fuller, plus-size figure" : size < 0.9 ? "a slim build" : "";
  const list = [frame, ...traits].filter(Boolean);
  const joined = list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : list[0] ?? "a balanced build";
  return `${/^[aeiou]/.test(height) ? "an" : "a"} ${height} ${who} (about ${Math.round(b.height)} cm) with ${joined}`;
}

/** cm ↔ inches for the form and the tailor card. Inches land on the halves and quarters tailors
 *  use (36, 13.5, 31.25) instead of conversion leftovers like 35.98. */
export const toUnit = (cm: number, u: "cm" | "in") => {
  if (u === "cm") return Math.round(cm * 10) / 10;
  const inches = cm / 2.54, quarter = Math.round(inches * 4) / 4;
  return Math.abs(inches - quarter) < 0.025 ? quarter : Math.round(inches * 10) / 10;
};
export const fromUnit = (v: number, u: "cm" | "in") => (u === "cm" ? v : v * 2.54);

/** Height in feet and inches: 154 cm → { ft: 5, inch: 0.5 }. */
export function feetInches(cm: number) {
  let ft = Math.floor(cm / 30.48), inch = Math.round((cm / 2.54 - ft * 12) * 2) / 2;
  if (inch >= 12) { ft++; inch -= 12; }
  return { ft, inch };
}
export const fromFeetInches = (ft: number, inch: number) => (ft * 12 + inch) * 2.54;
export const feetInchesText = (cm: number) => { const { ft, inch } = feetInches(cm); return `${ft} ft ${inch} in`; };

/** How height is entered: cm, or feet and inches (separate from the other measurements). */
export type HeightUnits = "cm" | "ftin";
