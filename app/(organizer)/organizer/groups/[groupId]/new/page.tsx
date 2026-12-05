import { NewMissionForm } from "@/components/organizer/NewMissionForm";

export default async function NewMissionPage({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  return <NewMissionForm groupId={groupId} />;
}
