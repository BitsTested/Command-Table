import { startController } from "./controller";
import { AudioBar } from "./AudioBar";
import { PlayerBar } from "./PlayerBar";
import { OfflineStatus } from "./OfflineStatus";
import { useEffect, useState } from "react";
import { NotesScreen } from "@/components/table/NotesScreen";
import { SetupScreen } from "@/components/table/SetupScreen";
import { useTable } from "@/components/table/store";
import { TableScreen } from "@/components/table/TableScreen";
import { VaultScreen } from "@/components/table/VaultScreen";

export function TableApp() {
  useEffect(startController, []);
  const [loadError, setLoadError] = useState("");
  const [mounted, setMounted] = useState(false);
  const loaded = useTable((state) => state.loaded);
  const view = useTable((state) => state.view);
  const load = useTable((state) => state.load);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted) void load().catch(reason => setLoadError(reason instanceof Error ? reason.message : "Could not open saved progress."));
  }, [mounted, load]);

  if (loadError) return <main className="mx-auto max-w-lg px-4 py-6"><h1 className="font-display text-3xl">Saved progress unavailable</h1><p role="alert" className="mt-3">{loadError}</p><p className="mt-3">Your saved data has not been reset. Check your browser storage settings and reopen the app.</p></main>;

  if (!mounted || !loaded) {
    return (
      <main className="flex min-h-dvh flex-col justify-end px-5 py-10">
        <p className="text-xs tracking-widest text-brass uppercase">Paper vs the table</p>
        <h1 className="font-display text-5xl text-parchment">Command Table</h1>
        <p className="mt-3 max-w-sm text-mute">Setting the felt. Your decks stay on this device.</p>
      </main>
    );
  }

  return <>
    <OfflineStatus />
    <PlayerBar />
    <AudioBar />
    {view === "setup" ? <SetupScreen /> : view === "table" ? <TableScreen /> : view === "notes" ? <NotesScreen /> : <VaultScreen />}
  </>;
}
