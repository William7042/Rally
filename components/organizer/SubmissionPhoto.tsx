"use client";

import { useEffect, useState } from "react";
import { getSession } from "@/lib/data";
import { errorMessage } from "./format";

type Tone = "light" | "dark";

function isRemote(path: string): boolean {
  return /^https?:\/\//i.test(path);
}

function isSimulated(path: string): boolean {
  return path.split("/").includes("simulated");
}

function frame(tone: Tone): string {
  return tone === "dark"
    ? "overflow-hidden rounded-md border border-white/15 bg-[#0b1218]"
    : "overflow-hidden rounded-md border border-divider bg-white";
}

export function SimulatedGraphic({ tone = "light" }: { tone?: Tone }) {
  const stroke = tone === "dark" ? "#e7eef4" : "#155d79";
  return (
    <figure className={`flex h-56 flex-col items-center justify-center gap-3 ${frame(tone)}`}>
      <svg viewBox="0 0 140 80" className="h-24 w-40" aria-hidden="true">
        <rect x="8" y="30" width="46" height="34" fill="none" stroke={stroke} strokeWidth="3" />
        <path d="M8 30 22 16h46L54 30" fill="none" stroke={stroke} strokeWidth="3" />
        <path d="M54 30v34" stroke={stroke} strokeWidth="3" />
        <rect x="78" y="38" width="46" height="28" fill="none" stroke={stroke} strokeWidth="3" />
        <path d="M78 38 90 26h46L124 38" fill="none" stroke={stroke} strokeWidth="3" />
        <path d="M124 38v28" stroke={stroke} strokeWidth="3" />
      </svg>
      <figcaption className="text-sm font-semibold">Simulated graphic</figcaption>
    </figure>
  );
}

export function SubmissionPhoto({ path, tone = "light" }: { path: string; tone?: Tone }) {
  const trimmed = path.trim();
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState("");

  useEffect(() => {
    if (!trimmed || isRemote(trimmed) || isSimulated(trimmed)) return;
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!base || !key) {
      setFailed("This photo is in private storage, and the Supabase URL or anon key is not set in the browser.");
      return;
    }
    let cancelled = false;
    let objectUrl = "";
    const encoded = trimmed.split("/").map((part) => encodeURIComponent(part)).join("/");
    void (async () => {
      try {
        const session = await getSession();
        const response = await fetch(`${base}/storage/v1/object/authenticated/submission-photos/${encoded}`, {
          headers: { Authorization: `Bearer ${session.access_token}`, apikey: key },
        });
        if (!response.ok) throw new Error(`The photo did not load (${response.status}).`);
        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setSrc(objectUrl);
      } catch (error) {
        if (!cancelled) setFailed(errorMessage(error));
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [trimmed]);

  if (!trimmed) {
    return <p className={tone === "dark" ? "text-[#93a4b3]" : "text-muted"}>No photo was attached.</p>;
  }
  if (isSimulated(trimmed)) return <SimulatedGraphic tone={tone} />;
  if (failed) return <p role="alert">{failed}</p>;
  if (isRemote(trimmed)) {
    return (
      <img
        src={trimmed}
        alt="Photo submitted for this task"
        className={`h-56 w-full object-contain ${frame(tone)}`}
        onError={() => setFailed("This photo link did not load.")}
      />
    );
  }
  if (!src) return <p className={tone === "dark" ? "text-[#93a4b3]" : "text-muted"}>Loading the photo…</p>;
  return <img src={src} alt="Photo submitted for this task" className={`h-56 w-full object-contain ${frame(tone)}`} />;
}
