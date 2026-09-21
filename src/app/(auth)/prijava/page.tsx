import { Logo } from "@/components/Logo";
import { LoginForm } from "./LoginForm";

export default function PrijavaPage() {
  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-sm rounded-lg border border-stone-200 bg-white p-8 dark:border-stone-700 dark:bg-stone-900">
        <div className="mb-6 flex flex-col items-center gap-2">
          <Logo size={50} />
          <h1 className="text-lg font-semibold">Graver Elite</h1>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Upravljanje nalozima
          </p>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
