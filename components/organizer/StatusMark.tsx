import type { ReactNode } from "react";
import { StatusBadge } from "@/components/ui";

function Glyph({ status }: { status: string }) {
  const className = "size-5 shrink-0";
  const common = { className, viewBox: "0 0 24 24", "aria-hidden": true as const, fill: "none", stroke: "currentColor", strokeWidth: 2 };
  if (status === "verified" || status === "done" || status === "approved" || status === "accepted") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12.5 11 15.5 16.5 9" />
      </svg>
    );
  }
  if (status === "needs_help") {
    return (
      <svg {...common}>
        <path d="M12 4 3 20h18L12 4z" />
        <path d="M12 10v4" />
        <path d="M12 17h.01" />
      </svg>
    );
  }
  if (status === "cancelled" || status === "rejected") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="m9 9 6 6M15 9l-6 6" />
      </svg>
    );
  }
  if (status === "in_progress" || status === "active") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="m10 8 6 4-6 4V8z" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (status === "submitted") {
    return (
      <svg {...common}>
        <path d="M4 9h3l2-2h6l2 2h3v10H4V9z" />
        <circle cx="12" cy="14" r="3" />
      </svg>
    );
  }
  if (status === "assigned") {
    return (
      <svg {...common}>
        <circle cx="12" cy="8" r="3" />
        <path d="M6 19c1.2-3 3.2-4.5 6-4.5S16.8 16 18 19" />
      </svg>
    );
  }
  if (status === "pending") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v6l4 2" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="8" />
    </svg>
  );
}

export function StatusMark({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <Glyph status={status} />
      <StatusBadge status={status} />
    </span>
  );
}

export function MarkNote({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg className="size-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M12 4 3 20h18L12 4z" />
        <path d="M12 10v4" />
        <path d="M12 17h.01" />
      </svg>
      <span>{children}</span>
    </span>
  );
}
