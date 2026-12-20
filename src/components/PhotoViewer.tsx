"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

/** A photo full screen. Closes with the Close button, a tap outside the photo, or Escape. */
export function PhotoViewer({ src, alt, onClose, white = false }: { src: string; alt: string; onClose: () => void; white?: boolean }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    const lock = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    close.current?.focus({ preventScroll: true });
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = lock; back?.focus?.({ preventScroll: true }); };
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[70] grid place-items-center overscroll-contain p-4" role="dialog" aria-modal="true" aria-label={alt}>
      <button className="absolute inset-0 bg-black/80" aria-label="Close" tabIndex={-1} onClick={onClose} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} className={`relative max-h-[85dvh] max-w-full rounded-xl object-contain ${white ? "bg-white" : ""}`} />
      <button ref={close} className="btn btn-ghost absolute bottom-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] bg-paper" onClick={onClose}>Close</button>
    </div>,
    document.body,
  );
}
