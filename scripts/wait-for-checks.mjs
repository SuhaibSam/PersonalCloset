// Vercel runs this before building (vercel.json → ignoreCommand). It waits for the automatic
// checks (.github/workflows/checks.yml) on this upload:
//   passed → exit 1: "go ahead and build"
//   failed → exit 0: "skip this one", so the live site keeps the last good version
// If the checks can't be found or GitHub can't be reached, it builds anyway: a problem with
// GitHub never stops an update. Previews (not the live site) always build.

const sha = process.env.VERCEL_GIT_COMMIT_SHA;
const repo = process.env.VERCEL_GIT_REPO_OWNER && process.env.VERCEL_GIT_REPO_SLUG
  ? `${process.env.VERCEL_GIT_REPO_OWNER}/${process.env.VERCEL_GIT_REPO_SLUG}` : null;
const BUILD = 1, SKIP = 0;
const WAIT_MS = 15 * 60_000, APPEAR_MS = 4 * 60_000, EVERY_MS = 15_000;

function done(code, why) { console.log(`Automatic checks: ${why}`); process.exit(code); }

if (process.env.VERCEL_ENV !== "production") done(BUILD, "not the live site, building.");
if (!sha || !repo) done(BUILD, "no commit to look up, building.");

const headers = { accept: "application/vnd.github+json", "user-agent": "hangtag-vercel" };
if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
const start = Date.now();

while (Date.now() - start < WAIT_MS) {
  let run = null;
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/commits/${sha}/check-runs?check_name=Checks`, { headers });
    if (r.status === 403 || r.status === 429) done(BUILD, `GitHub is busy (${r.status}), building without waiting.`);
    if (r.ok) run = (await r.json()).check_runs?.[0] ?? null;
  } catch (e) { done(BUILD, `couldn't reach GitHub (${e.message}), building.`); }

  if (!run && Date.now() - start > APPEAR_MS) done(BUILD, "no checks found for this upload, building.");
  if (run?.status === "completed") {
    if (run.conclusion === "success") done(BUILD, "passed, building.");
    if (["failure", "timed_out"].includes(run.conclusion)) {
      done(SKIP, `FAILED, so this version is not published. The live site keeps the last good version. Details: ${run.html_url}`);
    }
    done(BUILD, `finished as "${run.conclusion}", building.`);
  }
  console.log(`Automatic checks: ${run ? run.status.replace("_", " ") : "starting"}… (${Math.round((Date.now() - start) / 1000)} s)`);
  await new Promise((r) => setTimeout(r, EVERY_MS));
}
done(BUILD, "still running after 15 minutes, building anyway.");
