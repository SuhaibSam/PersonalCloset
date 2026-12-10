import { Wordmark } from "./ui";

export function SetupNotice() {
  return (
    <main className="mx-auto max-w-xl px-5 py-16">
      <Wordmark />
      <h1 className="mt-8 text-3xl font-bold">Almost ready</h1>
      <p className="mt-3 text-mute">
        HangTag needs a Supabase project to store accounts and photos. Add these environment variables
        (in Vercel: Project → Settings → Environment Variables), then redeploy:
      </p>
      <pre className="mt-5 overflow-x-auto rounded-xl bg-ink p-4 text-sm text-on-ink">
{`NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key`}
      </pre>
      <p className="mt-4 text-sm text-mute">The README in the project walks through every step.</p>
    </main>
  );
}
