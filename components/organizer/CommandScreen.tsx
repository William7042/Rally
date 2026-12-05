"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { RallyMap } from "@/components/map/RallyMap";
import type { MapFocus, MapPerson, MapTask } from "@/components/map/types";
import {
  getGroup,
  getLocations,
  getMembers,
  getMission,
  replanMission,
  subscribeMission,
  type GroupMember,
} from "@/lib/data";
import type { Group, MissionDetails } from "@/lib/types";
import {
  currentTaskTitle,
  errorMessage,
  formatLastSeen,
  formatStamp,
  formatTaskWhen,
  formatWindow,
  initials,
  isStale,
  needsSignIn,
  showSimulated,
} from "./format";
import { DarkPage, darkField, darkPlainButton, LoadingNote, Problem, SimulatedBanner, TextLink } from "./ScreenState";
import { StatusMark } from "./StatusMark";
import { ReviewQueue } from "./ReviewQueue";

interface CommandData {
  details: MissionDetails;
  group: Group;
  members: GroupMember[];
  locations: Awaited<ReturnType<typeof getLocations>>;
}

function memberName(members: GroupMember[], userId: string): string {
  return members.find((member) => member.user_id === userId)?.name ?? "Group member";
}

export function CommandScreen({ missionId }: { missionId: string }) {
  const router = useRouter();
  const [data, setData] = useState<CommandData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [locationError, setLocationError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [focus, setFocus] = useState<MapFocus>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [proofOpen, setProofOpen] = useState(false);
  const [changeOpen, setChangeOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [repairing, setRepairing] = useState(false);
  const [syncError, setSyncError] = useState("");
  const ready = useRef(false);

  useEffect(() => {
    let stopped = false;
    ready.current = false;
    setLoading(true);
    setError("");

    async function loadAll() {
      const details = await getMission(missionId);
      const [group, members, locations] = await Promise.all([
        getGroup(details.mission.group_id),
        getMembers(details.mission.group_id),
        getLocations(missionId),
      ]);
      if (stopped) return;
      ready.current = true;
      setError("");
      setData({ details, group, members, locations });
      setLocationError("");
      setLoading(false);
    }

    async function refreshLocations() {
      try {
        const locations = await getLocations(missionId);
        if (stopped) return;
        setData((current) => (current ? { ...current, locations } : current));
        setLocationError("");
      } catch (cause) {
        if (!stopped) setLocationError(errorMessage(cause));
      }
    }

    async function refreshMission() {
      try {
        const details = await getMission(missionId);
        if (stopped) return;
        setData((current) => (current ? { ...current, details } : current));
      } catch (cause) {
        if (!stopped && !ready.current) setError(errorMessage(cause));
      }
    }

    void loadAll().catch((cause: unknown) => {
      if (stopped) return;
      setError(errorMessage(cause));
      setLoading(false);
    });

    const timer = window.setInterval(() => {
      void refreshLocations();
    }, 5000);
    const unsubscribe = subscribeMission(missionId, () => {
      void refreshLocations();
      void refreshMission();
    });
    return () => {
      stopped = true;
      window.clearInterval(timer);
      unsubscribe();
    };
  }, [missionId, attempt]);

  function flyTo(lat: number, lng: number) {
    setFocus((current) => ({ lat, lng, token: (current?.token ?? 0) + 1 }));
  }

  if (loading) {
    return (
      <DarkPage>
        <div className="grid h-full place-items-center px-6">
          <LoadingNote dark>Loading the mission…</LoadingNote>
        </div>
      </DarkPage>
    );
  }

  if (error || !data) {
    const message = error || "This mission could not be loaded.";
    return (
      <DarkPage>
        <div className="grid h-full place-items-center px-6">
          {needsSignIn(message) ? (
            <Problem dark message={message} href="/organizer" hrefLabel="Go to sign in" />
          ) : (
            <Problem dark message={message} onRetry={() => setAttempt((value) => value + 1)} />
          )}
        </div>
      </DarkPage>
    );
  }

  const { details, group, members, locations } = data;
  const { mission, tasks, assignments, submissions, plan_versions: plans, agent_log: logs } = details;
  const pendingPlan = [...plans]
    .filter((plan) => plan.status === "pending")
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const approved = plans.some((plan) => plan.status === "approved");
  const waiting = submissions.filter((submission) => submission.decision === null).length;
  const people: MapPerson[] = locations.map((location) => {
    const name = memberName(members, location.user_id);
    const known = members.some((member) => member.user_id === location.user_id);
    return {
      userId: location.user_id,
      name,
      initials: known ? initials(name) : "?",
      lat: location.lat,
      lng: location.lng,
      accuracyM: location.accuracy_m,
      lastSeen: formatLastSeen(location.updated_at),
      taskTitle: currentTaskTitle(location.user_id, tasks, assignments),
      stale: isStale(location.updated_at),
    };
  });
  const mapTasks: MapTask[] = tasks.map((task) => {
    const lines = assignments
      .filter((assignment) => assignment.task_id === task.id && assignment.status !== "declined")
      .map((assignment) => {
        const name = memberName(members, assignment.user_id);
        return assignment.reason ? `${name} — ${assignment.reason}` : name;
      });
    return {
      id: task.id,
      title: task.title,
      lat: task.lat,
      lng: task.lng,
      status: task.status,
      place: task.place,
      detail: lines.length > 0 ? lines.join("; ") : undefined,
      pulse: task.id === selectedTaskId,
    };
  });
  const reports = tasks.filter((task) => task.status === "needs_help");
  const activity = [...logs].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const orderedTasks = [...tasks].sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.title.localeCompare(b.title));

  async function submitChange() {
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError("Describe what changed.");
      return;
    }
    setRepairing(true);
    setReasonError("");
    try {
      const result = await replanMission(missionId, trimmed);
      router.push(`/organizer/missions/${missionId}/plan?version=${result.plan_version_id}`);
    } catch (cause) {
      setRepairing(false);
      setReasonError(`${errorMessage(cause)} Try the update again.`);
    }
  }

  return (
    <DarkPage>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 px-5 py-4">
        <div className="min-w-0">
          <TextLink href={`/organizer/groups/${group.id}`} dark>
            ← Back to {group.name}
          </TextLink>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{mission.goal}</h1>
            <SimulatedBanner show={showSimulated(group.name, mission.goal)} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[#93a4b3]">
            <StatusMark status={mission.status} />
            <p>{formatWindow(mission.starts_at, mission.ends_at)}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => { setProofOpen(true); setChangeOpen(false); }}>
            {`Review proof (${waiting})`}
          </Button>
          {pendingPlan ? (
            <Button onClick={() => router.push(`/organizer/missions/${missionId}/plan?version=${pendingPlan.id}`)}>
              Review plan
            </Button>
          ) : null}
          <button
            type="button"
            className={darkPlainButton}
            onClick={() => { setChangeOpen((open) => !open); setProofOpen(false); }}
          >
            Report a change
          </button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="relative min-h-0 flex-1">
          <RallyMap
            className="h-full w-full"
            tasks={mapTasks}
            people={people}
            center={{ lat: mission.lat, lng: mission.lng }}
            focus={focus}
            onSelectTask={(id) => {
              const task = tasks.find((item) => item.id === id);
              setSelectedTaskId(id);
              setSelectedUserId(null);
              if (task) flyTo(task.lat, task.lng);
            }}
          />
        </div>
        <aside className="min-h-0 w-full flex-1 overflow-y-auto bg-[#15202b] lg:w-[28rem] lg:flex-none">
          {proofOpen ? (
            <div className="space-y-4 p-5">
              <button type="button" className={darkPlainButton} onClick={() => setProofOpen(false)}>
                Back to the mission
              </button>
              <h2 className="text-2xl font-semibold">Review proof</h2>
              {syncError ? <p role="alert">{syncError}</p> : null}
              <ReviewQueue
                missionId={missionId}
                tone="dark"
                onReviewed={() => {
                  setSyncError("");
                  void getMission(missionId).then((next) => {
                    setData((current) => (current ? { ...current, details: next } : current));
                  }).catch((cause: unknown) => setSyncError(errorMessage(cause)));
                }}
              />
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {changeOpen ? (
                <section className="space-y-3 p-5">
                  <h2 className="text-lg font-semibold">Report a change</h2>
                  {repairing ? <p role="status">Rally is repairing the plan…</p> : null}
                  <label className="block text-sm font-semibold" htmlFor="change-reason">
                    What changed?
                    <textarea
                      id="change-reason"
                      className={`${darkField} mt-2 min-h-28 py-2`}
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      disabled={repairing}
                    />
                  </label>
                  {reasonError ? <p role="alert">{reasonError}</p> : null}
                  <Button disabled={repairing} onClick={() => void submitChange()}>
                    Update the plan
                  </Button>
                </section>
              ) : null}
              <section className="p-5">
                <h2 className="text-sm font-semibold tracking-wide text-[#93a4b3]">Who is sharing</h2>
                {locationError ? (
                  <div role="alert" className="mt-3 space-y-3">
                    <p>{locationError}</p>
                    <Button
                      onClick={() => {
                        void getLocations(missionId)
                          .then((locations) => {
                            setData((current) => (current ? { ...current, locations } : current));
                            setLocationError("");
                          })
                          .catch((cause: unknown) => setLocationError(errorMessage(cause)));
                      }}
                    >
                      Retry
                    </Button>
                  </div>
                ) : null}
                {people.length === 0 ? <p className="mt-3">Nobody is sharing a location.</p> : null}
                <ul className="mt-3 space-y-2">
                  {people.map((person) => (
                    <li key={person.userId}>
                      <button
                        type="button"
                        className={`min-h-11 w-full rounded-md px-3 py-2 text-left hover:bg-white/5 ${selectedUserId === person.userId ? "border-l-4 border-[#9dcae0] bg-white/5" : ""}`}
                        onClick={() => {
                          setSelectedUserId(person.userId);
                          setSelectedTaskId(null);
                          flyTo(person.lat, person.lng);
                        }}
                      >
                        <span className="block font-semibold">{person.name}</span>
                        <span className="block text-sm text-[#93a4b3]">
                          {person.taskTitle ?? "No current task"}
                          {" · "}
                          {person.lastSeen}
                          {person.stale ? " · Stale" : ""}
                          {" · "}
                          {`±${Math.round(person.accuracyM)} m`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="p-5">
                <h2 className="text-sm font-semibold tracking-wide text-[#93a4b3]">Tasks</h2>
                {orderedTasks.length === 0 ? (
                  <div className="mt-3 space-y-3">
                    {approved ? (
                      <>
                        <p>This plan is approved. Tasks show up here once they are on the mission.</p>
                        <TextLink href={`/organizer/missions/${missionId}/plan`} dark>
                          Back to the plan
                        </TextLink>
                      </>
                    ) : (
                      <p>No tasks on this mission yet.</p>
                    )}
                  </div>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {orderedTasks.map((task) => (
                      <li key={task.id}>
                        <button
                          type="button"
                          className={`min-h-11 w-full rounded-md px-3 py-2 text-left hover:bg-white/5 ${selectedTaskId === task.id ? "border-l-4 border-[#9dcae0] bg-white/5" : ""}`}
                          onClick={() => {
                            setSelectedTaskId(task.id);
                            setSelectedUserId(null);
                            flyTo(task.lat, task.lng);
                          }}
                        >
                          <StatusMark status={task.status} />
                          <span className="mt-2 block font-semibold">{task.title}</span>
                          <span className="block text-sm text-[#93a4b3]">
                            {task.place} · {formatTaskWhen(task.starts_at, task.minutes)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="p-5">
                <h2 className="text-sm font-semibold tracking-wide text-[#93a4b3]">Activity</h2>
                {activity.length === 0 ? <p className="mt-3">No activity yet.</p> : null}
                <ul className="mt-3 space-y-3">
                  {activity.map((entry) => (
                    <li key={entry.id}>
                      <p className="font-semibold">{entry.tool}</p>
                      <p>{entry.summary}</p>
                      <p className="text-sm text-[#93a4b3]">{formatStamp(entry.created_at)}</p>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="p-5">
                <h2 className="text-sm font-semibold tracking-wide text-[#93a4b3]">Reports</h2>
                {reports.length === 0 ? <p className="mt-3">No problem reports.</p> : null}
                <ul className="mt-3 space-y-2">
                  {reports.map((task) => (
                    <li key={task.id}>
                      <button
                        type="button"
                        className="min-h-11 w-full rounded-md px-3 py-2 text-left hover:bg-white/5"
                        onClick={() => {
                          setSelectedTaskId(task.id);
                          flyTo(task.lat, task.lng);
                        }}
                      >
                        <StatusMark status={task.status} />
                        <span className="mt-2 block font-semibold">{task.title}</span>
                        <span className="block text-sm text-[#93a4b3]">{task.place}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}
        </aside>
      </div>
    </DarkPage>
  );
}
