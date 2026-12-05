"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSession, signIn, joinGroup } from "@/lib/data";
import { Button } from "@/components/ui";
export default function JoinVolunteer({
  initialCode,
}: {
  initialCode: string;
}) {
  const [code, setCode] = useState(initialCode),
    [identity, setIdentity] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [err, fail] = useState("");
  const router = useRouter();
  useEffect(() => {
    let active = true;
    getSession()
      .then((s) => {
        if (active) setIdentity(s.user.email);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <main className="joinpage">
      <Link className="brand" href="/">
        Rally<span>↗</span>
      </Link>
      <section>
        <p className="kicker">Volunteer access</p>
        <h1>Join your group</h1>
        <p>
          {initialCode
            ? "Your invite filled in the group code."
            : "Enter the code from your organizer’s invite."}
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            setBusy(true);
            fail("");
            try {
              if (!identity) {
                const session = await signIn(
                  String(form.get("email")),
                  String(form.get("password")),
                );
                setIdentity(session.user.email);
              }
              const { group } = await joinGroup(code.trim());
              router.push("/member?group=" + encodeURIComponent(group.id));
            } catch (error) {
              fail(
                error instanceof Error
                  ? error.message
                  : "Could not join group.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {identity ? (
            <p>
              Signed in as <b>{identity}</b>
            </p>
          ) : (
            !loading && (
              <>
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    autoComplete="username"
                    required
                  />
                </label>
                <label>
                  Password
                  <input
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    required
                  />
                </label>
              </>
            )
          )}
          <label>
            Group code
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoCapitalize="characters"
            />
          </label>
          {err && <p role="alert">{err}</p>}
          <Button type="submit" disabled={loading || busy}>
            {busy ? "Joining…" : "Join group"}
          </Button>
        </form>
      </section>
    </main>
  );
}
