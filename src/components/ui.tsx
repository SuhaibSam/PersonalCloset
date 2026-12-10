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
      <h1 className="text-3xl font-bold sm:text-4xl">{children}</h1>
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
  return <p className="rounded-lg bg-rose-soft px-3 py-2 text-sm text-[#8a1c43]" role="alert">{children}</p>;
}
