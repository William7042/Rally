import { demo } from "@/lib/data/fixtures";

export function POST() {
  return Response.json({ plan_version_id: demo.plan_versions[0].id });
}
