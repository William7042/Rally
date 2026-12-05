import Link from "next/link";

export default function MemberPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 sm:py-24">
      <Link href="/" className="font-semibold text-accent hover:underline">Rally home</Link>
      <h1 className="mt-6 text-3xl font-bold tracking-tight">Member workspace</h1>
      <p className="mt-3 text-muted">Volunteer tasks will appear here.</p>
    </main>
  );
}
