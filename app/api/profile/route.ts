import { demo } from "@/lib/data/fixtures";

export function PUT() {
  return Response.json({ profile: demo.profiles[0] });
}
