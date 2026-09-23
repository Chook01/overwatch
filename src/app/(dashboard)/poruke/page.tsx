import { listThreads } from "./actions";
import { MessagesScreen } from "./MessagesScreen";

export const dynamic = "force-dynamic";

export default async function PorukePage() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Poruke</h1>
        <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
          Instagram razgovori. Iz razgovora se radi nalog, a opis i podaci o
          kupcu čitaju se iz same prepiske.
        </p>
      </div>
      <MessagesScreen initial={await listThreads()} />
    </div>
  );
}
