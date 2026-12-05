import { z } from "zod";
import { uuid } from "./api";

const missionType = z.enum(["food", "cleanup", "relief", "custom"]);
const transport = z.enum(["none", "bike", "car", "truck"]);
const lifting = z.enum(["none", "light", "heavy"]);
const ageBand = z.enum(["minor", "adult"]);
const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);
const timestamp = z.iso.datetime({ offset: true });
const title = z.string().trim().min(1).max(200);
const note = z.string().max(2000);
const words = z.array(z.string().trim().min(1).max(200)).max(100);
const steps = z.array(z.string().trim().min(1).max(2000)).max(100);

export const groupSchema = z.object({ name: title, type: missionType });
export const joinSchema = z.object({ code: z.string().trim().min(1).max(64).toUpperCase() });

export const profileSchema = z.object({
  profile: z.object({
    name: title,
    skills: words,
    certs: words,
    transport,
    lifting,
    mobility: words,
    languages: words,
    interests: words,
    age_band: ageBand,
    radius_km: z.number().min(0).max(40_000),
    notes: note,
  }),
});

export const missionSchema = z.object({
  group_id: uuid,
  type: missionType,
  goal: z.string().trim().min(1).max(5000),
  lat,
  lng,
  starts_at: timestamp,
  ends_at: timestamp,
}).refine(({ starts_at, ends_at }) => Date.parse(starts_at) < Date.parse(ends_at), {
  message: "Must be later than starts_at.",
  path: ["ends_at"],
});

const planTask = z.object({
  title,
  steps,
  place: title,
  lat,
  lng,
  starts_at: timestamp,
  minutes: z.number().int().min(1).max(2147483647),
  people_needed: z.number().int().min(1).max(2147483647),
  requires: z.object({ transport, lifting, certs: words }),
  proof_needed: z.boolean(),
  assignees: z.array(z.object({ user_id: uuid, reason: note })).max(100),
});

const change = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), task: planTask }),
  z.object({ op: z.literal("update"), task_id: uuid, fields: planTask.partial() }),
  z.object({ op: z.literal("cancel"), task_id: uuid }),
]);

export const approvalSchema = z.object({
  approve: z.boolean(),
  changes: z.object({
    summary: note,
    why_time: note,
    supplies: words,
    risks: steps,
    changes: z.array(change).max(200),
  }).optional(),
});

export const responseSchema = z.object({
  action: z.enum(["accept", "decline", "start", "help", "join"]),
  note: note.optional(),
});

export const reviewSchema = z.object({
  decision: z.enum(["approve", "redo"]),
  note: note.optional(),
});

export const locationSchema = z.object({
  mission_id: uuid,
  lat,
  lng,
  accuracy_m: z.number().min(0),
});
