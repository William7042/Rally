"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Chip } from "@/components/ui";
import { createGroup, getMyGroups, getSession, signIn, signUp } from "@/lib/data";
import type { Group, MissionType } from "@/lib/types";
import { errorMessage, MISSION_TYPES, needsSignIn, showSimulated, typeLabel } from "./format";
import { LightPage, lightField, lightPlainButton, LoadingNote, Problem, SimulatedBanner, TextLink } from "./ScreenState";

function authNextStep(message: string): string {
  if (/already exists/i.test(message)) return "Sign in with that email instead.";
  if (/not found/i.test(message)) return "Create an account, or try a different email.";
  if (/finish signing up/i.test(message)) return "Open the confirmation email, then sign in.";
  return "Check the email and password, then try again.";
}

export function GroupHome() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  const [email, setEmail] = useState("");
  const [groups, setGroups] = useState<Group[]>([]);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [authEmail, setAuthEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState<"in" | "up" | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<MissionType>("food");
  const [formError, setFormError] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let stopped = false;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const session = await getSession();
        const mine = await getMyGroups();
        if (stopped) return;
        setEmail(session.user.email);
        setGroups(mine);
        setSignedOut(false);
      } catch (cause) {
        if (stopped) return;
        const message = errorMessage(cause);
        if (needsSignIn(message)) setSignedOut(true);
        else setError(message);
      } finally {
        if (!stopped) setLoading(false);
      }
    })();
    return () => {
      stopped = true;
    };
  }, [attempt]);

  async function authenticate(mode: "in" | "up") {
    setAuthError("");
    if (!authEmail.trim() || !password) {
      setAuthError("Enter an email and a password.");
      return;
    }
    setAuthBusy(mode);
    try {
      if (mode === "in") await signIn(authEmail, password);
      else await signUp(authEmail, password);
      setPassword("");
      setAttempt((value) => value + 1);
    } catch (cause) {
      setAuthError(errorMessage(cause));
    } finally {
      setAuthBusy(null);
    }
  }

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setFormError("");
    if (!name.trim()) {
      setFormError("Enter a group name.");
      return;
    }
    setCreating(true);
    try {
      const result = await createGroup({ name: name.trim(), type });
      router.push(`/organizer/groups/${result.group.id}`);
    } catch (cause) {
      setFormError(errorMessage(cause));
      setCreating(false);
    }
  }

  if (loading) {
    return (
      <LightPage>
        <LoadingNote>Loading your groups…</LoadingNote>
      </LightPage>
    );
  }

  if (signedOut) {
    return (
      <LightPage>
        <TextLink href="/">Rally home</TextLink>
        <div className="mt-8 max-w-lg">
          <SimulatedBanner show={showSimulated()} />
          <h1 className="mt-4 text-4xl font-bold tracking-tight">Organizer</h1>
          <p className="mt-3 text-lg text-muted">Sign in to see your groups, or create an account.</p>
          <form
            className="mt-8 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void authenticate("in");
            }}
          >
            <label className="block text-sm font-semibold" htmlFor="organizer-email">
              Email
              <input
                id="organizer-email"
                type="email"
                autoComplete="username"
                className={`${lightField} mt-2`}
                value={authEmail}
                onChange={(event) => setAuthEmail(event.target.value)}
                required
              />
            </label>
            <label className="block text-sm font-semibold" htmlFor="organizer-password">
              Password
              <input
                id="organizer-password"
                type="password"
                autoComplete="current-password"
                className={`${lightField} mt-2`}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            {authError ? (
              <div role="alert" className="space-y-2">
                <p>{authError}</p>
                <p className="text-muted">{authNextStep(authError)}</p>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={authBusy !== null}>
                {authBusy === "in" ? "Signing in…" : "Sign in"}
              </Button>
              <button
                type="button"
                className={lightPlainButton}
                disabled={authBusy !== null}
                onClick={() => void authenticate("up")}
              >
                {authBusy === "up" ? "Creating the account…" : "Create account"}
              </button>
            </div>
          </form>
        </div>
      </LightPage>
    );
  }

  if (error) {
    return (
      <LightPage>
        <TextLink href="/">Rally home</TextLink>
        <div className="mt-8">
          <Problem message={error} onRetry={() => setAttempt((value) => value + 1)} />
        </div>
      </LightPage>
    );
  }

  return (
    <LightPage>
      <TextLink href="/">Rally home</TextLink>
      <div className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <SimulatedBanner show={showSimulated(...groups.map((group) => group.name))} />
          <h1 className="mt-4 text-4xl font-bold tracking-tight">Your groups</h1>
          <p className="mt-2 text-lg text-muted">Signed in as {email}</p>
        </div>
      </div>
      {groups.length === 0 ? (
        <p className="mt-8 text-lg">You do not have a group yet.</p>
      ) : (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2">
          {groups.map((group) => (
            <li key={group.id}>
              <Card>
                <div className="flex flex-wrap items-center gap-2">
                  <Chip>{typeLabel(group.type)}</Chip>
                  {group.name.includes("Simulated") ? <Chip>Simulated</Chip> : null}
                </div>
                <h2 className="mt-3 text-2xl font-semibold">{group.name}</h2>
                <div className="mt-4">
                  <Button onClick={() => router.push(`/organizer/groups/${group.id}`)}>Open group</Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <form className="mt-10 max-w-xl space-y-4" onSubmit={(event) => void onCreate(event)}>
        <h2 className="text-2xl font-semibold">Create a group</h2>
        <label className="block text-sm font-semibold" htmlFor="group-name">
          Group name
          <input id="group-name" className={`${lightField} mt-2`} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <fieldset>
          <legend className="text-sm font-semibold">Type</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {MISSION_TYPES.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={type === option}
                className={`min-h-11 rounded-full px-4 font-semibold ${type === option ? "bg-accent text-white" : "border border-divider bg-white text-ink"}`}
                onClick={() => setType(option)}
              >
                {typeLabel(option)}
              </button>
            ))}
          </div>
        </fieldset>
        {formError ? (
          <div role="alert">
            <p>{formError}</p>
            <p className="text-muted">Correct the problem and submit again.</p>
          </div>
        ) : null}
        <Button type="submit" disabled={creating}>
          {creating ? "Creating the group…" : "Create group"}
        </Button>
      </form>
    </LightPage>
  );
}
