import Link from "next/link";
import { OrderForm } from "../OrderForm";

export default function NoviNalogPage() {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-stone-500 dark:text-stone-400">
        <Link href="/nalozi" className="text-brass-700 hover:underline dark:text-brass-300">
          Nalozi
        </Link>{" "}
        / Novi nalog
      </p>
      <OrderForm order={null} photos={[]} />
    </div>
  );
}
