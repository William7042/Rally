import { demo } from "@/lib/data/fixtures";

export function POST() {
  return Response.json({ task: demo.tasks[0] });
}
