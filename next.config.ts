import type { NextConfig } from "next";

/**
 * PocketBase serves the order photographs. Next's image optimiser refuses any
 * remote host it was not told about, so the API origin has to be named here —
 * including the port, which is part of the match.
 */
const pocketbase = new URL(
  process.env.NEXT_PUBLIC_PB_URL ?? "http://127.0.0.1:8090",
);

/**
 * Origins allowed to request dev-only assets, the HMR socket included.
 *
 * Next treats `localhost` and `127.0.0.1` as different origins and rejects the
 * `/_next/hmr` upgrade from the one it did not start on. The HMR client then
 * retries and reloads the page each time, so React never finishes hydrating —
 * which shows up as a form that "resets" on submit, because the handler was
 * never attached and the browser falls back to a native submit. The failure
 * looks nothing like its cause, so both spellings are allowed here.
 *
 * Private LAN ranges are included so the dev server can be opened from a phone.
 * Development only — production builds ignore this.
 */
const allowedDevOrigins = (
  process.env.ALLOWED_DEV_ORIGINS ??
  "127.0.0.1,localhost,192.168.0.*,192.168.1.*,10.0.0.*,*.local"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  allowedDevOrigins,
  // Turbopack walks up looking for a lockfile and finds one above this folder,
  // then warns that it guessed the project root. Say it outright.
  turbopack: { root: __dirname },
  images: {
    remotePatterns: [
      {
        protocol: pocketbase.protocol.replace(":", "") as "http" | "https",
        hostname: pocketbase.hostname,
        port: pocketbase.port,
        pathname: "/api/files/**",
      },
    ],
  },
};

export default nextConfig;
