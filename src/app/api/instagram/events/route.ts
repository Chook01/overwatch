import { auth } from "@/auth";
import { readWebhookStatus, subscribeInbox, type InboxEvent } from "@/lib/inboxEvents";

/**
 * A live line from the server to an open inbox (Server-Sent Events).
 *
 * One-way and plain HTTP, which is all this needs: the server says "these
 * accounts have news" and the inbox fetches what changed through the calls
 * it already makes. The first event says whether webhooks have ever arrived,
 * so the inbox knows whether to trust the line or keep checking every minute.
 */

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!(await auth())?.user) return new Response("Unauthorized", { status: 401 });

  const status = await readWebhookStatus();
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          cleanup();
        }
      };

      send("hello", { lastEventAt: status.lastEventAt });
      const unsubscribe = subscribeInbox((event: InboxEvent) => send("inbox", event));
      // A comment line every 25 s: proxies close a connection that has been
      // silent for a minute, and a quiet afternoon is exactly that.
      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          cleanup();
        }
      }, 25_000);

      cleanup = () => {
        clearInterval(keepAlive);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      };
      request.signal.addEventListener("abort", () => cleanup());
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // nginx and friends buffer responses by default, which would hold every
      // event back until the buffer filled.
      "X-Accel-Buffering": "no",
    },
  });
}
