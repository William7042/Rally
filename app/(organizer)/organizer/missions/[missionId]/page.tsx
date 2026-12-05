import { CommandScreen } from "@/components/organizer/CommandScreen";

export default async function MissionPage({ params }: { params: Promise<{ missionId: string }> }) {
  const { missionId } = await params;
  return <CommandScreen missionId={missionId} />;
}
