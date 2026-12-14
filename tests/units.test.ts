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
