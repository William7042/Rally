import MemberView from "@/components/member/MemberView";
export default async function Page({searchParams}:{searchParams:Promise<{as?:string}>}){
  return <MemberView actor={(await searchParams).as}/>;
}
