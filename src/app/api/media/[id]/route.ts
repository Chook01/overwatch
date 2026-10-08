import { readMedia } from "@/lib/mediaStore";

/**
 * A stored photo, for Instagram to fetch when it is sent in a reply.
 *
 * Public, because Meta fetches without a session. What protects it is the
 * id — 24 random bytes, never listed anywhere — and that only ids from the
 * index are served, so the route cannot be walked into other files.
 */

export const dynamic = "force-dynamic";

export async function GET(_request: Request, ctx: RouteContext<"/api/media/[id]">) {
  const { id } = await ctx.params;
  const media = await readMedia(id);
  if (!media) return new Response("Not found", { status: 404 });

  return new Response(new Uint8Array(media.bytes), {
    headers: {
      "Content-Type": media.mime,
      "Content-Length": String(media.bytes.length),
      // Never changes under the same id; a removed photo simply 404s.
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
