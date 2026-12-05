import type { ReactNode } from "react";
import Link from "next/link";
import { Button, Chip } from "@/components/ui";

export const lightField = "min-h-11 w-full rounded-md border border-divider bg-white px-3 text-base text-ink";
export const darkField = "min-h-11 w-full rounded-md border border-white/20 bg-[#0b1218] px-3 text-base text-[#e7eef4]";
export const lightPlainButton =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-divider bg-white px-4 py-2 font-semibold text-ink hover:bg-canvas";
export const darkPlainButton =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-white/25 px-4 py-2 font-semibold text-[#e7eef4] hover:bg-white/10";

export function LightPage({ children }: { children: ReactNode }) {
  return <main className="mx-auto min-h-dvh max-w-6xl px-6 py-10">{children}</main>;
}

export function DarkPage({ children }: { children: ReactNode }) {
  return <main className="flex h-dvh flex-col overflow-hidden bg-[#0b1218] text-[#e7eef4]">{children}</main>;
}

export function TextLink({ href, children, dark = false }: { href: string; children: ReactNode; dark?: boolean }) {
  return (
    <Link
      href={href}
      className={`inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline ${dark ? "text-[#9dcae0]" : "text-accent"}`}
    >
      {children}
    </Link>
  );
}

export function LoadingNote({ children, dark = false }: { children: string; dark?: boolean }) {
  return (
    <p className={dark ? "text-lg text-[#93a4b3]" : "text-lg text-muted"} role="status">
      {children}
    </p>
  );
}

export function Problem({
  message,
  dark = false,
  onRetry,
  href,
  hrefLabel,
}: {
  message: string;
  dark?: boolean;
  onRetry?: () => void;
  href?: string;
  hrefLabel?: string;
}) {
  return (
    <div role="alert" className="max-w-xl space-y-4">
      <p className="text-lg">{message}</p>
      {onRetry ? <Button onClick={onRetry}>Retry</Button> : null}
      {href && hrefLabel ? <TextLink href={href} dark={dark}>{hrefLabel}</TextLink> : null}
    </div>
  );
}

export function SimulatedBanner({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <p>
      <Chip>Simulated</Chip>
    </p>
  );
}
