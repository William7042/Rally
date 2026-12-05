import { demo } from "@/lib/data/fixtures";

export function POST() {
  return Response.json({ group: demo.groups[0] });
}
