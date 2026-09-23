import { listThreads, readThread } from "./actions";
import { Inbox } from "./Inbox";

export const dynamic = "force-dynamic";

export default async function PorukePage() {
  const threads = await listThreads();

  // The first conversation is read here rather than after a click. Opening the
  // inbox and being made to ask for the thread already on screen was the
  // complaint that replaced the old screen.
  const first = threads.threads?.[0];
  const opened = first ? await readThread(first.conversationId, first.account) : null;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Poruke</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Instagram pretinac. Iz razgovora se radi nalog, a opis i podaci o
          kupcu čitaju se iz same prepiske.
        </p>
      </div>
      <Inbox initial={threads} initialMessages={opened?.messages ?? null} />
    </div>
  );
}
