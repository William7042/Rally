import { GroupScreen } from "@/components/organizer/GroupScreen";

export default async function GroupPage({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  return <GroupScreen groupId={groupId} />;
}
