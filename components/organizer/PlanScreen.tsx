"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { RallyMap } from "@/components/map/RallyMap";
import type { MapTask } from "@/components/map/types";
import { approvePlan, getGroup, getMembers, getMission, planMission, type GroupMember } from "@/lib/data";
import type { Assignment, Group, Mission, MissionDetails, PlanVersion, Task } from "@/lib/types";
import {
  errorMessage,
  formatStamp,
  formatTaskWhen,
  needsSignIn,
  requirementText,
  showSimulated,
} from "./format";
import { applySlots, buildDraft, isReplanMode, planWarnings, type DraftTask } from "./planDraft";
import { DarkPage, darkField, darkPlainButton, LoadingNote, Problem, SimulatedBanner, TextLink } from "./ScreenState";
import { MarkNote, StatusMark } from "./StatusMark";

function pickPlan(versions: PlanVersion[], versionId?: string): PlanVersion | null {
  if (versionId) return versions.find((version) => version.id === versionId) ?? null;
  const pending = versions.filter((version) => version.status === "pending");
  const pool = pending.length > 0 ? pending : versions;
  return [...pool].sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
}

export function PlanScreen({ missionId, versionId }: { missionId: string; versionId?: string }) {
  const router = useRouter();
  const [details, setDetails] = useState<MissionDetails | null>(null);
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState("");

  useEffect(() => {
    let stopped = false;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const next = await getMission(missionId);
        const [nextGroup, nextMembers] = await Promise.all([
          getGroup(next.mission.group_id),
          getMembers(next.mission.group_id),
        ]);
        if (stopped) return;
        setDetails(next);
        setGroup(nextGroup);
        setMembers(nextMembers);
      } catch (cause) {
        if (!stopped) setError(errorMessage(cause));
      } finally {
        if (!stopped) setLoading(false);
      }
    })();
    return () => {
      stopped = true;
    };
  }, [missionId, versionId, attempt]);

  if (loading) {
    return (
      <DarkPage>
        <div className="grid h-full place-items-center px-6">
          <LoadingNote dark>Loading the plan…</LoadingNote>
        </div>
      </DarkPage>
    );
  }

  if (error || !details || !group) {
    const message = error || "This plan could not be loaded.";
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

  const plan = pickPlan(details.plan_versions, versionId);
  if (versionId && !plan) {
    return (
      <DarkPage>
        <div className="grid h-full content-center px-6">
          <Problem dark message="That plan is not on this mission." href={`/organizer/missions/${missionId}`} hrefLabel="Back to the mission" />
        </div>
      </DarkPage>
    );
  }

  if (!plan) {
    return (
      <DarkPage>
        <div className="mx-auto flex h-full max-w-xl flex-col justify-center gap-4 px-6">
          <TextLink href={`/organizer/missions/${missionId}`} dark>Back to the mission</TextLink>
          <h1 className="text-3xl font-bold">No plan yet.</h1>
          {buildError ? (
            <div role="alert">
              <p>{buildError}</p>
              <p className="text-[#50605a]">Try building the plan again.</p>
            </div>
          ) : null}
          {building ? <p role="status">Building the plan…</p> : null}
          <Button
            disabled={building}
            onClick={() => {
              setBuilding(true);
              setBuildError("");
              void planMission(missionId)
                .then((result) => {
                  router.replace(`/organizer/missions/${missionId}/plan?version=${result.plan_version_id}`);
                })
                .catch((cause: unknown) => {
                  setBuildError(errorMessage(cause));
                  setBuilding(false);
                });
            }}
          >
            Build a plan
          </Button>
        </div>
      </DarkPage>
    );
  }

  return (
    <PlanEditor
      key={plan.id}
      missionId={missionId}
      plan={plan}
      mission={details.mission}
      tasks={details.tasks}
      assignments={details.assignments}
      versions={details.plan_versions}
      logs={details.agent_log}
      group={group}
      members={members}
    />
  );
}

function PlanEditor({
  missionId,
  plan,
  mission,
  tasks,
  assignments,
  versions,
  logs,
  group,
  members,
}: {
  missionId: string;
  plan: PlanVersion;
  mission: Mission;
  tasks: Task[];
  assignments: Assignment[];
  versions: PlanVersion[];
  logs: MissionDetails["agent_log"];
  group: Group;
  members: GroupMember[];
}) {
  const router = useRouter();
  const replan = isReplanMode(plan, versions, tasks.length);
  const log = useMemo(
    () => [...logs].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [logs],
  );
  const [draft, setDraft] = useState(() => buildDraft(plan, tasks, assignments));
  const adds = draft.filter((task) => task.op === "add");
  const [reduceMotion] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [skipped, setSkipped] = useState(false);
  const [logShown, setLogShown] = useState(() => (reduceMotion ? log.length : 0));
  const [pinsShown, setPinsShown] = useState(() => {
    if (reduceMotion) return adds.length;
    if (log.length === 0 && adds.length > 0) return 1;
    return 0;
  });
  const [openSteps, setOpenSteps] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [approveError, setApproveError] = useState("");
  const [rejectError, setRejectError] = useState("");
  const warnings = useMemo(() => planWarnings(draft, mission, members), [draft, mission, members]);
  const ready = log.length === 0 || logShown >= log.length;
  const sequenceDone = logShown >= log.length && pinsShown >= adds.length;

  useEffect(() => {
    if (reduceMotion || skipped) return;
    if (logShown < log.length) {
      const timer = window.setTimeout(() => setLogShown((count) => count + 1), 450);
      return () => window.clearTimeout(timer);
    }
    if (pinsShown < adds.length) {
      const timer = window.setTimeout(() => setPinsShown((count) => count + 1), 450);
      return () => window.clearTimeout(timer);
    }
  }, [reduceMotion, skipped, logShown, pinsShown, log.length, adds.length]);

  const mapTasks: MapTask[] = [];
  if (replan) {
    const updates = new Map(draft.filter((task) => task.op === "update" && task.taskId).map((task) => [task.taskId as string, task]));
    const cancels = new Set(draft.filter((task) => task.op === "cancel").map((task) => task.taskId));
    for (const task of tasks) {
      const update = updates.get(task.id);
      mapTasks.push({
        id: task.id,
        title: update?.title ?? task.title,
        lat: update?.lat ?? task.lat,
        lng: update?.lng ?? task.lng,
        status: cancels.has(task.id) ? "cancelled" : task.status,
        place: update?.place ?? task.place,
        pulse: cancels.has(task.id) || Boolean(update),
      });
    }
  }
  adds.forEach((task, index) => {
    if (index >= pinsShown) return;
    mapTasks.push({
      id: task.key,
      title: task.title,
      lat: task.lat,
      lng: task.lng,
      status: "open",
      place: task.place,
        pulse: replan,
        drop: !reduceMotion && !skipped && index === pinsShown - 1,
    });
  });

  const people = [...members].sort((a, b) => a.name.localeCompare(b.name));

  function assign(key: string, index: number, userId: string) {
    setDraft((current) =>
      current.map((task) => {
        if (task.key !== key) return task;
        return {
          ...task,
          slots: task.slots.map((slot, slotIndex) => {
            if (slotIndex !== index || slot.user_id === userId) return slot;
            return { user_id: userId, reason: userId ? "Reassigned by the organizer." : "" };
          }),
        };
      }),
    );
  }

  async function decide(approve: boolean) {
    setBusy(approve ? "approve" : "reject");
    setApproveError("");
    setRejectError("");
    try {
      if (approve) await approvePlan(plan.id, true, applySlots(plan.changes, draft));
      else await approvePlan(plan.id, false);
      router.push(`/organizer/missions/${missionId}`);
    } catch (cause) {
      const message = errorMessage(cause);
      if (approve) setApproveError(message);
      else setRejectError(message);
      setBusy(null);
    }
  }

  return (
    <DarkPage>
      <header className="border-b border-[#c9d3c3] px-5 py-4">
        <div className="flex flex-wrap gap-4">
          <TextLink href={`/organizer/missions/${missionId}`} dark>Back to the mission</TextLink>
          <TextLink href={`/organizer/groups/${group.id}`} dark>{group.name}</TextLink>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">{mission.goal}</h1>
          <SimulatedBanner show={showSimulated(group.name, mission.goal, plan.changes.summary)} />
          <StatusMark status={plan.status} />
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="org-frame relative m-3 min-h-0 flex-1">
          <RallyMap
            className="h-full w-full"
            tasks={mapTasks}
            people={[]}
            center={{ lat: mission.lat, lng: mission.lng }}
            onSelectTask={(id) => document.getElementById(`plan-task-${id}`)?.scrollIntoView({ block: "nearest" })}
          />
        </div>
        <aside className="org-panel min-h-0 w-full flex-1 overflow-y-auto lg:w-[32rem] lg:flex-none">
          <div className="space-y-6 p-5">
            {reduceMotion || sequenceDone ? null : (
              <button
                type="button"
                className={darkPlainButton}
                onClick={() => {
                  setSkipped(true);
                  setLogShown(log.length);
                  setPinsShown(adds.length);
                }}
              >
                Show all
              </button>
            )}
            {log.length > 0 ? (
              <ul className="space-y-3" aria-live="polite">
                {log.slice(0, logShown).map((entry) => (
                  <li key={entry.id}>
                    <p className="font-semibold">{entry.tool}</p>
                    <p>{entry.summary}</p>
                    <p className="text-sm text-[#50605a]">{formatStamp(entry.created_at)}</p>
                  </li>
                ))}
              </ul>
            ) : null}
            {ready ? <p className="text-lg">The plan is ready for review.</p> : null}
            <section>
              <h2 className="text-sm font-semibold tracking-wide text-[#50605a]">Summary</h2>
              <p className="mt-2 text-lg">{plan.changes.summary || "No summary."}</p>
            </section>
            <section>
              <h2 className="text-sm font-semibold tracking-wide text-[#50605a]">Why this time</h2>
              <p className="mt-2">{plan.changes.why_time || "No timing note."}</p>
            </section>
            <section>
              <h2 className="text-sm font-semibold tracking-wide text-[#50605a]">Supplies</h2>
              {plan.changes.supplies.length === 0 ? <p className="mt-2">None listed.</p> : (
                <ul className="mt-2 list-disc pl-5">
                  {plan.changes.supplies.map((item) => <li key={item}>{item}</li>)}
                </ul>
              )}
            </section>
            <section>
              <h2 className="text-sm font-semibold tracking-wide text-[#50605a]">Risks</h2>
              {plan.changes.risks.length === 0 ? <p className="mt-2">None listed.</p> : (
                <ul className="mt-2 list-disc pl-5">
                  {plan.changes.risks.map((item) => <li key={item}>{item}</li>)}
                </ul>
              )}
            </section>
            {warnings.length > 0 ? (
              <section className="space-y-2">
                <h2 className="text-sm font-semibold tracking-wide text-[#50605a]">Warnings</h2>
                <ul className="space-y-2">
                  {warnings.map((warning) => (
                    <li key={warning}><MarkNote>{warning}</MarkNote></li>
                  ))}
                </ul>
                <p className="text-[#50605a]">These are warnings. You can still approve.</p>
              </section>
            ) : null}
            {replan ? (
              <section className="space-y-3">
                <h2 className="text-xl font-semibold">Before</h2>
                {tasks.length === 0 ? <p>No tasks on the mission yet.</p> : null}
                <ul className="space-y-3">
                  {tasks.map((task) => {
                    const names = assignments
                      .filter((assignment) => assignment.task_id === task.id && assignment.status !== "declined")
                      .map((assignment) => members.find((member) => member.user_id === assignment.user_id)?.name ?? "Group member");
                    return (
                      <li id={`plan-task-${task.id}`} key={task.id} className="rounded-xl border border-[#c9d3c3] bg-white p-3">
                        <StatusMark status={task.status} />
                        <p className="mt-2 font-semibold">{task.title}</p>
                        <p className="text-sm text-[#50605a]">{names.length > 0 ? names.join(", ") : "Unassigned"}</p>
                        <p className="text-sm text-[#50605a]">{task.place} · {formatTaskWhen(task.starts_at, task.minutes)}</p>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
            <section className="space-y-3">
              <h2 className="text-xl font-semibold">{replan ? "After" : "Tasks"}</h2>
              {draft.map((task) => (
                <TaskCard
                  key={task.key}
                  task={task}
                  people={people}
                  open={openSteps[task.key] ?? false}
                  onToggle={() => setOpenSteps((current) => ({ ...current, [task.key]: !current[task.key] }))}
                  onAssign={(index, userId) => assign(task.key, index, userId)}
                />
              ))}
            </section>
            {plan.status === "pending" ? (
              <div className="space-y-3">
                {approveError ? (
                  <div role="alert">
                    <p>{approveError}</p>
                    <p>Edit the assignees and try again.</p>
                  </div>
                ) : null}
                {rejectError ? (
                  <div role="alert">
                    <p>{rejectError}</p>
                    <p className="text-[#50605a]">Try rejecting again.</p>
                  </div>
                ) : null}
                {busy ? <p role="status">Saving the decision…</p> : null}
                <div className="flex flex-wrap gap-3">
                  <Button disabled={busy !== null} onClick={() => void decide(true)}>Approve plan</Button>
                  <button type="button" className={darkPlainButton} disabled={busy !== null} onClick={() => void decide(false)}>
                    Reject plan
                  </button>
                </div>
              </div>
            ) : (
              <TextLink href={`/organizer/missions/${missionId}`} dark>Back to the mission</TextLink>
            )}
          </div>
        </aside>
      </div>
    </DarkPage>
  );
}

function TaskCard({
  task,
  people,
  open,
  onToggle,
  onAssign,
}: {
  task: DraftTask;
  people: GroupMember[];
  open: boolean;
  onToggle: () => void;
  onAssign: (index: number, userId: string) => void;
}) {
  const steps = open ? task.steps : task.steps.slice(0, 5);
  return (
    <article id={`plan-task-${task.key}`} className="rounded-xl border border-[#c9d3c3] bg-white p-4">
      {task.op === "cancel" ? <StatusMark status="cancelled" /> : null}
      <h3 className="text-lg font-semibold">{task.title}</h3>
      {task.op === "cancel" ? <p className="mt-2">This task would be cancelled.</p> : null}
      <p className="mt-2 text-sm text-[#50605a]">{task.place || "No place listed."} · {formatTaskWhen(task.starts_at, task.minutes)}</p>
      {steps.length > 0 ? (
        <ol className="mt-3 list-decimal space-y-1 pl-5">
          {steps.map((step, index) => <li key={`${step}-${index}`}>{step}</li>)}
        </ol>
      ) : null}
      {task.steps.length > 5 ? (
        <button type="button" className={`${darkPlainButton} mt-3`} onClick={onToggle}>
          {open ? "Show the first 5 steps" : "Show all steps"}
        </button>
      ) : null}
      {task.op !== "cancel" ? (
        <>
          <p className="mt-3 text-sm">{requirementText(task.requires, task.proof_needed)}</p>
          <div className="mt-3 space-y-3">
            {task.slots.map((slot, index) => (
              <div key={`${task.key}-${index}`}>
                <label className="block text-sm font-semibold" htmlFor={`${task.key}-person-${index}`}>
                  {`Assignee ${index + 1}`}
                  <select
                    id={`${task.key}-person-${index}`}
                    className={`${darkField} mt-1`}
                    value={slot.user_id}
                    onChange={(event) => onAssign(index, event.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {slot.user_id && !people.some((member) => member.user_id === slot.user_id) ? (
                      <option value={slot.user_id}>Assigned member</option>
                    ) : null}
                    {people.map((member) => (
                      <option key={member.user_id} value={member.user_id}>{member.name}</option>
                    ))}
                  </select>
                </label>
                {slot.user_id ? <p className="mt-1 text-sm text-[#50605a]">{slot.reason || "No reason yet."}</p> : null}
              </div>
            ))}
          </div>
        </>
      ) : null}
    </article>
  );
}
