import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { getOrder, fileUrl, PbError } from "@/lib/pocketbase";
import { OrderForm } from "../OrderForm";

export default async function NalogPage(props: PageProps<"/nalozi/[id]">) {
  const { id } = await props.params;
  const session = await auth();

  let order;
  try {
    order = await getOrder(id, session?.user?.pbToken);
  } catch (error) {
    if (error instanceof PbError && error.status === 404) notFound();
    throw error;
  }

  // Built here so the client component stays unaware of where the files live.
  // No `?thumb=`: the field declares no thumbnail sizes, so PocketBase would
  // return the original anyway. Next resizes the thumbnails instead.
  const photos = order.images.map((filename) => ({
    thumb: fileUrl(order, filename),
    full: fileUrl(order, filename),
    isVector: filename.toLowerCase().endsWith(".svg"),
  }));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-stone-500 dark:text-stone-400">
        <Link href="/nalozi" className="text-brass-700 hover:underline dark:text-brass-300">
          Nalozi
        </Link>{" "}
        / {order.client || "Bez imena"}
      </p>
      <OrderForm order={order} photos={photos} />
    </div>
  );
}
