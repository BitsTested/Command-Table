import { useEffect, useState } from "react";
import { NotesScreen } from "@/components/table/NotesScreen";
import { SetupScreen } from "@/components/table/SetupScreen";
import { useTable } from "@/components/table/store";
import { TableScreen } from "@/components/table/TableScreen";
import { VaultScreen } from "@/components/table/VaultScreen";

export function TableApp() {
  const [mounted, setMounted] = useState(false);
  const loaded = useTable((state) => state.loaded);
  const view = useTable((state) => state.view);
  const load = useTable((state) => state.load);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted) void load();
  }, [mounted, load]);

  if (!mounted || !loaded) {
    return (
      <main className="flex min-h-dvh flex-col justify-end px-5 py-10">
        <p className="text-xs tracking-widest text-brass uppercase">Paper vs the table</p>
        <h1 className="font-display text-5xl text-parchment">Command Table</h1>
        <p className="mt-3 max-w-sm text-mute">Setting the felt. Your decks stay on this device.</p>
      </main>
    );
  }

  if (view === "setup") return <SetupScreen />;
  if (view === "table") return <TableScreen />;
  if (view === "notes") return <NotesScreen />;
  return <VaultScreen />;
}
