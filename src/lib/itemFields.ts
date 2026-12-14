// Which details make sense for a piece, and what they're called. A watch has a case size and a
// metal, not a fabric and a clothing size, and it never goes in the wash; shoes have a shoe size;
// a hijab has a fabric but no size. Worked out from the category, and the name where the category
// is broad ("Jewellery & watches", "Accessories"). Anything already filled in is always shown,
// so nothing that was saved disappears.

import type { Item } from "./types";

type Field = { label: string; placeholder: string };
export type ItemFields = {
  material: Field;
  pattern: boolean;
  size: Field | null;
  /** show "Goes in the wash after wearing" */
  wash: boolean;
  care: string;
  /** the label-scan button, where pieces have a label to scan */
  scan: string | null;
  notes: string;
};

const has = (name: string, ...words: string[]) => new RegExp(`\\b(${words.join("|")})`, "i").test(name);

const CLOTHES: ItemFields = {
  material: { label: "Fabric", placeholder: "Cotton" }, pattern: true,
  size: { label: "Size", placeholder: "M, 38" }, wash: true,
  care: "Machine wash 30°C", scan: "Scan the label to fill these in", notes: "Where it's from, how it fits…",
};
const KEEP_DRY = "Keep dry, polish gently";
const jewellery = (size: Field | null): ItemFields => ({
  material: { label: "Metal or material", placeholder: "18k gold, silver" }, pattern: false, size, wash: false,
  care: KEEP_DRY, scan: null, notes: "Where it's from, a gift, the stone…",
});

export function itemFields(i: Pick<Item, "category" | "name">): ItemFields {
  const n = i.name ?? "";
  switch (i.category) {
    case "top": case "bottom": case "dress": case "outerwear":
      return CLOTHES;
    case "shoes":
      return {
        material: { label: "Material", placeholder: "Leather, suede" }, pattern: false,
        size: { label: "Shoe size", placeholder: "EU 38" }, wash: false,
        care: "Wipe clean", scan: "Scan the label inside to fill these in", notes: "Where they're from, how they fit…",
      };
    case "bag":
      return {
        material: { label: "Material", placeholder: "Leather" }, pattern: true, size: null, wash: false,
        care: "Keep stuffed, out of the sun", scan: null, notes: "Where it's from, what fits inside…",
      };
    case "jewelry":
      if (has(n, "watch", "smartwatch")) return { ...jewellery({ label: "Case size", placeholder: "40 mm" }), material: { label: "Case and strap", placeholder: "Steel, leather strap" }, care: "Water resistant to 50 m" };
      if (has(n, "rings?")) return jewellery({ label: "Ring size", placeholder: "7 or 54" });
      if (has(n, "bracelets?", "bangles?", "cuffs?", "kada", "kara")) return jewellery({ label: "Size", placeholder: "2.6, 18 cm" });
      if (has(n, "necklaces?", "chains?", "pendants?", "chokers?", "lockets?")) return jewellery({ label: "Length", placeholder: "45 cm" });
      if (has(n, "earrings?", "studs?", "hoops?", "jhumkas?")) return jewellery(null);
      return jewellery({ label: "Size", placeholder: "Optional" });
    case "accessory":
      // fabric ones: hijabs, scarves, dupattas… (they're washed)
      if (has(n, "hijabs?", "scarf", "scarves", "shawls?", "stoles?", "dupattas?", "shaylas?", "niqabs?", "khimars?", "bandanas?", "under ?scarf", "inner ?cap", "socks?", "gloves?", "ties?", "pocket squares?")) {
        return { ...CLOTHES, size: has(n, "socks?", "gloves?") ? { label: "Size", placeholder: "M" } : null, care: "Hand wash cold", notes: "Where it's from, how you wear it…" };
      }
      if (has(n, "belts?")) return { material: { label: "Material", placeholder: "Leather" }, pattern: false, size: { label: "Size", placeholder: "90 cm, M" }, wash: false, care: "Wipe clean", scan: null, notes: "Where it's from…" };
      if (has(n, "hats?", "caps?", "beanies?", "berets?", "fedoras?")) return { material: { label: "Material", placeholder: "Wool, straw" }, pattern: true, size: { label: "Size", placeholder: "57 cm, M" }, wash: false, care: "Spot clean", scan: null, notes: "Where it's from…" };
      if (has(n, "sunglasses", "glasses", "spectacles", "eyewear")) return { material: { label: "Frame", placeholder: "Acetate, metal" }, pattern: false, size: null, wash: false, care: "Keep in the case", scan: null, notes: "Where they're from, the lens…" };
      return { material: { label: "Material", placeholder: "Leather, silk" }, pattern: true, size: null, wash: false, care: "Spot clean", scan: null, notes: "Where it's from…" };
    default:
      return { ...CLOTHES, material: { label: "Material", placeholder: "Cotton, leather" }, size: { label: "Size", placeholder: "Optional" } };
  }
}

/** "Fabric, pattern, style, seasons, tags, care and notes." for the More details panel. */
export function detailsHint(f: ItemFields, show: { pattern: boolean }) {
  const parts = [f.material.label.toLowerCase(), show.pattern && "pattern", "style", "seasons", "tags", "care", "notes"].filter(Boolean) as string[];
  const text = `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}.`;
  return text[0].toUpperCase() + text.slice(1);
}
