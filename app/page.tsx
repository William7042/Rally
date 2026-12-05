import Link from "next/link";
import Image from "next/image";
import poster from "@/components/member/beach-cleanup.webp";
import { enabled } from "@/components/member/rehearsal";
export default function HomePage() {
  return (
    <main className="rallyhome">
      <header>
        <span className="brand">
          Rally<span>↗</span>
        </span>
        <Link href="/organizer">Organizer workspace ↗</Link>
      </header>
      <section className="homecover">
        <div>
          <p className="kicker">Volunteer workspace</p>
          <h1>
            Where can
            <br />I help?
          </h1>
          <p>
            Join your group, find your assignment, and check in with your team.
          </p>
          <Link className="homeprimary" href="/join">
            Join a group →
          </Link>
          <Link className="homeother" href="/member">
            Open my plan
          </Link>
        </div>
        <figure>
          <Image
            src={poster}
            alt="Volunteers cleaning the beach at Cape Hatteras"
            preload
          />
          <figcaption>Cape Hatteras · National Park Service</figcaption>
        </figure>
      </section>
      {enabled && (
        <Link className="demolink" href="/demo">
          <strong>Laptop demo</strong>
          <span>Open mission control ↗</span>
        </Link>
      )}
    </main>
  );
}
