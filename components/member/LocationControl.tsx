"use client";
import { useEffect, useRef, useState } from "react";
import { shareLocation, stopSharingLocation } from "@/lib/data";

// Stop queues deletion after the last in-flight write.
export function LocationControl({ mission }: { mission: string }) {
  const [on, setOn] = useState(false),
    [message, setMessage] = useState(""),
    [retry, setRetry] = useState(false);
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    if (!on) return;
    let active = true,
      last = 0;
    const watch = navigator.geolocation.watchPosition(
      (pos) => {
        if (!active || Date.now() - last < 15000) return;
        last = Date.now();
        writes.current = writes.current
          .then(async () => {
            if (!active) return;
            await shareLocation({
              mission_id: mission,
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy_m: Math.ceil(pos.coords.accuracy),
            });
            if (active) setMessage("Location shared for this mission.");
          })
          .catch(() => {
            if (active) {
              setMessage("Location update failed.");
              setOn(false);
            }
          });
      },
      () => {
        if (active) {
          setMessage("Location unavailable. Check your browser permission.");
          setOn(false);
        }
      },
      { maximumAge: 10000, timeout: 15000 },
    );
    const stop = () => setOn(false);
    window.addEventListener("pagehide", stop);
    return () => {
      active = false;
      navigator.geolocation.clearWatch(watch);
      window.removeEventListener("pagehide", stop);
      writes.current = writes.current
        .then(async () => {
          await stopSharingLocation(mission);
        })
        .catch(() => {
          setMessage("Updates stopped. Retry removing your last shared spot.");
          setRetry(true);
        });
    };
  }, [mission, on]);
  return (
    <section>
      <button
        className="sharing"
        role="switch"
        aria-checked={on}
        disabled={retry}
        onClick={() => {
          if (on) {
            setMessage("Location updates stopped.");
            setOn(false);
          } else if (navigator.geolocation) {
            setMessage("Waiting for location permission…");
            setOn(true);
          } else setMessage("This browser does not provide location access.");
        }}
      >
        {on ? "Stop sharing location" : "Share my live location"}
      </button>
      <p className="hint" role="status">
        {message}
      </p>
      {retry && (
        <button
          className="quiet"
          onClick={() =>
            void stopSharingLocation(mission)
              .then(() => {
                setRetry(false);
                setMessage("Shared spot removed.");
              })
              .catch(() =>
                setMessage(
                  "Could not remove the spot. Check your connection and retry.",
                ),
              )
          }
        >
          Retry removal
        </button>
      )}
    </section>
  );
}
