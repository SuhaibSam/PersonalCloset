"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { DEFAULT_SHAPE, type MannequinShape } from "./config";

// The wearer's mannequin proportions (from their body measurements), cached per person.
const cache = new Map<string, Promise<MannequinShape>>();
const listeners = new Set<() => void>();

function load(uid: string) {
  let p = cache.get(uid);
  if (!p) {
    p = Promise.resolve(supabase().rpc("body_shape", { uid })).then(({ data, error }) => {
      const s = data as Partial<MannequinShape> | null;
      if (error || !s || typeof s.torso !== "number") return DEFAULT_SHAPE;
      return { torso: s.torso, hem: s.hem ?? DEFAULT_SHAPE.hem, waistband: s.waistband ?? DEFAULT_SHAPE.waistband, leg: s.leg ?? DEFAULT_SHAPE.leg };
    }).catch(() => DEFAULT_SHAPE);
    cache.set(uid, p);
  }
  return p;
}

/** Call after someone changes their measurements, so every look redraws. */
export function forgetShape(uid: string) {
  cache.delete(uid);
  listeners.forEach((f) => f());
}

export function useWearerShape(uid?: string | null): MannequinShape {
  const [shape, setShape] = useState<MannequinShape>(DEFAULT_SHAPE);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const f = () => setTick((t) => t + 1);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);
  useEffect(() => {
    if (!uid) { setShape(DEFAULT_SHAPE); return; }
    let alive = true;
    load(uid).then((s) => { if (alive) setShape(s); });
    return () => { alive = false; };
  }, [uid, tick]);
  return shape;
}
