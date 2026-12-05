"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { RallyMap } from "@/components/map/RallyMap";
import { createMission, getGroup, getMissions, planMission } from "@/lib/data";
import type { Mission, MissionType } from "@/lib/types";
import { DEFAULT_CENTER, errorMessage, localInputToIso, MISSION_TYPES, showSimulated, typeLabel } from "./format";
import { LightPage, lightField, LoadingNote, Problem, SimulatedBanner, TextLink } from "./ScreenState";

const safety: Partial<Record<MissionType, string>> = {
  food: "Confirm a food-safety check before you publish.",
  relief: "Volunteers only. Emergency number 911. Do not send people into hazard zones.",
  cleanup: "Do not assign needles or unknown chemicals. Members report them.",
};

function latestCenter(missions: Mission[]): { lat: number; lng: number } {
  const latest = [...missions].sort((a, b) => {
    const byStart = b.starts_at.localeCompare(a.starts_at);
    if (byStart !== 0) return byStart;
    return b.created_at.localeCompare(a.created_at);
  })[0];
  return latest ? { lat: latest.lat, lng: latest.lng } : DEFAULT_CENTER;
}

export function NewMissionForm({ groupId }: { groupId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [groupName, setGroupName] = useState("");
  const [type, setType] = useState<MissionType>("food");
  const [goal, setGoal] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [center, setCenter] = useState(DEFAULT_CENTER);
  const [picked, setPicked] = useState<{ lat: number; lng: number } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [savedMissionId, setSavedMissionId] = useState<string | null>(null);
  const [planError, setPlanError] = useState("");

  useEffect(() => {
    let stopped = false;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const [group, missions] = await Promise.all([getGroup(groupId), getMissions(groupId)]);
        if (stopped) return;
        setGroupName(group.name);
        setType(group.type);
        setCenter(latestCenter(missions));
      } catch (cause) {
        if (!stopped) setError(errorMessage(cause));
      } finally {
        if (!stopped) setLoading(false);
      }
    })();
    return () => {
      stopped = true;
    };
  }, [groupId, attempt]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (savedMissionId) return;
    const issues: string[] = [];
    if (!goal.trim()) issues.push("Write the goal for this mission.");
    const startsAt = localInputToIso(start);
    const endsAt = localInputToIso(end);
    const startLabel = type === "food" ? "Pickup time" : "Start";
    const endLabel = type === "food" ? "Use-by time" : "End";
    if (!startsAt || !endsAt) issues.push(`Enter a ${startLabel.toLowerCase()} and a ${endLabel.toLowerCase()}.`);
    else {
      if (Date.parse(startsAt) >= Date.parse(endsAt)) {
        issues.push(type === "food" ? "Pickup time has to be before the use-by time." : "The start has to be before the end.");
      }
      if (Date.parse(endsAt) <= Date.now()) {
        issues.push(type === "food" ? "The use-by time has to be in the future." : "The end has to be in the future.");
      }
    }
    if (!picked) issues.push("Click the map to set the mission location.");
    setProblems(issues);
    setPlanError("");
    setSavedMissionId(null);
    if (issues.length > 0 || !startsAt || !endsAt || !picked) return;

    setPending("Saving the mission…");
    let missionId = "";
    try {
      const created = await createMission({
        group_id: groupId,
        type,
        goal: goal.trim(),
        lat: picked.lat,
        lng: picked.lng,
        starts_at: startsAt,
        ends_at: endsAt,
      });
      missionId = created.mission.id;
    } catch (cause) {
      setPending(null);
      setPlanError(errorMessage(cause));
      return;
    }
    setPending("Building the plan…");
    try {
      const planned = await planMission(missionId);
      router.push(`/organizer/missions/${missionId}/plan?version=${planned.plan_version_id}`);
    } catch (cause) {
      setPending(null);
      setSavedMissionId(missionId);
      setPlanError(errorMessage(cause));
    }
  }

  if (loading) {
    return (
      <LightPage>
        <LoadingNote>Loading the group…</LoadingNote>
      </LightPage>
    );
  }

  if (error) {
    return (
      <LightPage>
        <TextLink href={`/organizer/groups/${groupId}`}>Back to the group</TextLink>
        <div className="mt-8">
          <Problem message={error} onRetry={() => setAttempt((value) => value + 1)} />
        </div>
      </LightPage>
    );
  }

  const note = safety[type];
  const startLabel = type === "food" ? "Pickup time" : "Start";
  const endLabel = type === "food" ? "Use-by time" : "End";

  return (
    <LightPage>
      <TextLink href={`/organizer/groups/${groupId}`}>Back to the group</TextLink>
      <div className="mt-6">
        <SimulatedBanner show={showSimulated(groupName, goal)} />
      </div>
      <h1 className="mt-4 text-4xl font-bold tracking-tight">New mission</h1>
      <p className="mt-2 text-lg text-muted">{groupName}</p>
      <form className="mt-8 grid gap-8 lg:grid-cols-2" onSubmit={(event) => void onSubmit(event)}>
        <div className="space-y-5">
          <fieldset>
            <legend className="text-sm font-semibold">Type</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {MISSION_TYPES.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={type === option}
                  className={`min-h-11 rounded-full px-4 font-semibold ${type === option ? "bg-accent text-white" : "border border-divider bg-white text-ink"}`}
                  onClick={() => setType(option)}
                >
                  {typeLabel(option)}
                </button>
              ))}
            </div>
          </fieldset>
          {note ? <p className="text-lg">{note}</p> : null}
          <label className="block text-sm font-semibold" htmlFor="mission-goal">
            Goal
            <textarea
              id="mission-goal"
              className={`${lightField} mt-2 min-h-40 py-3 text-xl`}
              value={goal}
              onChange={(event) => setGoal(event.target.value)}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-semibold" htmlFor="mission-start">
              {startLabel}
              <input
                id="mission-start"
                type="datetime-local"
                className={`${lightField} mt-2`}
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
            </label>
            <label className="block text-sm font-semibold" htmlFor="mission-end">
              {endLabel}
              <input
                id="mission-end"
                type="datetime-local"
                className={`${lightField} mt-2`}
                value={end}
                onChange={(event) => setEnd(event.target.value)}
              />
            </label>
          </div>
          <p className="text-lg" aria-live="polite">
            {picked
              ? `Pin: ${picked.lat.toFixed(5)}, ${picked.lng.toFixed(5)}`
              : "Click the map to place the pin."}
          </p>
          {problems.length > 0 ? (
            <div role="alert" className="space-y-2">
              {problems.map((problem) => (
                <p key={problem}>{problem}</p>
              ))}
              <p className="text-muted">Fix the form and submit again.</p>
            </div>
          ) : null}
          {planError ? (
            <div role="alert" className="space-y-2">
              <p>
                {savedMissionId
                  ? `The mission was saved, but the plan was not built. ${planError}`
                  : planError}
              </p>
              {savedMissionId ? (
                <TextLink href={`/organizer/missions/${savedMissionId}`}>Open the mission</TextLink>
              ) : (
                <p className="text-muted">Correct the problem and submit again.</p>
              )}
            </div>
          ) : null}
          {pending ? <p role="status" className="text-lg text-muted">{pending}</p> : null}
          {savedMissionId ? null : (
            <Button type="submit" disabled={pending !== null}>
              {pending ?? "Create mission"}
            </Button>
          )}
        </div>
        <div className="h-[32rem] overflow-hidden rounded-lg border border-divider">
          <RallyMap
            className="h-full w-full"
            tasks={[]}
            people={[]}
            center={center}
            picked={picked}
            onPick={(lat, lng) => setPicked({ lat, lng })}
          />
        </div>
      </form>
    </LightPage>
  );
}
