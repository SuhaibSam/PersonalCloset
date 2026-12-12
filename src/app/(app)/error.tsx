"use client";

import { useEffect } from "react";
import { reportCrash } from "@/lib/errorReports";

// When a page breaks: say so plainly, offer to try again, and quietly tell the site owner.
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { reportCrash(error); }, [error]);
  return (
    <div className="mx-auto max-w-md px-5 py-16 text-center">
      <h1 className="text-2xl font-extrabold">This page didn&apos;t open properly</h1>
      <p className="mt-2 text-mute">The problem has been reported. Trying again usually fixes it.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <button className="btn btn-primary" onClick={reset}>Try again</button>
        <button className="btn btn-ghost" onClick={() => location.assign("/closet")}>Go to my closet</button>
        <button className="btn btn-ghost" onClick={() => location.assign("/feedback")}>Tell us what happened</button>
      </div>
    </div>
  );
}
