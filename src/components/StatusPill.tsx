import { STATUS_CLASS, STATUS_LABEL } from "@/lib/labels";
import type { OrderStatus } from "@/lib/types";

/**
 * Status carries both a dot and a word. The dot alone would put the whole
 * meaning in colour, which fails for anyone who cannot separate the four hues.
 */
export function StatusPill({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STATUS_CLASS[status]}`}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {STATUS_LABEL[status]}
    </span>
  );
}
