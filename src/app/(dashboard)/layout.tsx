import { auth } from "@/auth";
import { Sidebar } from "@/components/Sidebar";
import { readSettings } from "@/lib/settings";

export default async function DashboardLayout({ children }: LayoutProps<"/">) {
  const [session, settings] = await Promise.all([auth(), readSettings()]);

  return (
    // The sidebar is `sticky` from `lg` up rather than `fixed`, so it takes a
    // real column in this row and the content needs no matching left padding.
    <div className="flex min-h-screen flex-col lg:flex-row">
      <Sidebar name={session?.user?.name ?? ""} disabled={settings.disabledFeatures} />
      <main className="w-full min-w-0 flex-1 px-4 py-6 lg:px-6">{children}</main>
    </div>
  );
}
