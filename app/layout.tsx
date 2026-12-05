import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/ui/SiteHeader";
import "./globals.css";
import "@/components/member/review.css";

export const metadata: Metadata = {
  title: "Rally",
  description: "Coordinate volunteer missions.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body><SiteHeader />{children}</body>
    </html>
  );
}
