import type { ComponentPropsWithoutRef } from "react";

export function Chip({ className = "", ...props }: ComponentPropsWithoutRef<"span">) {
  return (
    <span {...props} className={`inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-sm font-medium text-ink ${className}`} />
  );
}
