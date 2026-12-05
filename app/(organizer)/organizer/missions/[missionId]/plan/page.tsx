import { PlanScreen } from "@/components/organizer/PlanScreen";

export default async function MissionPlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ missionId: string }>;
  searchParams: Promise<{ version?: string | string[] }>;
}) {
  const { missionId } = await params;
  const query = await searchParams;
  const version = Array.isArray(query.version) ? query.version[0] : query.version;
  return <PlanScreen missionId={missionId} versionId={version} />;
}
