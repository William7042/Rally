import DemoDesk from "@/components/member/DemoDesk";
import { enabled } from "@/components/member/rehearsal";
import { notFound } from "next/navigation";
export default function Page(){if(!enabled)notFound();return <DemoDesk/>;}

