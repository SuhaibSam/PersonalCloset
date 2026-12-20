"use client";

import Link from "next/link";

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-display text-[1.35rem] font-extrabold tracking-tight ${className}`}>
      <TagIcon className="h-5 w-5 text-manila-dark" />
      HangTag
    </span>
  );
}

export function TagIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M3 12 9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9z" fill="#ead9b2" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="9.5" cy="12" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 text-mute" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-ink" />
      {label && <span className="text-sm">{label}</span>}
    </div>
  );
}

export function PageTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-3xl font-bold text-balance sm:text-4xl">{children}</h1>
      {action}
    </div>
  );
}

export function Empty({ title, body, href, cta }: { title: string; body: string; href?: string; cta?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-paper/60 px-6 py-12 text-center">
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-mute">{body}</p>
      {href && cta && (
        <Link href={href} className="btn btn-primary mt-5">{cta}</Link>
      )}
    </div>
  );
}

export function Avatar({ name, size = 36, rose = false }: { name: string; size?: number; rose?: boolean }) {
  const initials = name.trim().split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase() || "?";
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-display font-bold ${rose ? "bg-rose-soft text-rose" : "bg-cobalt-soft text-cobalt"}`}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return <p className="rounded-lg bg-rose-soft px-3 py-2 text-sm text-err-strong" role="alert">{children}</p>;
}

/** An on/off switch row: a title, one line of explanation, and the switch on the right. */
export function SwitchRow({ title, hint, checked, onChange, disabled }: { title: string; hint?: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex cursor-pointer items-center gap-4 py-3 ${disabled ? "cursor-not-allowed opacity-50" : ""}`}>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        {hint && <span className="block text-sm text-mute">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden="true" className="relative h-7 w-12 shrink-0 rounded-full bg-line transition-colors peer-checked:bg-ink peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-cobalt after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow dark:peer-checked:after:bg-chalk after:transition-transform peer-checked:after:translate-x-5" />
    </label>
  );
}

/** A row in a list that opens to show more (Me page). */
export function Panel({ title, hint, children, open, badge }: { title: string; hint?: string; children: React.ReactNode; open?: boolean; badge?: string }) {
  return (
    <details className="group border-t border-line/70 first:border-t-0" open={open}>
      <summary className="flex cursor-pointer list-none items-center gap-3 py-3.5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{title}{badge && <span className="ml-2 rounded-full bg-rose px-2 py-0.5 align-middle text-[11px] font-semibold text-on-ink">{badge}</span>}</span>
          {hint && <span className="block text-sm text-mute">{hint}</span>}
        </span>
        <span className="text-xl text-mute transition-transform group-open:rotate-90" aria-hidden="true">›</span>
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  );
}

/** A plain row in a list that goes somewhere or does something (Me page). */
export function RowLink({ title, hint, href, onClick }: { title: string; hint?: string; href?: string; onClick?: () => void }) {
  const inner = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        {hint && <span className="block text-sm text-mute">{hint}</span>}
      </span>
      <span className="text-xl text-mute" aria-hidden="true">›</span>
    </>
  );
  const cls = "flex w-full items-center gap-3 border-t border-line/70 py-3.5 text-left first:border-t-0";
  return href ? <Link href={href} className={cls}>{inner}</Link> : <button className={cls} onClick={onClick}>{inner}</button>;
}
