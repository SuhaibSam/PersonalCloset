"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

// HangTag's own pickers, instead of the phone's built-in ones. They open as a sheet from
// the bottom of the screen on a phone (a card in the middle on a computer), so they always
// fit on screen, however long the list is.

export type PickerOption = { value: string; label: string; hint?: string; swatch?: string };

/**
 * A sheet over the page: backdrop, title, close button. Closes on Escape or a tap outside.
 * `footer` (buttons) stays pinned at the bottom, outside the part that scrolls, so it's never cut off.
 */
export function Sheet({ title, onClose, children, labelledBy, footer }: { title: string; onClose: () => void; children: React.ReactNode; labelledBy: string; footer?: React.ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    const lock = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // focus the sheet for screen readers, unless something in it asked for focus (the Cancel of a delete)
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus();
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = lock; };
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center md:items-center" role="presentation">
      <button className="absolute inset-0 bg-ink/40 dark:bg-black/60 motion-safe:animate-[sheet-fade_160ms_ease-out]" aria-label="Close" onClick={onClose} tabIndex={-1} />
      <div
        ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={labelledBy}
        className="relative flex max-h-[min(75dvh,36rem)] w-full flex-col rounded-t-3xl bg-paper pb-[env(safe-area-inset-bottom,0px)] shadow-2xl outline-none motion-safe:animate-[sheet-up_220ms_cubic-bezier(.2,.8,.2,1)] md:max-w-sm md:rounded-3xl md:pb-0"
      >
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-line md:hidden" aria-hidden="true" />
        <div className="flex items-center justify-between px-5 pb-2 pt-3">
          <h2 id={labelledBy} className="text-lg font-bold">{title}</h2>
          <button className="grid h-9 w-9 place-items-center rounded-full text-mute hover:bg-chalk hover:text-ink" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 ${footer ? "pb-2" : "pb-3"}`}>{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-line/70 px-4 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

const Chevron = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-mute" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
);

/** Choose one option from a list (replaces <select>). */
export function Picker({ value, options, onChange, label, className = "", display }: {
  value: string; options: PickerOption[]; onChange: (v: string) => void;
  label: string; // the sheet's title, and what screen readers hear
  className?: string;
  display?: (o: PickerOption | undefined) => React.ReactNode; // what the button shows
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    // start with the chosen option in view
    list.current?.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView({ block: "center" });
  }, [open]);

  const close = () => { setOpen(false); trigger.current?.focus(); };
  const pick = (v: string) => { onChange(v); close(); };

  return (
    <>
      <button ref={trigger} type="button" className={`field flex items-center gap-2 text-left ${className}`} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${current?.label ?? "not set"}`} onClick={() => setOpen(true)}>
        {current?.swatch && <span className="h-4 w-4 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/25" style={{ background: current.swatch }} />}
        <span className="min-w-0 flex-1 truncate">{display ? display(current) : current?.label ?? "Choose"}</span>
        <Chevron />
      </button>
      {open && (
        <Sheet title={label} onClose={close} labelledBy={id}>
          <ul ref={list} role="listbox" aria-labelledby={id}>
            {options.map((o) => {
              const on = o.value === value;
              return (
                <li key={o.value}>
                  <button type="button" role="option" aria-selected={on} onClick={() => pick(o.value)}
                    className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left hover:bg-chalk ${on ? "bg-chalk font-semibold" : ""}`}>
                    {o.swatch && <span className="h-5 w-5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/25" style={{ background: o.swatch }} />}
                    <span className="min-w-0 flex-1">
                      <span className="block">{o.label}</span>
                      {o.hint && <span className="block text-sm font-normal text-mute">{o.hint}</span>}
                    </span>
                    {on && (
                      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-ink" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </Sheet>
      )}
    </>
  );
}

// ── Dates ────────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Choose a day (replaces <input type="date">). Value is "YYYY-MM-DD" or "". */
export function DatePicker({ value, onChange, label, placeholder = "Pick a day", className = "" }: {
  value: string; onChange: (v: string) => void; label: string; placeholder?: string; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => { const d = value ? parse(value) : new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const today = new Date(); today.setHours(0, 0, 0, 0);

  const show = () => { const d = value ? parse(value) : new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setOpen(true); };
  const close = () => { setOpen(false); trigger.current?.focus(); };
  const pick = (v: string) => { onChange(v); close(); };

  // Monday-first grid for the shown month
  const first = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))];
  const saturday = addDays(today, (6 - today.getDay() + 7) % 7 || 7);

  return (
    <>
      <button ref={trigger} type="button" className={`field flex items-center gap-2 text-left ${className}`} aria-haspopup="dialog" aria-expanded={open} aria-label={`${label}: ${value || "not set"}`} onClick={show}>
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-mute" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></svg>
        <span className={`min-w-0 flex-1 truncate ${value ? "" : "text-mute"}`}>
          {value ? parse(value).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : placeholder}
        </span>
      </button>
      {open && (
        <Sheet title={label} onClose={close} labelledBy={id}>
          <div className="px-3">
            <div className="flex flex-wrap gap-2 pb-3">
              <button type="button" className="chip" onClick={() => pick(iso(today))}>Today</button>
              <button type="button" className="chip" onClick={() => pick(iso(addDays(today, 1)))}>Tomorrow</button>
              <button type="button" className="chip" onClick={() => pick(iso(saturday))}>Saturday</button>
              {value && <button type="button" className="chip" onClick={() => pick("")}>No date</button>}
            </div>
            <div className="flex items-center justify-between py-1">
              <button type="button" className="grid h-9 w-9 place-items-center rounded-full hover:bg-chalk" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>‹</button>
              <span className="font-semibold">{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</span>
              <button type="button" className="grid h-9 w-9 place-items-center rounded-full hover:bg-chalk" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>›</button>
            </div>
            <div className="grid grid-cols-7 text-center text-xs text-mute" aria-hidden="true">
              {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i} className="py-1.5">{d}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-y-1 pb-1">
              {cells.map((d, i) => {
                if (!d) return <span key={i} />;
                const v = iso(d), on = v === value, isToday = v === iso(today);
                return (
                  <button key={i} type="button" onClick={() => pick(v)} aria-pressed={on}
                    aria-label={d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
                    className={`mx-auto grid h-10 w-10 place-items-center rounded-full text-sm tabular-nums ${on ? "bg-ink font-semibold text-on-ink" : isToday ? "font-semibold text-cobalt ring-1 ring-cobalt/40" : "hover:bg-chalk"}`}>
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
          </div>
        </Sheet>
      )}
    </>
  );
}
