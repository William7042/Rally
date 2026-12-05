import type { ComponentPropsWithoutRef } from "react";

export function Card({ className = "", ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div {...props} className={`rounded-lg border border-divider bg-white p-5 ${className}`} />
  );
}
