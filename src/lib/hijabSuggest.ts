import type { Item } from "./types.ts";

// Hijab styles: which of your saved styles suits an outfit. Simple rules: how dressy the outfit
// is (everyday, work, dressy, sport), the hijab's fabric, and a nudge towards styles you haven't
// used lately so they all get a turn.

export type HijabStyle = {
  id: string; owner_id?: string; name: string; steps: string; photo_path: string | null;
  good_for: string[]; fabrics: string[]; pins: number | null; created_at?: string;
};
export const GOOD_FOR = [{ id: "everyday", label: "Everyday" }, { id: "work", label: "Work" }, { id: "dressy", label: "Dressy" }, { id: "sport", label: "Sport" }];
export const FABRICS = ["Chiffon", "Jersey", "Crinkle", "Modal", "Silk", "Satin", "Cotton", "Crepe", "Georgette", "Pleated"];

export const isHijab = (i: Pick<Item, "category" | "name">) => i.category === "accessory" && /\b(hijab|shayla|khimar|niqab|turban|al-?amira|underscarf|headscarf)\b/i.test(i.name);

/** What an outfit is dressed for, from its pieces. */
export function outfitOccasion(pieces: Pick<Item, "formality">[]): string {
  const f = pieces.map((p) => p.formality).filter(Boolean) as string[];
  if (f.includes("formal")) return "dressy";
  if (f.includes("sport")) return "sport";
  if (f.filter((x) => x === "smart casual").length >= Math.max(1, f.length / 2)) return "work";
  return "everyday";
}

/** The best style for these pieces, or null when you have none. `used`: style id → last day used. */
export function suggestStyle(styles: HijabStyle[], pieces: Item[], used: Map<string, string> = new Map()): HijabStyle | null {
  if (!styles.length) return null;
  const occasion = outfitOccasion(pieces);
  const hijab = pieces.find(isHijab);
  const fabric = hijab ? `${hijab.material ?? ""} ${hijab.name}`.toLowerCase() : "";
  let best: { s: HijabStyle; score: number } | null = null;
  for (const s of styles) {
    let score = 0;
    if (s.good_for.includes(occasion)) score += 3;
    else if (s.good_for.length) score -= 1;
    if (fabric && s.fabrics.some((f) => fabric.includes(f.toLowerCase()))) score += 2;
    if (occasion === "sport" && (s.pins ?? 0) === 0) score += 1; // no pins for the gym
    const last = used.get(s.id);
    score += last ? Math.min(1.5, (Date.now() - Date.parse(`${last}T12:00:00`)) / (14 * 864e5)) : 1.5; // a turn for the others
    if (!best || score > best.score) best = { s, score };
  }
  return best!.s;
}
