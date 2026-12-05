import { test } from "node:test";
import assert from "node:assert/strict";
import { decline, initial, jobs } from "@/components/member/rehearsal";
import type { ModelClient } from "./agent";
import { proposeRehearsal, rehearsalSchema } from "./rehearsal";
import { AiError } from "./store";

test("the AI draft uses the submitted goal and returns the generated task and its map pin", async (context) => {
  context.mock.method(globalThis, "fetch", async () => {
    throw new Error("offline");
  });
  const goal = "Set up a new shoreline bag-sorting station";
  const client: ModelClient = {
    responses: {
      async create(body) {
        const items = body.input as Array<{ content: string }>;
        const input = JSON.parse(items[0].content);
        const output = input.mission ? {
          summary: goal, why_this_time: "Fits the morning window.",
          supplies: ["Gloves"], risks: [], warnings: [],
          tasks: [{
            title: "Staff the shoreline sorting station", place: "Shoreline station",
            lat: 40.5838, lng: -73.8160, starts_at: input.mission.starts_at,
            minutes: 30, people_needed: 1, steps: ["Sort the filled bags."],
            requires: { transport: "none", lifting: "light", certs: [] },
            proof: "", use_by: "", assignees: [],
          }],
        } : {
          tasks: [{ task: 0, assignees: [{ user_id: "maya", reason: "Shoreline cleanup skills." }] }],
          warnings: [],
        };
        if (input.mission) assert.match(items[0].content, /Set up a new shoreline bag-sorting station/);
        return { output: [{ type: "message", content: [] }], output_text: JSON.stringify(output) };
      },
    },
  };
  const proposal = await proposeRehearsal({ action: "plan", goal }, client);
  assert.equal(proposal.source, "ai");
  assert.equal(proposal.jobs[0].title, "Staff the shoreline sorting station");
  assert.equal(proposal.jobs[0].lat, 40.5838);
  assert.equal(proposal.jobs[0].owner, "maya");
  assert.ok(proposal.activity.some((line) => /not checked/i.test(line)));
});

function canceledPickup() {
  const show = initial();
  show.jobs = jobs();
  show.jobs[0].status = "verified";
  decline(show, show.jobs[1]);
  return rehearsalSchema.parse({
    action: "replan", goal: show.goal, reason: "Sam declined the pickup",
    jobs: show.jobs, startsAt: "2026-12-06T09:00:00-05:00", dropoutTaskId: show.repairTaskId,
  });
}

test("the rehearsal executes the candidate tool against the declined pickup and previews only its replacement", async () => {
  let calls = 0;
  const client: ModelClient = {
    responses: {
      async create(body) {
        calls++;
        const task = {
          title: "Collect the filled bags", place: "Dune Lot", lat: 40.5841, lng: -73.8181,
          starts_at: "2026-12-06T15:00:00Z", minutes: 30, people_needed: 1, steps: ["Collect the bags."],
          requires: { transport: "car", lifting: "light", certs: [] }, proof: "", use_by: "",
          assignees: [{ user_id: "noor", reason: "Has a car and can make the pickup." }],
        };
        if (calls === 1) {
          return {
            output: [{
              type: "function_call", name: "find_candidates", call_id: "c1",
              arguments: JSON.stringify({ ...task, task_id: "drive", already_assigned_in_this_plan: [] }),
            }],
            output_text: "",
          };
        }
        const items = body.input as Array<{ type?: string; output?: string }>;
        const tool = items.find((item) => item.type === "function_call_output");
        assert.deepEqual(JSON.parse(tool?.output ?? "{}").candidates.map((member: { user_id: string }) => member.user_id), ["noor"]);
        return {
          output: [{ type: "message", content: [] }],
          output_text: JSON.stringify({
            summary: "The pickup has a qualified replacement.", warnings: [],
            changes: [{ op: "reassign", task_id: "drive", task, why: "Sam declined." }],
          }),
        };
      },
    },
  };
  const input = canceledPickup();
  assert.equal(input.action, "replan");
  if (input.action !== "replan") throw new Error("Expected a replan snapshot.");
  const proposal = await proposeRehearsal(input, client);
  assert.equal(calls, 2);
  assert.equal(proposal.source, "ai");
  assert.deepEqual(proposal.changedJobIds, ["drive"]);
  assert.equal(proposal.jobs.find((job) => job.id === "drive")?.owner, "noor");
  assert.equal(input.jobs.find((job) => job.id === "drive")?.owner, "");
  assert.equal(proposal.jobs.find((job) => job.id === "shore")?.status, "verified");
  assert.ok(proposal.activity.some((line) => line.includes("Found 1 qualified")));
});

test("a model failure falls back to an eligible replacement with an honest label", async () => {
  const client: ModelClient = { responses: { async create() { throw new Error("offline"); } } };
  const proposal = await proposeRehearsal(canceledPickup(), client);
  assert.equal(proposal.source, "rules");
  assert.deepEqual(proposal.changedJobIds, ["drive"]);
  assert.equal(proposal.jobs.find((job) => job.id === "drive")?.owner, "noor");
});

test("a model failure returns an error for live plan creation", async (context) => {
  context.mock.method(globalThis, "fetch", async () => {
    throw new Error("offline");
  });
  const client: ModelClient = { responses: { async create() { throw new Error("offline"); } } };
  await assert.rejects(
    proposeRehearsal({ action: "plan", goal: "Clean the beach" }, client),
    (error) => error instanceof AiError && error.status === 502,
  );
});

test("the API snapshot drops uploaded images and private notes before planning", () => {
  const result = rehearsalSchema.parse({
    action: "replan", goal: "Beach cleanup", reason: "Review coverage",
    jobs: jobs().map((job) => ({ ...job, proof: "data:image/jpeg;base64,example", note: "Proof note" })),
  });
  assert.equal(result.action, "replan");
  if (result.action !== "replan") throw new Error("Expected a replan snapshot.");
  assert.ok(result.jobs.every((job) => !("proof" in job || "note" in job)));
});
