import "server-only";

// The latest automatic checks on the live branch (.github/workflows/checks.yml), from GitHub.
// The repository is public, so no key is needed (GITHUB_TOKEN in Vercel is used if it's there).

export type Checks = { ok: boolean | null; running: boolean; title: string; at: string; url: string };

const REPO = process.env.VERCEL_GIT_REPO_OWNER && process.env.VERCEL_GIT_REPO_SLUG
  ? `${process.env.VERCEL_GIT_REPO_OWNER}/${process.env.VERCEL_GIT_REPO_SLUG}` : "SuhaibSam/PersonalCloset";

export async function latestChecks(): Promise<Checks | null> {
  const headers: Record<string, string> = { accept: "application/vnd.github+json", "user-agent": "hangtag" };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/checks.yml/runs?branch=main&per_page=1`, { headers, cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!r.ok) return null;
  const run = (await r.json()).workflow_runs?.[0];
  if (!run) return null;
  return {
    ok: run.status !== "completed" ? null : run.conclusion === "success",
    running: run.status !== "completed",
    title: String(run.display_title ?? run.head_commit?.message ?? "").split("\n")[0].slice(0, 120),
    at: run.updated_at ?? run.created_at,
    url: run.html_url,
  };
}

export type Uptime = { checks: number; failed: number; percent: number | null; lastDown: { from: string; to: string | null } | null; url: string };

/** The site-down check (.github/workflows/uptime.yml): its last 100 runs (about a day). */
export async function latestUptime(): Promise<Uptime | null> {
  const headers: Record<string, string> = { accept: "application/vnd.github+json", "user-agent": "hangtag" };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/uptime.yml/runs?per_page=100&status=completed`, { headers, cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!r.ok) return null;
  const runs = ((await r.json()).workflow_runs ?? []) as { conclusion: string; created_at: string }[];
  const done = runs.filter((x) => x.conclusion === "success" || x.conclusion === "failure");
  const failed = done.filter((x) => x.conclusion === "failure");
  // the newest stretch of failures: from its first failure to the success after it
  let lastDown: Uptime["lastDown"] = null;
  const i = done.findIndex((x) => x.conclusion === "failure");
  if (i >= 0) {
    let j = i;
    while (j + 1 < done.length && done[j + 1].conclusion === "failure") j++;
    lastDown = { from: done[j].created_at, to: i > 0 ? done[i - 1].created_at : null };
  }
  return {
    checks: done.length, failed: failed.length,
    percent: done.length ? Math.round(((done.length - failed.length) / done.length) * 1000) / 10 : null,
    lastDown, url: `https://github.com/${REPO}/actions/workflows/uptime.yml`,
  };
}
