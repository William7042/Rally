import { demo } from "@/lib/data/fixtures";

export function POST() {
  return Response.json({ mission: demo.missions[0] });
}
