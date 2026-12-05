import { demo } from "@/lib/data/fixtures";

export function POST() {
  return Response.json({ submission: demo.submissions[0] });
}
