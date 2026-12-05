import type { ReactNode } from "react";
import Link from "next/link";
import { Button, Chip } from "@/components/ui";
import "./organizer.css";

const field = "min-h-11 w-full rounded-lg border border-[#a8b9a9] bg-white px-3 text-base text-[#173f35]";
const plain =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-[#bec8ba] bg-white px-4 py-2 font-semibold text-[#193a2b] hover:bg-[#e7ece2]";

export const lightField = field;
export const darkField = field;
export const lightPlainButton = plain;
export const darkPlainButton = plain;

export function LightPage({ children }: { children: ReactNode }) {
  return <main className="organizer mx-auto min-h-dvh max-w-[1160px] px-[clamp(16px,4vw,64px)] py-8">{children}</main>;
}

export function DarkPage({ children }: { children: ReactNode }) {
  return <main className="organizer org-workspace flex h-[calc(100dvh-4.25rem)] flex-col overflow-hidden">{children}</main>;
}

export function TextLink({ href, children, dark: _dark = false }: { href: string; children: ReactNode; dark?: boolean }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center underline">
      {children}
    </Link>
  );
}

export function LoadingNote({ children, dark = false }: { children: string; dark?: boolean }) {
  return (
    <p className="text-lg text-[#50605a]" role="status">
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
