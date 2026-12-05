"use client";

import dynamic from "next/dynamic";
import { createContext, useContext } from "react";
import type { MapFocus, MapPerson, MapTask } from "./types";

export type { MapFocus, MapPerson, MapTask };

export type RallyMapProps = {
  tasks: MapTask[];
  people: MapPerson[];
  center: { lat: number; lng: number };
  focus?: MapFocus;
  onSelectTask?: (id: string) => void;
  onPick?: (lat: number, lng: number) => void;
  picked?: { lat: number; lng: number } | null;
  className?: string;
};

const FrameClass = createContext<string | undefined>(undefined);

function joinClass(...parts: Array<string | undefined>): string {
  return parts.filter((part) => part && part.trim().length > 0).join(" ");
}

function MapLoading() {
  const className = useContext(FrameClass);
  return (
    <div
      className={joinClass(
        "grid h-full w-full place-items-center bg-[#0b1218] text-sm text-[#d5dee6]",
        className,
      )}
      role="status"
    >
      Loading the map…
    </div>
  );
}

const RallyMapCanvas = dynamic<Omit<RallyMapProps, "className">>(
  () => import("./RallyMapCanvas"),
  { ssr: false, loading: () => <MapLoading /> },
);

export function RallyMap({ className, ...props }: RallyMapProps) {
  return (
    <FrameClass.Provider value={className}>
      <div className={joinClass("h-full w-full min-h-0", className)}>
        <RallyMapCanvas {...props} />
      </div>
    </FrameClass.Provider>
  );
}
