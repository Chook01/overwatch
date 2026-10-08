import { auth } from "@/auth";
import { NextResponse } from "next/server";

/**
 * Next 16 renamed `middleware` to `proxy`; the named export has to match the
 * filename or the gate silently never runs.
 */
export default auth((req) => {
  const { pathname } = req.nextUrl;

  const isPublic =
    pathname === "/prijava" ||
    pathname.startsWith("/api/auth") ||
    // Meta calls this without a session; the route checks Meta's signature
    // on every delivery instead.
    pathname === "/api/instagram/webhook" ||
    // Photos sent in replies: Instagram fetches them without a session. The
    // ids are random and unlisted (lib/mediaStore).
    pathname.startsWith("/api/media/");
  if (isPublic) return NextResponse.next();

  if (!req.auth) {
    const url = new URL("/prijava", req.nextUrl.origin);
    // pathname alone drops the query, so signing in from a filtered view
    // would land back on the unfiltered one.
    url.searchParams.set("callbackUrl", pathname + req.nextUrl.search);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
});

export const config = {
  // Everything except Next's own internals and static assets. All of /_next is
  // excluded, not just static: the dev HMR socket lives at /_next/hmr, and
  // redirecting it to the login page breaks hot reload.
  matcher: [
    "/((?!_next/|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|woff2?|ttf|otf|txt|xml|webmanifest)$).*)",
  ],
};
