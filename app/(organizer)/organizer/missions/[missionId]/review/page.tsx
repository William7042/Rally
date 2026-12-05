import { ReviewQueue } from "@/components/organizer/ReviewQueue";
import { showSimulated } from "@/components/organizer/format";
import { LightPage, SimulatedBanner, TextLink } from "@/components/organizer/ScreenState";

export default async function ReviewPage({ params }: { params: Promise<{ missionId: string }> }) {
  const { missionId } = await params;
  return (
    <LightPage>
      <TextLink href={`/organizer/missions/${missionId}`}>Back to the mission</TextLink>
      <div className="mt-6">
        <SimulatedBanner show={showSimulated()} />
      </div>
      <h1 className="mt-4 text-4xl font-bold tracking-tight">Review proof</h1>
      <div className="mt-8 max-w-2xl">
        <ReviewQueue missionId={missionId} />
      </div>
    </LightPage>
  );
}
