import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 sm:py-24">
      <h1 className="text-5xl font-bold tracking-tight">Rally</h1>
      <p className="mt-3 text-lg text-muted">Coordinate volunteer missions.</p>
      <nav aria-label="Rally workspaces" className="mt-10 divide-y divide-divider border-y border-divider">
        <Link href="/organizer" className="block py-4 font-semibold text-accent hover:underline">
          Organizer workspace
        </Link>
        <Link href="/member" className="block py-4 font-semibold text-accent hover:underline">
          Member workspace
        </Link>
      </nav>
    </main>
  );
}
