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

/** Loopback and RFC1918 ranges — the addresses Next guards against. */
const isLocalPocketBase = /^(localhost|127\.|0\.0\.0\.0|\[?::1\]?|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
  pocketbase.hostname,
);

const nextConfig: NextConfig = {
  // Emits .next/standalone: a server plus only the modules it actually uses,
  // so the container does not carry node_modules. Required by the Dockerfile.
  output: "standalone",
  allowedDevOrigins,
  // Turbopack walks up looking for a lockfile and finds one above this folder,
  // then warns that it guessed the project root. Say it outright.
  turbopack: { root: __dirname },
  experimental: {
    // A generated post image travels to the server as a base64 data URL on its
    // way into PocketBase, and base64 costs a third on top of the bytes. The
    // default 1 MB would reject anything past a small image with a message
    // about the request body, which reads as a network fault rather than a
    // limit.
    serverActions: { bodySizeLimit: "12mb" },
  },
  images: {
    // Next 16 refuses to optimise images fetched from a local IP, because the
    // optimiser is a server-side fetcher and that is an SSRF foothold. Here it
    // is the only way to reach PocketBase in development, and `remotePatterns`
    // below already pins the optimiser to one host, one port and one path
    // prefix — it cannot be pointed at anything else. Switched on only when
    // the API really is local, so a deployed build never carries it.
    dangerouslyAllowLocalIP: isLocalPocketBase,
    // Quick photos are full-size product shots, up to 8 MB; the reply box
    // and Postavke show them as thumbnails. Only this path, and no query
    // string, so the optimiser cannot be aimed at anything else here.
    localPatterns: [{ pathname: "/api/media/**", search: "" }],
    remotePatterns: [
      // Instagram serves message attachments from these two, on signed urls
      // that expire. They are rendered `unoptimized`, so the optimiser never
      // fetches them — a cached copy would outlive its signature and then 403
      // for every later reader. Listed because next/image validates the host
      // either way.
      { protocol: "https", hostname: "lookaside.fbsbx.com" },
      { protocol: "https", hostname: "**.fbcdn.net" },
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
