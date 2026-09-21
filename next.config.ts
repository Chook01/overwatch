import type { NextConfig } from "next";

/**
 * PocketBase serves the order photographs. Next's image optimiser refuses any
 * remote host it was not told about, so the API origin has to be named here —
 * including the port, which is part of the match.
 */
const pocketbase = new URL(
  process.env.NEXT_PUBLIC_PB_URL ?? "http://127.0.0.1:8090",
);

const nextConfig: NextConfig = {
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
