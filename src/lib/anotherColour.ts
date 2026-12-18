import type { Item } from "./types.ts";

// "Another colour": the same piece in a different colour. Take a photo of the new one and
// everything but the colour and the picture is copied from the first: name (with the new
// colour), category, brand, size, fabric, pattern, how dressy, seasons, tags, care and notes.

type Like = Pick<Item, "name" | "color" | "category" | "brand" | "size" | "material" | "pattern" | "formality" | "care" | "seasons" | "tags">;
type Card = { name: string; color: string; category: string; brand?: string; size?: string; material?: string; pattern?: string; formality?: string; care?: string; seasons: string[]; tags?: string[] };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "Black linen shirt" (black) → "White linen shirt" (white). No colour in the name: put it first. */
export function recolourName(name: string, oldColour: string | null, newColour: string): string {
  const c = newColour.trim();
  if (!c) return name;
  if (oldColour?.trim()) {
    const re = new RegExp(`\\b${esc(oldColour.trim())}\\b`, "i");
    if (re.test(name)) {
      const at = name.search(re);
      const swapped = name.replace(re, at === 0 ? cap(c) : c.toLowerCase());
      return swapped.trim();
    }
  }
  if (new RegExp(`\\b${esc(c)}\\b`, "i").test(name)) return name; // already says it
  return `${cap(c)} ${name.charAt(0).toLowerCase()}${name.slice(1)}`.trim();
}

/** A found piece, filled in from the piece it's another colour of. Keeps its own colour and photo. */
export function fromTemplate<C extends Card>(c: C, t: Like): C {
  return {
    ...c,
    name: recolourName(t.name, t.color, c.color),
    category: t.category as C["category"],
    brand: t.brand ?? c.brand,
    size: t.size ?? c.size,
    material: t.material ?? c.material,
    pattern: t.pattern ?? c.pattern,
    formality: t.formality ?? c.formality,
    care: t.care ?? c.care,
    seasons: t.seasons?.length ? [...t.seasons] : c.seasons,
    tags: t.tags?.length ? [...t.tags] : c.tags,
  };
}
