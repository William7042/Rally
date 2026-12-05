"use client";
import { useEffect, useState } from "react";
import { MapViewer } from "./MapViewer";
import { RehearsalMap } from "./RehearsalMap";
import { LocationControl } from "./LocationControl";
import * as data from "@/lib/data";
import { RallyMap, type MapFocus } from "@/components/map/RallyMap";
import { Avatar, Button } from "@/components/ui";
import {
  decline,
  edit,
  enabled,
  listen,
  names,
  read,
  type Job,
  type Person,
} from "./rehearsal";
import { preparePhoto, TaskCard, type Action } from "./TaskCard";

type View = {
  name: string;
  group: string;
  mission: string;
  tasks: Job[];
  sharing: boolean;
  ping?: "waiting" | "received";
  missionId?: string;
  demo: boolean;
};
export default function MemberView({ actor }: { actor?: string }) {
  const person =
    enabled && (actor === "maya" || actor === "sam" || actor === "noor") ? actor : undefined;
  const [view, setView] = useState<View>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [question, ask] = useState("Who should I help?"),
    [reply, say] = useState("");
  const [tips, suggest] = useState<
    { id: string; title: string; why: string }[]
  >([]);
  const [panel, setPanel] = useState<"plan" | "map">("plan");
  const [mapFocus, setMapFocus] = useState<MapFocus>(null);
  const mapTasks = (view?.tasks ?? []).flatMap((job) =>
    typeof job.lat === "number" && typeof job.lng === "number"
      ? [{ ...job, lat: job.lat, lng: job.lng }]
      : [],
  );
  const [revision, reload] = useState(0);
  useEffect(() => {
    let active = true,
      unsubscribe = () => {},
      sequence = 0;
    async function refresh() {
      const version = ++sequence;
      if (person) {
        const s = read();
        if (s.stage !== "active") {
          suggest([]);
          say("");
        }
        setView({
          ping: s.ping?.[person],
          name: names[person],
          group: "Coast Crew",
          mission: s.stage === "active" ? s.goal : "",
          tasks:
            s.stage === "active"
              ? s.jobs.filter((j) => j.owner === person && j.status !== "cancelled")
              : [],
          sharing: s.sharing[person],
          demo: true,
        });
        return;
      }
      const session = await data.getSession();
      const groups = await data.getMyGroups();
      const base = {
        name: session.user.email,
        group: groups[0]?.name || "My group",
        mission: "",
        tasks: [],
        sharing: false,
        demo: false,
      };
      const preferred = new URLSearchParams(window.location.search).get(
        "group",
      );
      for (const g of groups
        .slice()
        .sort(
          (a, b) => Number(b.id === preferred) - Number(a.id === preferred),
        )) {
        const missions = await data.getMissions(g.id);
        for (const m of missions.filter((m) => m.status === "active")) {
          const [mine, details, members] = await Promise.all([
            data.getMyTasks(m.id),
            data.getMission(m.id),
            data.getMembers(g.id),
          ]);
          const name = (id: string) =>
            members.find((p) => p.user_id === id)?.name;
          const tasks = mine.map<Job>((t) => {
            const assignments = details.assignments.filter(
              (a) => a.task_id === t.id && a.status !== "declined",
            );
            const others = assignments
              .filter((a) => a.user_id !== session.user.id)
              .map((a) => name(a.user_id))
              .filter(Boolean);
            return {
              lat: t.lat,
              lng: t.lng,
              id: t.id,
              title: t.title,
              time:
                new Date(t.starts_at).toLocaleTimeString([], {
                  hour: "numeric",
                  minute: "2-digit",
                }) +
                " · " +
                t.minutes +
                " min",
              place: t.place,
              steps: t.steps,
              bring: m.supplies.join(", ") || "Nothing listed",
              team: others.join(", ") || "Individual task",
              reason:
                assignments.find((a) => a.user_id === session.user.id)
                  ?.reason || "Assigned by the organizer.",
              status: t.status,
              owner: session.user.id,
            };
          });
          if (!active || version !== sequence) return;
          setView({
            ...base,
            name: name(session.user.id) || base.name,
            group: g.name,
            missionId: m.id,
            mission: m.goal,
            tasks,
          });
          unsubscribe();
          unsubscribe = data.subscribeMission(
            m.id,
            () => void refresh().catch(fail),
          );
          return;
        }
      }
      if (active && version === sequence) setView(base);
    }
    function fail(e: unknown) {
      if (active)
        setError(e instanceof Error ? e.message : "Could not load your plan.");
    }
    if (person) unsubscribe = listen(() => void refresh().catch(fail));
    void refresh().catch(fail);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [person, revision]);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Try that action again.");
    } finally {
      setBusy(false);
    }
  }
  function act(id: string, action: Action, file?: File, note?: string) {
    void run(async () => {
      const photo = file ? await preparePhoto(file) : undefined;
      if (person) {
        const proof = photo
          ? await new Promise<string>((ok, fail) => {
              const r = new FileReader();
              r.onload = () => ok(String(r.result));
              r.onerror = () => fail(Error("Choose another photo."));
              r.readAsDataURL(photo);
            })
          : undefined;
        await edit((s) => {
          const j = s.jobs.find((j) => j.id === id);
          if (!j || s.stage !== "active") throw Error("This task has changed.");
          if (action === "join") {
            if (j.status !== "open" || j.declined?.includes(person)
              || (s.repair && j.id === (s.repairTaskId ?? "drive")))
              throw Error("This opening changed.");
            j.owner = person;
            j.status = "accepted";
            return;
          }
          if (j.owner !== person) throw Error("This assignment changed.");
          if (action === "accept" && j.status === "assigned")
            j.status = "accepted";
          else if (action === "start" && j.status === "accepted")
            j.status = "in_progress";
          else if (
            action === "decline" &&
            ["accepted", "assigned"].includes(j.status)
          )
            decline(s, j);
          else if (action === "submit" && j.status === "in_progress" && proof) {
            j.proof = proof;
            j.note = note;
            j.status = "submitted";
            s.log.unshift(names[person] + " submitted a photo.");
          } else throw Error("Refresh your plan and try again.");
        });
      } else if (action === "submit" && photo) {
        await data.submitTask(id, photo, note);
      } else if (action !== "submit") {
        await data.respondToTask(id, action);
      }
      if (action === "join") suggest((tips) => tips.filter((t) => t.id !== id));
      reload((v) => v + 1);
    });
  }
  function help() {
    void run(async () => {
      if (person) {
        const s = read();
        const matches =
          s.stage === "active"
            ? s.jobs.filter((j) => j.status === "open" && j.id === "count")
            : [];
        suggest(
          matches.map((j) => ({ id: j.id, title: j.title, why: j.reason })),
        );
        say(
          matches.length
            ? "The final count is open."
            : "No matching openings yet.",
        );
        return;
      }
      const groups = await data.getMyGroups();
      const group = groups.find((g) => g.name === view?.group);
      if (!group) throw Error("Join a group to find open tasks.");
      const result = await data.getHelp(group.id, question);
      const details = await Promise.all(
        (await data.getMissions(group.id)).map((m) => data.getMission(m.id)),
      );
      suggest(
        result.suggestions.slice(0, 3).map((t) => ({
          id: t.task_id,
          title:
            details.flatMap((d) => d.tasks).find((j) => j.id === t.task_id)
              ?.title || "Open task",
          why: t.why,
        })),
      );
      say(result.reply);
    });
  }
  return (
    <main className="phone" data-person={person}>
      <header>
        <div>
          <p className="kicker">
            {view?.demo ? "Simulated · " : ""}
            {view?.group || "Volunteer"}
          </p>
          <h1>{view?.name || "My plan"}</h1>
        </div>
        <Avatar name={view?.name || "Member"} />
      </header>
      {error && (
        <p role="alert">
          {error}{" "}
          <button
            className="quiet"
            onClick={() => {
              setError("");
              reload((v) => v + 1);
            }}
          >
            Retry
          </button>
        </p>
      )}
      {view && (
        <>
          <nav className="panelnav" aria-label="Member workspace">
            <button
              aria-pressed={panel === "plan"}
              onClick={() => setPanel("plan")}
            >
              My plan
            </button>
            <button
              aria-pressed={panel === "map"}
              onClick={() => setPanel("map")}
            >
              Mission map
            </button>
          </nav>
          {person && view.ping === "waiting" && (
            <section className="checkin">
              <p role="status">
                <strong>Organizer check-in</strong>
                <br />
                Are you available?
              </p>
              <button
                className="quiet"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    edit((s) => {
                      if (s.ping?.[person] === "waiting") {
                        s.ping[person] = "received";
                        s.log.unshift(
                          names[person] + " acknowledged the check-in.",
                        );
                      }
                    }),
                  )
                }
              >
                Acknowledge ping
              </button>
            </section>
          )}
          {panel === "map" && (
            <section className="fieldmap">
              <p className="kicker">
                {person ? "Simulated mission sites" : "Assigned mission sites"}
              </p>
              {person && (
                <MapViewer><RehearsalMap tasks={view.tasks} /></MapViewer>
              )}
              {!person && mapTasks.length > 0 && (
                <MapViewer>
                  <div style={{ height: 300, overflow: "hidden", borderRadius: 12 }}>
                    <RallyMap center={mapTasks[0]} tasks={mapTasks} people={[]} focus={mapFocus} />
                  </div>
                </MapViewer>
              )}
              {view.tasks.length === 0 ? (
                <p>Your assigned sites will appear here.</p>
              ) : (
                view.tasks.map((j) => (
                  <div className="siteitem" key={j.id}>
                    <b>{j.place}</b>
                    <p>
                      {j.title} · {j.time}
                    </p>
                    {!person && typeof j.lat === "number" && typeof j.lng === "number" && (
                      <Button type="button" onClick={() => {
                        const { lat, lng } = j;
                        if (typeof lat === "number" && typeof lng === "number") {
                          setMapFocus((previous) => ({ lat, lng, token: (previous?.token ?? 0) + 1 }));
                        }
                      }}>
                        Show on map
                      </Button>
                    )}
                  </div>
                ))
              )}
              {person && (
                <p className="hint">
                  Sharing lets the organizer see your simulated spot for this
                  mission.
                </p>
              )}
              {!person &&
                view.missionId &&
                process.env.NEXT_PUBLIC_MOCK !== "1" && (
                  <LocationControl
                    key={view.missionId}
                    mission={view.missionId}
                  />
                )}
            </section>
          )}
          {person && (panel === "map" || view.sharing) && (
            <button
              className="sharing"
              role="switch"
              aria-checked={view.sharing}
              disabled={busy || !view.mission}
              onClick={() =>
                void run(() =>
                  edit((s) => {
                    s.sharing[person] = !s.sharing[person];
                  }),
                )
              }
            >
              {view.sharing ? "● Sharing · Stop" : "○ Share simulated location"}
            </button>
          )}
          {panel === "plan" && (
            <>
              {view.tasks.length === 0 && (
                <section className="empty">
                  <strong>
                    {view.mission
                      ? "You’re free to help"
                      : "Waiting for a mission"}
                  </strong>
                  <p>
                    {view.mission
                      ? "Check for an open task below."
                      : "Your task appears here after approval."}
                  </p>
                </section>
              )}
              {view.tasks
                .slice()
                .sort(
                  (a, b) =>
                    Number(["verified", "submitted"].includes(a.status)) -
                    Number(["verified", "submitted"].includes(b.status)),
                )
                .map((j) => (
                  <TaskCard key={j.id} job={j} busy={busy} act={act} />
                ))}
              <details className="help">
                <summary>Who should I help?</summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    help();
                  }}
                >
                  <label>
                    Ask about open work
                    <input
                      value={question}
                      onChange={(e) => ask(e.target.value)}
                      required
                    />
                  </label>
                  <Button disabled={busy} type="submit">
                    Find tasks
                  </Button>
                </form>
                <p role="status">{reply}</p>
                {tips.map((t) => (
                  <div key={t.id}>
                    <strong>{t.title}</strong>
                    <p>{t.why}</p>
                    <button
                      className="quiet"
                      disabled={busy}
                      onClick={() => act(t.id, "join")}
                    >
                      Join task
                    </button>
                  </div>
                ))}
              </details>
            </>
          )}
        </>
      )}
    </main>
  );
}
