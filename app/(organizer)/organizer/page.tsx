import Link from "next/link";

export default function OrganizerPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 sm:py-24">
      <Link href="/" className="font-semibold text-accent hover:underline">Rally home</Link>
      <h1 className="mt-6 text-3xl font-bold tracking-tight">Organizer workspace</h1>
      <p className="mt-3 text-muted">Mission planning will appear here.</p>
    </main>
  );
}
