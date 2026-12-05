import JoinVolunteer from "@/components/member/JoinVolunteer";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const { code } = await searchParams;
  return <JoinVolunteer initialCode={typeof code === "string" ? code : ""} />;
}
