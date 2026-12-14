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
