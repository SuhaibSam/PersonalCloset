import { NextResponse } from "next/server";

// Only reached if the service worker wasn't ready yet (the very first time the app is used).
// The share page asks the person to open HangTag once and share again.
export async function POST(req: Request) {
  return NextResponse.redirect(new URL("/share?missed=1", req.url), 303);
}
export async function GET(req: Request) {
  return NextResponse.redirect(new URL("/share", req.url), 303);
}
