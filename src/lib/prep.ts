import type { Item } from "./types.ts";

// Tonight's prep: for tomorrow's planned outfit, what to do this evening. Iron or steam the pieces
// whose fabric creases, wash what's in the wash, collect what's at the tailor, bring out what's in
// storage. Read from what HangTag already knows (fabric, care label, the wash, repairs, storage).

export type PrepTask = { id: string; kind: "wash" | "fix" | "storage" | "iron" | "steam" | "leaving"; text: string; item: Item };

const CREASES = /\b(linen|cotton|poplin|oxford|silk|satin|chiffon|georgette|crepe|cr[eê]pe|organza|rayon|viscose|taffeta|voile|lawn|chambray|seersucker|nidha|nida)\b/i;
const NO_CREASE = /\b(knit|knitted|jersey|fleece|sweat|sweatshirt|hoodie|denim|jeans|lycra|spandex|elastane|leggings|crinkle|crinkled|pleated|plisse|plissé|scuba|neoprene|nylon|puffer|down|leather|suede|wool coat|sport|gym|activewear)\b/i;
const DELICATE = /\b(silk|satin|chiffon|georgette|organza|taffeta|voile|velvet)\b/i;
const the = (i: Pick<Item, "name">) => `the ${i.name.charAt(0).toLowerCase()}${i.name.slice(1)}`;
const FABRIC_KINDS = new Set(["top", "bottom", "dress", "outerwear", "accessory"]);

/** "iron", "steam" or null: from the fabric, name, tags and care label. */
export function pressing(i: Pick<Item, "category" | "name" | "material" | "tags" | "care" | "formality">): "iron" | "steam" | null {
  if (!FABRIC_KINDS.has(i.category)) return null;
  if (i.category === "accessory" && !/\b(hijab|shayla|scarf|dupatta|shawl|khimar)\b/i.test(i.name)) return null;
  const text = [i.material, i.name, ...(i.tags ?? [])].filter(Boolean).join(" ");
  if (/do not iron|don't iron|no iron/i.test(i.care ?? "")) return DELICATE.test(text) ? "steam" : null;
  if (NO_CREASE.test(text) || i.formality === "sport" || i.formality === "lounge") return null;
  if (!CREASES.test(text)) return null;
  return DELICATE.test(text) ? "steam" : "iron";
}

export function prepFor(pieces: Item[]): PrepTask[] {
  const tasks: PrepTask[] = [];
  for (const i of pieces) {
    if (i.repair_since) tasks.push({ id: `fix:${i.id}`, kind: "fix", item: i, text: `Collect ${the(i)}: it's being fixed` });
    else if (i.in_wash_since) tasks.push({ id: `wash:${i.id}`, kind: "wash", item: i, text: `Wash and dry ${the(i)}: it's in the wash` });
    else if (i.stored_at) tasks.push({ id: `storage:${i.id}`, kind: "storage", item: i, text: `Bring ${the(i)} out of storage` });
    else if (i.leaving) tasks.push({ id: `leaving:${i.id}`, kind: "leaving", item: i, text: `${i.name} is set aside to ${i.leaving === "sell" ? "sell" : i.leaving === "give" ? "give away" : "donate"}` });
    const p = pressing(i);
    if (p) tasks.push({ id: `${p}:${i.id}`, kind: p, item: i, text: `${p === "iron" ? "Iron" : "Steam"} ${the(i)}` });
  }
  return tasks;
}

/** One line for the evening notification: "Iron the linen shirt, collect the jeans and 1 more." */
export function prepLine(tasks: PrepTask[]): string {
  const short = tasks.map((t) => {
    const n = the(t.item);
    return t.kind === "fix" ? `collect ${n}` : t.kind === "wash" ? `wash ${n}` : t.kind === "storage" ? `bring out ${n}` : t.kind === "leaving" ? `${n} is set aside` : `${t.kind} ${n}`;
  });
  const first = short.slice(0, 2).join(", ");
  const line = short.length > 2 ? `${first} and ${short.length - 2} more` : short.length === 2 ? short.join(" and ") : first;
  return line.charAt(0).toUpperCase() + line.slice(1) + ".";
}
