"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export function RallyLogo() {
  return <Link className="brand" href="/" aria-label="Rally home">Rally<span aria-hidden="true">↗</span></Link>;
}

export function SiteHeader() {
  const path = usePathname();
  const [embedded, setEmbedded] = useState(false);
  useEffect(() => setEmbedded(window.self !== window.top), []);
  // The rehearsal supplies its own masthead for all three embedded screens.
  if (embedded || path === "/demo") return null;
  const topLevel = ["/member", "/join", "/organizer"].includes(path);
  return <header className="siteMast">
    <RallyLogo/>
    {path === "/" && <Link href="/organizer">Organizer workspace ↗</Link>}
    {topLevel && <Link className="rallyBack" href="/">← Back to home</Link>}
  </header>;
}
