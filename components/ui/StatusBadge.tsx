import { Chip } from "./Chip";

export function StatusBadge({ status }: { status: string }) {
  const words = status.replaceAll("_", " ");
  const label = words.charAt(0).toUpperCase() + words.slice(1);

  return <Chip>{label}</Chip>;
}
