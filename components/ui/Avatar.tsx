export function Avatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "").join("").toUpperCase();

  return (
    <span
      role="img"
      aria-label={name || "Unnamed member"}
      className="inline-grid size-10 shrink-0 place-items-center rounded-full bg-sky-100 text-sm font-semibold text-ink"
    >
      {initials || "?"}
    </span>
  );
}
