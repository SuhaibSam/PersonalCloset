"use client";

import { useReportWebVitals } from "next/web-vitals";
import { useEffect, useRef } from "react";
import { isNativeApp } from "@/lib/native";
import { deviceKind, METRICS, type MetricName, type Vital } from "@/lib/vitals";

// App speed report: collects this visit's page-speed measurements and sends them in one go when
// the page is hidden (switching app, closing the tab). Signed-in people only, no names attached.

export function SpeedReporter({ token }: { token: string }) {
  const queue = useRef<Vital[]>([]);
  const tokenRef = useRef(token);
  useEffect(() => { tokenRef.current = token; }, [token]);

  useReportWebVitals((m) => {
    if (!(METRICS as readonly string[]).includes(m.name) || queue.current.length >= 30) return;
    queue.current.push({ page: location.pathname, metric: m.name as MetricName, value: m.value, device: deviceKind(), app: isNativeApp() });
  });

  useEffect(() => {
    const send = () => {
      if (document.visibilityState !== "hidden" || !queue.current.length || !tokenRef.current) return;
      const batch = queue.current.splice(0, 30);
      fetch("/api/vitals", {
        method: "POST", keepalive: true,
        headers: { "content-type": "application/json", authorization: `Bearer ${tokenRef.current}` },
        body: JSON.stringify({ vitals: batch }),
      }).catch(() => { /* speed numbers aren't worth retrying */ });
    };
    document.addEventListener("visibilitychange", send);
    return () => document.removeEventListener("visibilitychange", send);
  }, []);
  return null;
}
