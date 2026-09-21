import { auth } from "@/auth";
import { Navbar } from "@/components/Navbar";

export default async function DashboardLayout({ children }: LayoutProps<"/">) {
  const session = await auth();

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar name={session?.user?.name ?? ""} />
      <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</div>
    </div>
  );
}
