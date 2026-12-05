import type { GroupMember } from "@/lib/data";
import type { Assignment, Mission, PlanChanges, PlanTask, PlanVersion, Task } from "@/lib/types";

export interface AssigneeSlot {
  user_id: string;
  reason: string;
}

export interface DraftTask {
  key: string;
  changeIndex: number;
  op: "add" | "update" | "cancel";
  taskId?: string;
  title: string;
  steps: string[];
  place: string;
  lat: number;
  lng: number;
  starts_at: string;
  minutes: number;
  people_needed: number;
  requires: PlanTask["requires"];
  proof_needed: boolean;
  slots: AssigneeSlot[];
}

function padSlots(assignees: { user_id: string; reason: string }[], count: number): AssigneeSlot[] {
  const slots = assignees.slice(0, Math.max(0, count)).map((assignee) => ({
    user_id: assignee.user_id,
    reason: assignee.reason,
  }));
  while (slots.length < count) slots.push({ user_id: "", reason: "" });
  return slots;
}

export function isReplanMode(plan: PlanVersion, versions: PlanVersion[], taskCount: number): boolean {
  if (plan.changes.changes.some((change) => change.op !== "add")) return true;
  const olderApproved = versions.some((version) =>
    version.id !== plan.id && version.status === "approved" && version.created_at <= plan.created_at,
  );
  if (olderApproved) return true;
  return /revision/i.test(plan.changes.summary) && taskCount > 0;
}

export function buildDraft(plan: PlanVersion, tasks: Task[], assignments: Assignment[]): DraftTask[] {
  return plan.changes.changes.map((change, index) => {
    if (change.op === "add") {
      return {
        key: `add-${index}`,
        changeIndex: index,
        op: "add",
        title: change.task.title,
        steps: [...change.task.steps],
        place: change.task.place,
        lat: change.task.lat,
        lng: change.task.lng,
        starts_at: change.task.starts_at,
        minutes: change.task.minutes,
        people_needed: change.task.people_needed,
        requires: {
          transport: change.task.requires.transport,
          lifting: change.task.requires.lifting,
          certs: [...change.task.requires.certs],
        },
        proof_needed: change.task.proof_needed,
        slots: padSlots(change.task.assignees, change.task.people_needed),
      };
    }

    const task = tasks.find((item) => item.id === change.task_id);
    const currentAssignees = assignments
      .filter((assignment) => assignment.task_id === change.task_id && assignment.status !== "declined")
      .map((assignment) => ({ user_id: assignment.user_id, reason: assignment.reason }));

    if (change.op === "cancel") {
      return {
        key: `cancel-${change.task_id}`,
        changeIndex: index,
        op: "cancel",
        taskId: change.task_id,
        title: task?.title ?? "Task",
        steps: task?.steps ?? [],
        place: task?.place ?? "",
        lat: task?.lat ?? 0,
        lng: task?.lng ?? 0,
        starts_at: task?.starts_at ?? "",
        minutes: task?.minutes ?? 0,
        people_needed: 0,
        requires: {
          transport: task?.req_transport ?? "none",
          lifting: task?.req_lifting ?? "none",
          certs: task ? [...task.req_certs] : [],
        },
        proof_needed: task?.proof_needed ?? false,
        slots: [],
      };
    }

    const fields = change.fields;
    const peopleNeeded = fields.people_needed ?? task?.people_needed ?? fields.assignees?.length ?? currentAssignees.length;
    return {
      key: `update-${change.task_id}`,
      changeIndex: index,
      op: "update",
      taskId: change.task_id,
      title: fields.title ?? task?.title ?? "Updated task",
      steps: fields.steps ? [...fields.steps] : task?.steps ? [...task.steps] : [],
      place: fields.place ?? task?.place ?? "",
      lat: fields.lat ?? task?.lat ?? 0,
      lng: fields.lng ?? task?.lng ?? 0,
      starts_at: fields.starts_at ?? task?.starts_at ?? "",
      minutes: fields.minutes ?? task?.minutes ?? 0,
      people_needed: peopleNeeded,
      requires: fields.requires
        ? {
            transport: fields.requires.transport,
            lifting: fields.requires.lifting,
            certs: [...fields.requires.certs],
          }
        : {
            transport: task?.req_transport ?? "none",
            lifting: task?.req_lifting ?? "none",
            certs: task ? [...task.req_certs] : [],
          },
      proof_needed: fields.proof_needed ?? task?.proof_needed ?? false,
      slots: padSlots(fields.assignees ?? currentAssignees, peopleNeeded),
    };
  });
}

export function filledAssignees(slots: AssigneeSlot[]): { user_id: string; reason: string }[] {
  const seen = new Set<string>();
  const assignees: { user_id: string; reason: string }[] = [];
  for (const slot of slots) {
    if (!slot.user_id || seen.has(slot.user_id)) continue;
    seen.add(slot.user_id);
    assignees.push({ user_id: slot.user_id, reason: slot.reason });
  }
  return assignees;
}

export function applySlots(changes: PlanChanges, drafts: DraftTask[]): PlanChanges {
  const byIndex = new Map(drafts.map((draft) => [draft.changeIndex, draft]));
  return {
    summary: changes.summary,
    why_time: changes.why_time,
    supplies: [...changes.supplies],
    risks: [...changes.risks],
    changes: changes.changes.map((change, index) => {
      const draft = byIndex.get(index);
      if (!draft || change.op === "cancel") return change;
      const assignees = filledAssignees(draft.slots);
      if (change.op === "add") return { op: "add", task: { ...change.task, assignees } };
      return { op: "update", task_id: change.task_id, fields: { ...change.fields, assignees } };
    }),
  };
}

function assignedIds(task: DraftTask): string[] {
  return filledAssignees(task.slots).map((assignee) => assignee.user_id);
}

export function planWarnings(drafts: DraftTask[], mission: Mission, members: GroupMember[]): string[] {
  const warnings: string[] = [];
  const active = drafts.filter((task) => task.op !== "cancel");
  const profiles = new Map(members.map((member) => [member.user_id, member]));
  const missionStart = Date.parse(mission.starts_at);
  const missionEnd = Date.parse(mission.ends_at);

  for (const task of active) {
    const ids = assignedIds(task);
    if (task.people_needed > 0 && ids.length === 0) {
      warnings.push(`${task.title} has nobody assigned.`);
    } else if (ids.length < task.people_needed) {
      warnings.push(`${task.title} needs ${task.people_needed} people and has ${ids.length}.`);
    }
    const start = Date.parse(task.starts_at);
    if (!Number.isNaN(start) && !Number.isNaN(missionStart) && !Number.isNaN(missionEnd)) {
      const end = start + task.minutes * 60_000;
      if (start < missionStart || end > missionEnd) warnings.push(`${task.title} is outside the mission window.`);
    }
    for (const id of ids) {
      const member = profiles.get(id);
      if (member?.age_band !== "minor") continue;
      if (ids.length === 1) warnings.push(`${member.name} is a minor and the only person on ${task.title}.`);
      if (task.requires.transport === "car" || task.requires.transport === "truck") {
        warnings.push(`${member.name} is a minor assigned to a car or truck task: ${task.title}.`);
      }
    }
  }

  const spans: { id: string; key: string; title: string; start: number; end: number }[] = [];
  for (const task of active) {
    const start = Date.parse(task.starts_at);
    if (Number.isNaN(start)) continue;
    const end = start + task.minutes * 60_000;
    for (const id of assignedIds(task)) spans.push({ id, key: task.key, title: task.title, start, end });
  }
  for (let i = 0; i < spans.length; i += 1) {
    for (let j = i + 1; j < spans.length; j += 1) {
      const left = spans[i];
      const right = spans[j];
      if (left.id !== right.id || left.key === right.key) continue;
      if (left.start < right.end && right.start < left.end) {
        const name = profiles.get(left.id)?.name ?? "A member";
        warnings.push(`${name} is on overlapping tasks: ${left.title} and ${right.title}.`);
      }
    }
  }
  return warnings;
}
