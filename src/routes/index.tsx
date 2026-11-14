import { createFileRoute } from "@tanstack/react-router";
import { TableApp } from "@/components/table/TableApp";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  return <TableApp />;
}
