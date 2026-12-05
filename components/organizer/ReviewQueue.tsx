"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { checkSubmission, getMembers, getMission, reviewSubmission, type GroupMember } from "@/lib/data";
import type { AiVerdict, MissionDetails } from "@/lib/types";
import { errorMessage } from "./format";
import { darkField, darkPlainButton, lightField, lightPlainButton, LoadingNote } from "./ScreenState";
import { SubmissionPhoto } from "./SubmissionPhoto";

const verdictLabel: Record<AiVerdict, string> = {
  ok: "Looks complete",
  unclear: "Unclear",
  mismatch: "Doesn't match",
};

function VerdictMark({ verdict }: { verdict: AiVerdict }) {
  const label = verdictLabel[verdict];
  return (
    <span className="inline-flex items-center gap-2 font-semibold">
      {verdict === "ok" ? (
        <svg className="size-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="9" />
          <path d="M8 12.5 11 15.5 16.5 9" />
        </svg>
      ) : verdict === "unclear" ? (
        <svg className="size-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.8.4-1 .9-1 1.7V14" />
          <path d="M12 17h.01" />
        </svg>
      ) : (
        <svg className="size-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="9" />
          <path d="m9 9 6 6M15 9l-6 6" />
        </svg>
      )}
      {label}
    </span>
  );
}

export function ReviewQueue({
  missionId,
  tone = "light",
  onReviewed,
}: {
  missionId: string;
  tone?: "light" | "dark";
  onReviewed?: () => void;
}) {
  const dark = tone === "dark";
  const [details, setDetails] = useState<MissionDetails | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [cardError, setCardError] = useState<Record<string, string>>({});
  const [redoId, setRedoId] = useState<string | null>(null);
  const [redoNote, setRedoNote] = useState("");

  const reload = useCallback(async () => {
    const next = await getMission(missionId);
    const people = await getMembers(next.mission.group_id);
    setDetails(next);
    setMembers(people);
    return next;
  }, [missionId]);

  useEffect(() => {
    let stopped = false;
    setLoading(true);
    setError("");
    void reload()
      .catch((cause: unknown) => {
        if (!stopped) setError(errorMessage(cause));
      })
      .finally(() => {
        if (!stopped) setLoading(false);
      });
    return () => {
      stopped = true;
    };
  }, [reload, attempt]);

  if (loading) return <LoadingNote dark={dark}>Loading photos…</LoadingNote>;
  if (error || !details) {
    return (
      <div role="alert" className="space-y-4">
        <p className="text-lg">{error || "The photos could not be loaded."}</p>
        <Button onClick={() => setAttempt((value) => value + 1)}>Retry</Button>
      </div>
    );
  }

  const pending = details.submissions.filter((submission) => submission.decision === null);
  if (pending.length === 0) {
    return <p className={dark ? "text-lg text-[#93a4b3]" : "text-lg text-muted"}>No photos are waiting.</p>;
  }

  const muted = dark ? "text-[#93a4b3]" : "text-muted";
  const field = dark ? darkField : lightField;
  const plain = dark ? darkPlainButton : lightPlainButton;

  return (
    <ul className="space-y-5">
      {pending.map((submission) => {
        const task = details.tasks.find((item) => item.id === submission.task_id);
        const member = members.find((item) => item.user_id === submission.user_id);
        const problem = cardError[submission.id];
        return (
          <li key={submission.id} className={dark ? "rounded-lg border border-white/10 p-4" : "rounded-lg border border-divider bg-white p-4"}>
            <h3 className="text-xl font-semibold">{task?.title ?? "Task"}</h3>
            <p className={`mt-1 ${muted}`}>{member?.name ?? "Group member"}</p>
            <div className="mt-4">
              <SubmissionPhoto path={submission.photo_path} tone={tone} />
            </div>
            <p className="mt-4 text-lg">{submission.note || "No note."}</p>
            <div className="mt-4">
              {submission.ai_verdict ? (
                <div className="space-y-2">
                  <p>
                    <VerdictMark verdict={submission.ai_verdict} />
                  </p>
                  {submission.ai_note ? <p className={muted}>{submission.ai_note}</p> : null}
                </div>
              ) : (
                <Button
                  disabled={busy === submission.id}
                  onClick={() => {
                    setBusy(submission.id);
                    setCardError((current) => ({ ...current, [submission.id]: "" }));
                    void checkSubmission(submission.id)
                      .then(() => reload())
                      .catch((cause: unknown) => {
                        setCardError((current) => ({ ...current, [submission.id]: errorMessage(cause) }));
                      })
                      .finally(() => setBusy(null));
                  }}
                >
                  {busy === submission.id ? "Checking the photo…" : "Check this photo"}
                </Button>
              )}
            </div>
            {problem ? (
              <p role="alert" className="mt-3">
                {problem} Try again.
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-3">
              <Button
                disabled={busy === submission.id}
                onClick={() => {
                  setBusy(submission.id);
                  setCardError((current) => ({ ...current, [submission.id]: "" }));
                  void reviewSubmission(submission.id, "approve")
                    .then(() => reload())
                    .then(() => onReviewed?.())
                    .catch((cause: unknown) => {
                      setCardError((current) => ({ ...current, [submission.id]: errorMessage(cause) }));
                    })
                    .finally(() => setBusy(null));
                }}
              >
                Approve
              </Button>
              <button type="button" className={plain} onClick={() => { setRedoId(submission.id); setRedoNote(""); }}>
                Redo
              </button>
            </div>
            {redoId === submission.id ? (
              <form
                className="mt-4 space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const note = redoNote.trim();
                  setBusy(submission.id);
                  setCardError((current) => ({ ...current, [submission.id]: "" }));
                  void reviewSubmission(submission.id, "redo", note || undefined)
                    .then(() => {
                      setRedoId(null);
                      setRedoNote("");
                      return reload();
                    })
                    .then(() => onReviewed?.())
                    .catch((cause: unknown) => {
                      setCardError((current) => ({ ...current, [submission.id]: errorMessage(cause) }));
                    })
                    .finally(() => setBusy(null));
                }}
              >
                <label className="block text-sm font-semibold" htmlFor={`redo-${submission.id}`}>
                  Reason for a redo (optional)
                </label>
                <textarea
                  id={`redo-${submission.id}`}
                  className={`${field} min-h-24 py-2`}
                  value={redoNote}
                  onChange={(event) => setRedoNote(event.target.value)}
                />
                <div className="flex flex-wrap gap-3">
                  <button type="submit" className={plain} disabled={busy === submission.id}>
                    Send back
                  </button>
                  <button type="button" className={plain} onClick={() => setRedoId(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
