import { demo } from "@/lib/data/fixtures";

export function POST() {
  return Response.json({
    reply: "Simulated reply: Here's a task from the demo mission.",
    suggestions: [
      {
        task_id: demo.tasks[0].id,
        why: "This task is part of the active demo mission.",
      },
    ],
  });
}
