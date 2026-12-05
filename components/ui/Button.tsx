import type { ComponentPropsWithoutRef } from "react";

type ButtonProps = ComponentPropsWithoutRef<"button">;

export function Button({ className = "", type = "button", ...props }: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={`min-h-11 rounded-md bg-accent px-4 py-2 font-semibold text-white enabled:cursor-pointer enabled:hover:bg-sky-900 disabled:opacity-50 ${className}`}
    />
  );
}
