import { headers } from "next/headers";

/**
 * How this deployment is reached from outside, for addresses that something
 * else — Meta — has to fetch. Behind Portainer's proxy the forwarded host is
 * the real one; the request's own host is the container's.
 */
export async function publicOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  if (!host) return "";
  const local = /^(localhost|127\.|\[::1\])/.test(host);
  const proto = h.get("x-forwarded-proto") ?? (local ? "http" : "https");
  return `${proto}://${host}`;
}
