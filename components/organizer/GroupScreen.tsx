"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, Button, Card, Chip } from "@/components/ui";
import { getGroup, getMembers, getMissions, getSession, type GroupMember } from "@/lib/data";
import type { Group, Mission } from "@/lib/types";
import { qrSvg } from "./qr";
import {
  errorMessage,
  formatWindow,
  liftingLabel,
  needsSignIn,
  roleLabel,
  showSimulated,
  transportLabel,
  typeLabel,
} from "./format";
import { LightPage, lightPlainButton, LoadingNote, Problem, SimulatedBanner, TextLink } from "./ScreenState";
import { StatusMark } from "./StatusMark";

function JoinCode({ code }: { code: string }) {
  const [payload, setPayload] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");

  useEffect(() => {
    setPayload(`${window.location.origin}/member?code=${encodeURIComponent(code)}`);
  }, [code]);

  return (
    <Card>
      <p className="text-sm font-semibold text-muted">Join code</p>
      <p className="org-code mt-2 text-5xl font-bold tracking-[0.14em]">{code}</p>
      <button
        type="button"
        className={`${lightPlainButton} mt-4`}
        onClick={() => {
          void (async () => {
            try {
              await navigator.clipboard.writeText(code);
              setCopied(true);
              setCopyError("");
            } catch {
              setCopied(false);
              setCopyError("Copy didn’t work. Select the code and copy it.");
            }
          })();
        }}
      >
        {copied ? "Copied" : "Copy code"}
      </button>
      {copyError ? <p role="alert" className="mt-3">{copyError}</p> : null}
      <div className="mt-6 max-w-56">
        {payload ? (
          <div
            role="img"
            aria-label={`QR code to join with code ${code}`}
            dangerouslySetInnerHTML={{ __html: qrSvg(payload) }}
          />
        ) : (
          <p className="text-muted">Preparing the QR code…</p>
        )}
      </div>
      <p className="mt-3 text-lg font-semibold">{code}</p>
      {payload ? <p className="mt-1 break-all text-sm text-muted">{payload}</p> : null}
    </Card>
  );
}

function MemberRow({ member, organizerView }: { member: GroupMember; organizerView: boolean }) {
  return (
    <li className="flex gap-4 py-4">
      <Avatar name={member.name} />
      <div className="min-w-0">
        <p className="text-lg font-semibold">{member.name}</p>
        <p className="text-muted">{roleLabel(member.role)}</p>
        <p className="mt-2">{member.skills.length > 0 ? `Skills: ${member.skills.join(", ")}` : "No skills listed."}</p>
        {organizerView ? (
          <dl className="mt-3 space-y-1 text-sm text-muted">
            {member.certs.length > 0 ? (
              <div>
                <dt className="inline font-semibold text-ink">Certificates: </dt>
                <dd className="inline">{member.certs.join(", ")}</dd>
              </div>
            ) : null}
            {member.transport !== "none" ? (
              <div>
                <dt className="inline font-semibold text-ink">Transport: </dt>
                <dd className="inline">{transportLabel(member.transport)}</dd>
              </div>
            ) : null}
            {member.lifting !== "none" ? (
              <div>
                <dt className="inline font-semibold text-ink">Lifting: </dt>
                <dd className="inline">{liftingLabel(member.lifting)}</dd>
              </div>
            ) : null}
            {member.mobility.length > 0 ? (
              <div>
                <dt className="inline font-semibold text-ink">Mobility: </dt>
                <dd className="inline">{member.mobility.join(", ")}</dd>
              </div>
            ) : null}
            {member.languages.length > 0 ? (
              <div>
                <dt className="inline font-semibold text-ink">Languages: </dt>
                <dd className="inline">{member.languages.join(", ")}</dd>
              </div>
            ) : null}
            <div>
              <dt className="inline font-semibold text-ink">Age band: </dt>
              <dd className="inline">{member.age_band === "minor" ? "Minor" : "Adult"}</dd>
            </div>
            {member.radius_km > 0 ? (
              <div>
                <dt className="inline font-semibold text-ink">Radius: </dt>
                <dd className="inline">{member.radius_km} km</dd>
              </div>
            ) : null}
            {member.availability.trim() ? (
              <div>
                <dt className="inline font-semibold text-ink">Availability: </dt>
                <dd className="inline">{member.availability}</dd>
              </div>
            ) : null}
            {member.notes.trim() ? (
              <div>
                <dt className="inline font-semibold text-ink">Notes: </dt>
                <dd className="inline">{member.notes}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </div>
    </li>
  );
}

export function GroupScreen({ groupId }: { groupId: string }) {
  const router = useRouter();
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [userId, setUserId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stopped = false;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const session = await getSession();
        const [nextGroup, nextMembers, nextMissions] = await Promise.all([
          getGroup(groupId),
          getMembers(groupId),
          getMissions(groupId),
        ]);
        if (stopped) return;
        setUserId(session.user.id);
        setGroup(nextGroup);
        setMembers(nextMembers);
        setMissions([...nextMissions].sort((a, b) => b.starts_at.localeCompare(a.starts_at)));
      } catch (cause) {
        if (!stopped) setError(errorMessage(cause));
      } finally {
        if (!stopped) setLoading(false);
      }
    })();
    return () => {
      stopped = true;
    };
  }, [groupId, attempt]);

  if (loading) {
    return (
      <LightPage>
        <LoadingNote>Loading the group…</LoadingNote>
      </LightPage>
    );
  }

  if (error || !group) {
    const message = error || "This group could not be loaded.";
    return (
      <LightPage>
        <TextLink href="/organizer">← Back to groups</TextLink>
        <div className="mt-8">
          {needsSignIn(message) ? (
            <Problem message={message} href="/organizer" hrefLabel="Go to sign in" />
          ) : (
            <Problem message={message} onRetry={() => setAttempt((value) => value + 1)} />
          )}
        </div>
      </LightPage>
    );
  }

  const me = members.find((member) => member.user_id === userId);
  const organizerView = me?.role === "organizer";

  return (
    <LightPage>
      <TextLink href="/organizer">← Back to groups</TextLink>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Chip>{typeLabel(group.type)}</Chip>
        <SimulatedBanner show={showSimulated(group.name)} />
      </div>
      <h1 className="mt-4 text-4xl font-bold tracking-tight">{group.name}</h1>
      <p className="mt-2 text-lg text-muted">
        {me ? `Your role: ${roleLabel(me.role)}` : "You are not a member of this group."}
      </p>
      <div className="mt-8 grid gap-8 lg:grid-cols-[18rem_1fr]">
        <JoinCode code={group.join_code} />
        <div className="space-y-10">
          <section>
            <h2 className="text-2xl font-semibold">Members</h2>
            {members.length === 0 ? (
              <p className="mt-3 text-muted">No members yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-divider">
                {members.map((member) => (
                  <MemberRow key={member.user_id} member={member} organizerView={organizerView} />
                ))}
              </ul>
            )}
          </section>
          <section>
            <h2 className="text-2xl font-semibold">Missions</h2>
            {missions.length === 0 ? <p className="mt-3 text-lg">No missions yet.</p> : null}
            <ul className="mt-4 space-y-4">
              {missions.map((mission) => (
                <li key={mission.id}>
                  <Card>
                    <StatusMark status={mission.status} />
                    <h3 className="mt-3 text-xl font-semibold">{mission.goal}</h3>
                    <p className="mt-2 text-muted">{formatWindow(mission.starts_at, mission.ends_at)}</p>
                    <div className="mt-4">
                      <Button onClick={() => router.push(`/organizer/missions/${mission.id}`)}>Open command map</Button>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
            <div className="mt-6">
              {organizerView ? (
                <Button onClick={() => router.push(`/organizer/groups/${group.id}/new`)}>New mission</Button>
              ) : (
                <p>Organizers create missions for this group.</p>
              )}
            </div>
          </section>
        </div>
      </div>
    </LightPage>
  );
}
