// Quick checks of the app's own maths (run by .github/workflows/checks.yml).
import { test } from "node:test";
import assert from "node:assert/strict";
import { feetInches, fromFeetInches, fromUnit, toUnit } from "../src/lib/body.ts";
import { coloursFromName, swatch } from "../src/lib/colourNames.ts";

test("inches come back exactly as typed", () => {
  for (let t = 5; t <= 70; t = Math.round((t + 0.05) * 100) / 100) {
    for (const typed of [Math.round(t * 10) / 10, Math.round(t * 4) / 4]) {
      const saved = Math.round(fromUnit(typed, "in") * 100) / 100;
      assert.equal(toUnit(saved, "in"), typed, `${typed} in`);
    }
  }
});

test("cm come back exactly as typed", () => {
  for (let c = 20; c < 220; c = Math.round((c + 0.1) * 10) / 10) assert.equal(toUnit(Math.round(c * 100) / 100, "cm"), c);
});

test("older saved numbers show cleanly", () => {
  assert.deepEqual([91.4, 34.3, 53.3, 17.8].map((c) => toUnit(c, "in")), [36, 13.5, 21, 7]);
});

test("feet and inches", () => {
  assert.deepEqual(feetInches(154), { ft: 5, inch: 0.5 });
  assert.equal(Math.round(fromFeetInches(5, 1) * 10) / 10, 154.9);
});

test("colour dots follow the colour's name", () => {
  assert.deepEqual(coloursFromName("Black"), ["#111111"]);
  assert.deepEqual(coloursFromName("mustard yellow"), coloursFromName("mustard"));
  assert.deepEqual(coloursFromName("emerald green"), coloursFromName("emerald"));
  assert.equal(coloursFromName("black and white")?.length, 2);
  assert.match(swatch({ color: "navy/white" }) ?? "", /^linear-gradient/);
  assert.equal(swatch({ color: "floral print", color_hex: "#abcdef" }), "#abcdef");
  assert.equal(swatch({ color: null, color_hex: null }), null);
});

// ── Seasonal storage ──
import { available, seasonChange, seasonNow } from "../src/lib/seasons.ts";
import { finishTheLook, hsl, isNeutral, missingSlots } from "../src/lib/finishLook.ts";
import { personality, wrapped, wrappedYear } from "../src/lib/wrapped.ts";
import { pageName, rating, validVital } from "../src/lib/vitals.ts";
import type { Item, OutfitWear } from "../src/lib/types.ts";

let n = 0;
const piece = (o: Partial<Item>): Item => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, owner_id: "me", name: "Piece", category: "top", color: null, color_hex: null,
  seasons: [], tags: [], notes: "", image_path: "me/x.png", original_path: null, studio_path: null, use_studio: false, is_private: false,
  favorite: false, brand: null, size: null, material: null, pattern: null, formality: null, care: null, ai_description: null,
  back_path: null, back_original_path: null, wear_count: 0, last_worn: null, created_at: "2026-01-05T10:00:00Z", ...o,
});

test("seasons follow the hemisphere", () => {
  assert.equal(seasonNow(new Date(2026, 6, 10), "Asia/Dubai"), "summer");
  assert.equal(seasonNow(new Date(2026, 6, 10), "Australia/Sydney"), "winter");
  assert.equal(seasonNow(new Date(2026, 0, 10), "Europe/London"), "winter");
  assert.equal(seasonNow(new Date(2026, 3, 10), "America/Sao_Paulo"), "autumn");
});

test("stored, washing and leaving pieces aren't available", () => {
  assert.equal(available(piece({})), true);
  assert.equal(available(piece({ stored_at: "2026-10-01" })), false);
  assert.equal(available(piece({ in_wash_since: "2026-10-01" })), false);
  assert.equal(available(piece({ leaving: "donate" })), false);
});

test("change of season: bring out what's in season, put away what's far out of season", () => {
  const coat = piece({ name: "Coat", seasons: ["winter"], stored_at: "2026-04-01" });
  const linen = piece({ name: "Linen", seasons: ["summer"] });
  const spring = piece({ name: "Light jacket", seasons: ["spring"] }); // next season: stays out
  const always = piece({ name: "Jeans", seasons: [] });
  const { bringOut, putAway } = seasonChange([coat, linen, spring, always], "winter");
  assert.deepEqual(bringOut.map((i) => i.name), ["Coat"]);
  assert.deepEqual(putAway.map((i) => i.name), ["Linen"]);
});

// ── Finish the look ──
test("colours: hex to hue, and neutrals", () => {
  assert.deepEqual(hsl("#ff0000"), { h: 0, s: 1, l: 0.5 });
  assert.equal(hsl("nope"), null);
  assert.equal(isNeutral(piece({ color: "Black" })), true);
  assert.equal(isNeutral(piece({ color: "camel" })), true);
  assert.equal(isNeutral(piece({ color: "Emerald green" })), false);
});

test("finish the look suggests what's missing, matching and available", () => {
  const top = piece({ category: "top", color: "emerald green", formality: "formal" });
  const skirt = piece({ category: "bottom", color: "black", formality: "formal" });
  const heels = piece({ category: "shoes", color: "black", formality: "formal", name: "Heels" });
  const trainers = piece({ category: "shoes", color: "orange", formality: "sport", name: "Trainers" });
  const washing = piece({ category: "shoes", color: "black", formality: "formal", in_wash_since: "2026-12-01", name: "Washing" });
  const greenBag = piece({ category: "bag", color: "green", name: "Green bag" });
  assert.deepEqual(missingSlots([top, skirt]), ["shoes", "bag", "accessory", "jewelry"]);
  const got = finishTheLook([top, skirt], [top, skirt, heels, trainers, washing, greenBag], "winter");
  const shoes = got.find((g) => g.slot === "shoes")!;
  assert.equal(shoes.picks[0].item.name, "Heels");
  assert.ok(!shoes.picks.some((p) => p.item.name === "Washing"), "pieces in the wash aren't suggested");
  assert.ok(!shoes.picks.some((p) => p.item.name === "Trainers"), "sporty orange trainers don't go with a formal look");
  assert.equal(got.find((g) => g.slot === "bag")!.picks[0].why, "matches a colour in the outfit");
  assert.ok(!got.some((g) => g.slot === "jewelry"), "no slot without anything to suggest");
  assert.deepEqual(finishTheLook([top, skirt, heels], [heels], "winter").map((g) => g.slot), []);
});

// ── HangTag Wrapped ──
test("wrapped: days, outfits, most worn, colours and rediscovered", () => {
  const tee = piece({ name: "Tee", color: "white", wear_count: 9 });
  const jeans = piece({ name: "Jeans", category: "bottom", color: "navy", wear_count: 4 });
  const scarf = piece({ name: "Scarf", category: "accessory", color: "red", created_at: "2025-03-01T00:00:00Z" });
  const old = piece({ name: "Old", created_at: "2024-01-01T00:00:00Z" });
  const wear = (day: string, ids: string[], event = ""): OutfitWear => ({ id: day, owner_id: "me", outfit_id: null, day, title: "", event, people: [], item_ids: ids, created_at: day });
  const wears = [wear("2026-03-01", [tee.id, jeans.id], "Work"), wear("2026-03-02", [tee.id], "work"), wear("2026-05-10", [tee.id, jeans.id])];
  const log = [{ item_id: scarf.id, day: "2025-12-01" }, { item_id: scarf.id, day: "2026-04-01" }, { item_id: tee.id, day: "2026-03-01" }];
  const w = wrapped([tee, jeans, scarf, old], wears, log, 2026);
  assert.equal(w.days, 4);                       // 1 Mar, 2 Mar, 1 Apr, 10 May
  assert.equal(w.outfits, 3);
  assert.equal(w.busiestMonth, "March");
  assert.equal(w.topPieces[0].item.name, "Tee");
  assert.equal(w.topPieces[0].times, 3);         // the log and the outfit on 1 March count once
  assert.equal(w.colours[0].name, "White");
  assert.equal(w.rediscovered?.item.name, "Scarf");
  assert.equal(w.rediscovered?.gap, 121);
  assert.equal(w.occasion, "work");
  assert.equal(w.added, 2);
  assert.deepEqual(w.unworn.map((i) => i.name), ["Old"]);
  assert.equal(w.enough, true);
});

test("wrapped with nothing worn", () => {
  const w = wrapped([piece({})], [], [], 2026);
  assert.equal(w.enough, false);
  assert.equal(w.topPieces.length, 0);
  assert.equal(personality([], new Map(), []).title, "The fresh start");
});

test("wrapped shows in December and January", () => {
  assert.equal(wrappedYear(new Date(2026, 11, 16)), 2026);
  assert.equal(wrappedYear(new Date(2027, 0, 5)), 2026);
  assert.equal(wrappedYear(new Date(2026, 5, 1)), null);
});

// ── App speed report ──
test("page names never carry ids or people's names", () => {
  assert.equal(pageName("/item/3f2a9c1e-1111-4222-8333-444455556666?x=1"), "/item/:id");
  assert.equal(pageName("/u/sara"), "/u/:name");
  assert.equal(pageName("/share/someone/abc"), "/share/:name/abc");
  assert.equal(pageName("/outfits/edit"), "/outfits/edit");
  assert.equal(pageName("/polls/123"), "/polls/:id");
  assert.equal(pageName("/x/<script>"), "/x/:id");
});

test("speed measurements are checked", () => {
  assert.deepEqual(validVital({ page: "/today", metric: "LCP", value: 1234.5678, device: "phone", app: true }), { page: "/today", metric: "LCP", value: 1234.568, device: "phone", app: true });
  assert.equal(validVital({ page: "/today", metric: "XSS", value: 1, device: "phone" }), null);
  assert.equal(validVital({ page: "/today", metric: "LCP", value: -1, device: "phone" }), null);
  assert.equal(validVital({ page: "/today", metric: "LCP", value: 1e9, device: "phone" }), null);
  assert.equal(validVital({ page: "/today", metric: "LCP", value: 1, device: "fridge" }), null);
  assert.equal(validVital("nope"), null);
  assert.equal(rating("LCP", 2000), "good");
  assert.equal(rating("INP", 300), "needs work");
  assert.equal(rating("CLS", 0.3), "poor");
});

// ── Search in plain words ──
import { parseSearch, searchItems } from "../src/lib/search.ts";
import { closetGaps } from "../src/lib/gaps.ts";
import { orphans, styleIt } from "../src/lib/styleIt.ts";

test("plain-words search understands kinds, colours, occasions and states", () => {
  const w = parseSearch("green dress for a wedding");
  assert.deepEqual(w.categories, ["dress"]);
  assert.deepEqual(w.colours.map((c) => c.word), ["green"]);
  assert.ok(w.formality.includes("formal"));
  assert.deepEqual(parseSearch("something warm and black").colours.map((c) => c.word), ["black"]);
  assert.equal(parseSearch("something warm and black").warm, true);
  assert.deepEqual(parseSearch("dark green abaya").colours.map((c) => c.word), ["dark green"]);
  assert.deepEqual(parseSearch("summer tops I haven't worn").states, ["unworn"]);
  assert.deepEqual(parseSearch("linen trousers").words, ["linen"]);
  assert.deepEqual(parseSearch("zara").labels, []);
});

test("plain-words search finds the right pieces", () => {
  const items = [
    piece({ name: "Emerald satin gown", category: "dress", color: "emerald green", formality: "formal" }),
    piece({ name: "Green cotton dress", category: "dress", color: "green", formality: "casual" }),
    piece({ name: "Black wool coat", category: "outerwear", color: "black", seasons: ["winter"] }),
    piece({ name: "Black tee", category: "top", color: "black", seasons: ["summer"] }),
    piece({ name: "Linen trousers", category: "bottom", color: "beige", material: "linen" }),
    piece({ name: "Navy chinos", category: "bottom", color: "navy" }),
    piece({ name: "Zara blazer", category: "outerwear", color: "navy", brand: "Zara" }),
  ];
  const names = (q: string) => searchItems(items, q).map((i) => i.name);
  assert.deepEqual(names("green dress for a wedding"), ["Emerald satin gown"]);
  assert.deepEqual(names("something warm and black"), ["Black wool coat"]);
  assert.deepEqual(names("linen trousers"), ["Linen trousers"]);
  assert.deepEqual(names("silk trousers").sort(), ["Linen trousers", "Navy chinos"]); // nothing silk: all the trousers
  assert.deepEqual(names("zara"), ["Zara blazer"]);
  assert.deepEqual(names("purple shoes"), []);
  assert.equal(names("").length, items.length);
});

// ── Style it 5 ways, orphans, closet gaps ──
test("style it makes different looks around one piece, from what's available", () => {
  const top = piece({ name: "Green top", category: "top", color: "emerald green", formality: "smart casual" });
  const closet = [top,
    piece({ name: "Navy jeans", category: "bottom", color: "navy", formality: "casual" }),
    piece({ name: "Black trousers", category: "bottom", color: "black", formality: "formal" }),
    piece({ name: "Beige skirt", category: "bottom", color: "beige", formality: "smart casual" }),
    piece({ name: "Washing skirt", category: "bottom", color: "black", in_wash_since: "2026-12-01" }),
    piece({ name: "Fixing skirt", category: "bottom", color: "white", repair_since: "2026-12-01" }),
    piece({ name: "Orange joggers", category: "bottom", color: "orange", formality: "sport" }),
    piece({ name: "White trainers", category: "shoes", color: "white", formality: "sport" }),
    piece({ name: "Black heels", category: "shoes", color: "black", formality: "formal" }),
  ];
  const looks = styleIt(top, closet, "winter");
  assert.ok(looks.length >= 3, `only ${looks.length} looks`);
  assert.ok(looks.every((l) => l.pieces[0].id === top.id && l.pieces.some((p) => p.category === "bottom")));
  const used = looks.flatMap((l) => l.pieces.map((p) => p.name));
  assert.ok(!used.includes("Washing skirt") && !used.includes("Fixing skirt"), "nothing in the wash or being fixed");
  assert.ok(!used.includes("Orange joggers"), "no clashing colours");
  assert.equal(new Set(looks.map((l) => l.pieces.map((p) => p.id).sort().join())).size, looks.length, "five different looks");
  assert.ok(looks[looks.length - 1].pieces.some((p) => p.name === "Black trousers"), "the dressiest look uses the dressy trousers");
});

test("orphans and gaps", () => {
  const closet = [
    piece({ name: "Orange top", category: "top", color: "orange" }),
    piece({ name: "Teal top", category: "top", color: "teal" }),
    piece({ name: "White top", category: "top", color: "white" }),
    piece({ name: "Pink top", category: "top", color: "pink" }),
    piece({ name: "Red top", category: "top", color: "red" }),
    piece({ name: "Lilac top", category: "top", color: "lilac" }),
    piece({ name: "Purple skirt", category: "bottom", color: "purple" }),
  ];
  assert.ok(orphans(closet).some((o) => o.item.name === "Orange top" && o.why === "No bottoms go with it"));
  const { gaps, balance } = closetGaps(closet);
  assert.match(balance[0].text, /6 tops but only 1 bottom/);
  assert.equal(gaps[0].category, "bottom");
  assert.ok(gaps[0].goesWith.length >= 5);
  assert.ok(!gaps.some((g) => g.colour === "purple"), "nothing you already have");
});

// ── Another colour, Tonight's prep, Hijab styles ──
import { fromTemplate, recolourName } from "../src/lib/anotherColour.ts";
import { pressing, prepFor, prepLine } from "../src/lib/prep.ts";
import { isHijab, outfitOccasion, suggestStyle, type HijabStyle } from "../src/lib/hijabSuggest.ts";

test("another colour: the name takes the new colour, the details are copied", () => {
  assert.equal(recolourName("Black linen shirt", "black", "white"), "White linen shirt");
  assert.equal(recolourName("Dusty pink chiffon hijab", "dusty pink", "navy"), "Navy chiffon hijab");
  assert.equal(recolourName("Oversized tee in black", "Black", "olive green"), "Oversized tee in olive green");
  assert.equal(recolourName("Linen shirt", null, "white"), "White linen shirt");
  assert.equal(recolourName("Navy blazer", null, "navy"), "Navy blazer");
  const first = piece({ name: "Black linen shirt", color: "black", category: "top", brand: "Zara", size: "M", material: "linen", formality: "smart casual", seasons: ["summer"], tags: ["long sleeve"] });
  const found = { name: "Shirt", color: "white", category: "other", seasons: [], tags: ["button"], brand: undefined as string | undefined, cutout: "photo" };
  const c = fromTemplate(found, first);
  assert.equal(c.name, "White linen shirt");
  assert.equal(c.color, "white");
  assert.equal(c.cutout, "photo");
  assert.deepEqual([c.category, c.brand, c.size, c.material, c.formality], ["top", "Zara", "M", "linen", "smart casual"]);
  assert.deepEqual(c.seasons, ["summer"]);
  c.seasons.push("winter");
  assert.deepEqual(first.seasons, ["summer"], "copies, not shared lists");
});

test("tonight's prep: what to iron, steam, wash, collect or bring out", () => {
  assert.equal(pressing(piece({ category: "top", name: "White linen shirt" })), "iron");
  assert.equal(pressing(piece({ category: "dress", name: "Satin slip dress" })), "steam");
  assert.equal(pressing(piece({ category: "accessory", name: "Black chiffon hijab" })), "steam");
  assert.equal(pressing(piece({ category: "accessory", name: "Crinkle chiffon hijab" })), null, "crinkle is meant to be creased");
  assert.equal(pressing(piece({ category: "top", name: "Cotton jersey tee" })), null);
  assert.equal(pressing(piece({ category: "bottom", name: "Blue jeans", material: "cotton denim" })), null);
  assert.equal(pressing(piece({ category: "shoes", name: "Cotton canvas sneakers" })), null);
  assert.equal(pressing(piece({ category: "top", name: "Silk blouse", care: "Do not iron" })), "steam");
  assert.equal(pressing(piece({ category: "top", name: "Cotton shirt", care: "Do not iron" })), null);
  const tasks = prepFor([
    piece({ name: "Linen shirt", category: "top" }),
    piece({ name: "Jeans", category: "bottom", in_wash_since: "2026-12-17" }),
    piece({ name: "Abaya", category: "dress", material: "crepe", repair_since: "2026-12-10" }),
    piece({ name: "Boots", category: "shoes", stored_at: "2026-05-01" }),
    piece({ name: "Sneakers", category: "shoes" }),
  ]);
  assert.deepEqual(tasks.map((t) => t.kind), ["iron", "wash", "fix", "iron", "storage"]);
  assert.equal(tasks[0].text, "Iron the linen shirt");
  assert.equal(prepLine(tasks), "Iron the linen shirt, wash the jeans and 3 more.");
  assert.equal(prepLine(tasks.slice(0, 2)), "Iron the linen shirt and wash the jeans.");
  assert.deepEqual(prepFor([piece({ name: "Sneakers", category: "shoes" })]), []);
});

test("hijab styles: the right style for the outfit", () => {
  const st = (o: Partial<HijabStyle>): HijabStyle => ({ id: o.name!, name: o.name!, steps: "", photo_path: null, good_for: [], fabrics: [], pins: null, ...o });
  const styles = [st({ name: "Everyday wrap", good_for: ["everyday"], fabrics: ["Jersey"] }), st({ name: "Wedding drape", good_for: ["dressy"], fabrics: ["Chiffon", "Silk"], pins: 3 }), st({ name: "Gym", good_for: ["sport"], pins: 0 })];
  const hijab = piece({ category: "accessory", name: "Ivory chiffon hijab" });
  assert.equal(isHijab(hijab), true);
  assert.equal(isHijab(piece({ category: "accessory", name: "Silk scarf" })), false);
  assert.equal(outfitOccasion([piece({ formality: "formal" }), piece({ formality: "casual" })]), "dressy");
  assert.equal(suggestStyle(styles, [hijab, piece({ category: "dress", formality: "formal" })])?.name, "Wedding drape");
  assert.equal(suggestStyle(styles, [piece({ category: "accessory", name: "Black jersey hijab" }), piece({ formality: "casual" })])?.name, "Everyday wrap");
  assert.equal(suggestStyle(styles, [piece({ formality: "sport" })])?.name, "Gym");
  assert.equal(suggestStyle([], [hijab]), null);
  // used yesterday: another good one gets a turn
  const two = [st({ name: "A", good_for: ["everyday"] }), st({ name: "B", good_for: ["everyday"] })];
  const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  assert.equal(suggestStyle(two, [piece({ formality: "casual" })], new Map([["A", yesterday]]))?.name, "B");
});

test("closet gaps suit whose closet it is", () => {
  const mens = [
    piece({ name: "White shirt", category: "top", color: "white" }), piece({ name: "Navy polo", category: "top", color: "navy" }),
    piece({ name: "Grey tee", category: "top", color: "grey" }), piece({ name: "Olive overshirt", category: "top", color: "olive" }),
    piece({ name: "Light blue oxford", category: "top", color: "light blue" }), piece({ name: "Black tee", category: "top", color: "black" }),
    piece({ name: "Beige chinos", category: "bottom", color: "beige" }), piece({ name: "White trainers", category: "shoes", color: "white" }),
  ];
  for (const body of ["men", ""] as const) {
    const { gaps, balance } = closetGaps(mens, 10, body);
    const text = [...gaps.map((g) => `${g.kind} ${g.why}`), ...balance.map((b) => b.text)].join(" | ");
    assert.ok(!/skirt|bag|hijab|scarf|jewellery|blush|nude|flats/i.test(text), `no womenswear for men (${body || "worked out"}): ${text}`);
    assert.ok(gaps.some((g) => g.category === "bottom" && /trousers$/.test(g.kind)), "trousers suggested");
  }
  // a man who does carry a bag can still get bag ideas
  const withBag = [...mens, piece({ name: "Black backpack", category: "bag", color: "black" })];
  assert.ok(closetGaps(withBag, 10, "men").gaps.every((g) => g.category !== "bag" || /^A (black|brown) bag$/.test(g.kind)));
  // a women's closet (set, or worked out from a dress) keeps the full list
  const womens = [...mens, piece({ name: "Floral dress", category: "dress", color: "pink" })];
  assert.ok(closetGaps(womens, 10, "").gaps.some((g) => /skirt|bag|hijab/i.test(g.kind)));
  assert.ok(closetGaps(mens, 10, "women").gaps.some((g) => /skirt|bag|hijab/i.test(g.kind)), "the setting wins");
});
