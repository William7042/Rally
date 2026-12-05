"use client";
import { useState } from "react";
import { Button, StatusBadge } from "@/components/ui";
import type { Job } from "./rehearsal";

export async function preparePhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bitmap.width * ratio));
    c.height = Math.max(1, Math.round(bitmap.height * ratio));
    c.getContext("2d")!.drawImage(bitmap, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob>((ok, fail) =>
      c.toBlob(
        (b) => (b ? ok(b) : fail(Error("Choose another photo."))),
        "image/jpeg",
        0.72,
      ),
    );
    return new File([blob], "task-proof.jpg", { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}
export type Action = "accept" | "decline" | "start" | "submit" | "join";
export function TaskCard({
  job,
  busy,
  act,
}: {
  job: Job;
  busy: boolean;
  act: (id: string, action: Action, file?: File, note?: string) => void;
}) {
  const [file, setFile] = useState<File>();
  const [note, setNote] = useState("");
  return (
    <article className="taskcard">
      <StatusBadge status={job.status} />
      <h2>{job.title}</h2>
      <dl>
        <dt>When</dt>
        <dd>{job.time}</dd>
        <dt>Where</dt>
        <dd>{job.place}</dd>
      </dl>
      <ol>
        {job.steps.slice(0, 5).map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
      <dl>
        <dt>Bring</dt>
        <dd>{job.bring}</dd>
        <dt>With</dt>
        <dd>{job.team}</dd>
      </dl>
      <p className="reason">
        <strong>Why you</strong> {job.reason}
      </p>
      {job.status === "assigned" && (
        <Button disabled={busy} onClick={() => act(job.id, "accept")}>
          Accept task
        </Button>
      )}
      {job.status === "accepted" && (
        <Button disabled={busy} onClick={() => act(job.id, "start")}>
          Start task
        </Button>
      )}
      {["assigned", "accepted"].includes(job.status) && (
        <button
          className="quiet"
          disabled={busy}
          onClick={() => act(job.id, "decline")}
        >
          Can’t do it
        </button>
      )}
      {job.status === "in_progress" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (file) act(job.id, "submit", file, note);
          }}
        >
          <label>
            Proof photo
            <input
              required
              type="file"
              accept="image/*"
              onChange={(e) => setFile(e.target.files?.[0])}
            />
          </label>
          <label>
            Handoff note
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What did you finish?"
            />
          </label>
          <Button type="submit" disabled={busy || !file}>
            Submit proof
          </Button>
        </form>
      )}
      {job.status === "submitted" && (
        <p role="status">Your organizer is reviewing the photo.</p>
      )}
    </article>
  );
}
