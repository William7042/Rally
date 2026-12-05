const styles: Record<string, [string, string, string]> = {
  open: ["○", "#e6e9e7", "#34423d"],
  assigned: ["◆", "#deebff", "#224778"],
  accepted: ["✓", "#deebff", "#224778"],
  in_progress: ["◒", "#fff0cc", "#745016"],
  submitted: ["↑", "#eee3ff", "#603e85"],
  verified: ["✓", "#d7f5dc", "#246939"],
  needs_help: ["!", "#ffe0dc", "#923c31"],
  cancelled: ["×", "#eee", "#555"],
  draft: ["◇", "#eae9e1", "#514f45"],
};
export function StatusBadge({ status }: { status: string }) {
  const [icon, background, color] = styles[status] || styles.open;
  return (
    <span className="statusbadge" style={{ background, color }}>
      <span aria-hidden="true">{icon}</span> {status.replaceAll("_", " ")}
    </span>
  );
}
