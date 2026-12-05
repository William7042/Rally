"use client";
import { useCallback, useEffect, useState, useRef } from "react";
import { MapViewer } from "./MapViewer";
import { RehearsalMap } from "./RehearsalMap";
import Image from "next/image";
import Link from "next/link";
import { RallyLogo } from "@/components/ui/SiteHeader";
import poster from "./beach-cleanup.webp";
import { Button, StatusBadge } from "@/components/ui";
import {
  cleanupGoal,
  decline,
  edit,
  initial,
  isDrivingJob,
  jobs,
  listen,
  names,
  read,
  type Person,
  type PlanActivity,
  type Proposal,
  type Show,
} from "./rehearsal";

const sourceLabels = { ai: "AI proposal", rules: "Rules-based proposal", saved: "Saved plan" };

function AgentActivity({ plan }: { plan: PlanActivity }) {
  return (
    <div className="approval">
      <strong>{sourceLabels[plan.source]}</strong>
      <p>{plan.summary}</p>
      {(plan.warnings.length > 0 || plan.activity.length > 0) && (
        <details>
          <summary>Data checks and activity</summary>
          <ul>
            {[...new Set([...plan.warnings, ...plan.activity])].map((line) => <li key={line}>{line}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function DemoDesk() {
  const [focus, setFocus] = useState<"organizer" | Person | "all">(
    "organizer",
  );
  const [s, set] = useState(initial),
    [goal, setGoal] = useState(cleanupGoal),
    [error, fail] = useState(""),
    [real, setReal] = useState(false),
    [safe, check] = useState(false);
  const [driverView, setDriverView] = useState<"sam" | "noor">("sam");
  const [busy, setBusy] = useState<"plan" | "replan">();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<{ proposal: Proposal; base: string; goal: string; dropout?: string }>();
  const request = useRef<AbortController | null>(null);
  const lastDropout = useRef("");
  useEffect(() => {
    const refresh = () => set(read());
    const off = listen(refresh);
    refresh();
    return off;
  }, []);
  useEffect(() => {
    if (!s.moving) return;
    const timer = setInterval(
      () =>
        void edit((d) => {
          if (d.moving) d.tick++;
        }).catch((e) => fail(e.message)),
      15000,
    );
    return () => clearInterval(timer);
  }, [s.moving]);
  function change(fn: (d: Show) => void) {
    fail("");
    void edit(fn).catch((e) => fail(e.message));
  }
  function reset() {
    request.current?.abort();
    request.current = null;
    lastDropout.current = "";
    setBusy(undefined);
    setPending(undefined);
    setReason("");
    setDriverView("sam");
    setFocus("organizer");
    check(false);
    setGoal(cleanupGoal);
    change((d) => Object.assign(d, initial()));
  }
  const askAgent = useCallback(async (action: "plan" | "replan", message: string, dropout?: string) => {
    if (request.current) return;
    const before = read();
    if (before.stage !== (action === "plan" ? "ready" : "active")) return;
    const base = JSON.stringify(before.jobs);
    const controller = new AbortController();
    request.current = controller;
    setBusy(action);
    setPending(undefined);
    fail("");
    try {
      const response = await fetch("/api/ai/rehearsal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify(action === "plan" ? { action, goal: message } : {
          action, goal: before.goal, reason: message, startsAt: before.startsAt, dropoutTaskId: dropout,
          jobs: before.jobs.map(({ proof: _proof, note: _note, ...job }) => job),
        }),
      });
      const result: Proposal & { error?: string } = await response.json();
      if (!response.ok) throw Error(result.error ?? "Rally could not prepare a proposal.");
      if (controller.signal.aborted) return;
      if (action === "plan") {
        await edit((draft) => {
          if (controller.signal.aborted || draft.stage !== "ready") return;
          Object.assign(draft, {
            goal: message, jobs: result.jobs, startsAt: result.startsAt, stage: "draft",
            plan: result, log: ["Beach cleanup plan ready."],
          });
        });
      } else {
        const current = read();
        if (current.stage !== "active" || current.goal !== before.goal || JSON.stringify(current.jobs) !== base) {
          throw Error("The mission changed while Rally was drafting. Request an updated proposal.");
        }
        setPending({ proposal: result, base, goal: before.goal, dropout });
      }
    } catch (error) {
      if (!controller.signal.aborted) fail(error instanceof Error ? error.message : "The request failed.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(undefined);
      }
    }
  }, []);

  const dropout = s.repair ? s.jobs.find((job) => job.id === (s.repairTaskId ?? "drive")) : undefined;
  const dropoutId = dropout?.id;
  const dropoutTitle = dropout?.title;
  const dropoutKey = dropout && JSON.stringify([dropout.id, dropout.declined]);
  useEffect(() => {
    if (!dropoutKey) {
      lastDropout.current = "";
    } else if (dropoutId && !busy && !request.current && lastDropout.current !== dropoutKey) {
      lastDropout.current = dropoutKey;
      void askAgent("replan", `Volunteer declined: ${dropoutTitle}`, dropoutId);
    }
  }, [askAgent, busy, dropoutId, dropoutKey, dropoutTitle]);

  function approveChanges() {
    const candidate = pending;
    if (!candidate) return;
    fail("");
    void edit((current) => {
      if (current.stage !== "active" || current.goal !== candidate.goal || JSON.stringify(current.jobs) !== candidate.base) {
        throw Error("The mission changed. Request a fresh proposal before approving.");
      }
      current.jobs = candidate.proposal.jobs.map((job) => {
        const previous = current.jobs.find(({ id }) => id === job.id);
        if (!previous) return job;
        if (!candidate.proposal.changedJobIds?.includes(job.id)) return previous;
        return { ...job, proof: previous.proof, note: previous.note };
      });
      current.startsAt = candidate.proposal.startsAt;
      current.plan = candidate.proposal;
      if (candidate.dropout) {
        const nextDropout = current.jobs.find((job) => job.id !== candidate.dropout
          && job.status === "open" && job.declined?.length && isDrivingJob(job));
        current.repair = Boolean(nextDropout);
        current.repairTaskId = nextDropout?.id;
      }
      current.log.unshift("Organizer approved the plan changes.");
    }).then(() => {
      const replacement = candidate.proposal.jobs.find(({ id }) => id === candidate.dropout);
      if (replacement?.owner === "noor") setDriverView("noor");
      setPending(undefined);
    }).catch((error) => {
      setPending(undefined);
      fail(error.message);
    });
  }

  const team=useRef<HTMLDialogElement>(null);
  const driver = s.jobs.find((job) => job.owner === "sam" && isDrivingJob(job)
    && (job.status === "assigned" || job.status === "accepted"));
  const proposedJobs = pending?.proposal.jobs.filter((job) => pending.proposal.changedJobIds?.includes(job.id));
  return (
    <main className="desk simpledesk" data-focus={focus === "noor" ? "sam" : focus} data-stage={s.stage}>
      <header className="mast">
        <div className="demoBrand"><RallyLogo />
          {focus !== "organizer" || real
            ? <button className="rallyBack" onClick={()=>{setReal(false);setFocus("organizer")}}>← Back to mission</button>
            : <Link className="rallyBack" href="/">← Back to home</Link>}
        </div>
        <nav aria-label="Demo view">
          <button aria-pressed={focus==="organizer"} onClick={()=>setFocus("organizer")}>Mission</button>
          <button aria-haspopup="dialog" aria-pressed={focus==="maya"||focus==="sam"||focus==="noor"} onClick={()=>team.current?.showModal()}>Crew</button>
          <button aria-pressed={focus==="all"} onClick={()=>setFocus("all")}>All views</button>
        </nav>
        <dialog ref={team} className="crewDialog" aria-label="Cleanup crew">
          <header><h2>Cleanup crew</h2><button onClick={()=>team.current?.close()} aria-label="Close crew">×</button></header>
          {(["maya","sam","noor"] as const).map(p=>{
            const task=s.stage==="active"?s.jobs.find(j=>j.owner===p):undefined;
            const label=<><span className="crewInitial" data-person={p}>{names[p][0]}</span><span><b>{names[p]}</b><small>{task?.title || (p==="noor"?"Backup driver":"Volunteer")}</small></span></>;
            return <button className="crewRow" key={p} onClick={()=>{
              if (p !== "maya") setDriverView(p);
              setFocus(p);
              team.current?.close();
            }}>{label}<span aria-hidden="true">→</span></button>
          })}
        </dialog>
        <details className="demomenu">
          <summary>Controls</summary>
          <div className="controls">
            <button
              disabled={s.stage !== "active"}
              onClick={() =>
                change((d) => {
                  d.moving = !d.moving;
                  if (d.moving) d.tick++;
                })
              }
            >
              {s.moving ? "Pause movement" : "Start simulated movement"}
            </button>
            <button
              disabled={
                s.stage !== "active" ||
                driver?.owner !== "sam" ||
                !["assigned", "accepted"].includes(driver.status)
              }
              onClick={() =>
                change((d) => {
                  const j = d.jobs.find((j) => j.id === driver?.id);
                  if (
                    j?.owner === "sam" &&
                    ["assigned", "accepted"].includes(j.status)
                  )
                    decline(d, j);
                })
              }
            >
              Driver cancels
            </button>
            <button
              onClick={() => {
                setFocus("organizer");
                setReal(!real);
              }}
            >
              {real ? "Show rehearsal" : "Open team workspace"}
            </button>
            <button onClick={reset}>Reset demo</button>
          </div>
        </details>
      </header>
      {error && <p role="alert">{error}</p>}
      <div className="stagegrid">
        <aside>
          <h2>Member · Maya</h2>
          <iframe title="Maya’s member view" src="/member?as=maya" />
        </aside>
        <section className="command">
          {real ? (
            <iframe title="Team organizer workspace" src="/organizer" />
          ) : (
            <>
              {s.stage === "ready" ? (
                <div className="missionposter">
                  <div className="posterTitle">
                    <span className="kicker">Simulated crew · Rockaway Beach</span>
                    <h1>
                      Beach
                      <br />
                      Cleanup<span aria-hidden="true">.</span>
                    </h1>
                    <p className="posterRoute">
                      <i aria-hidden="true" />
                      North Beach <span aria-hidden="true">→</span> Dune Lot
                    </p>
                  </div>
                  <Image
                    src={poster}
                    alt="Volunteers removing debris at Cape Hatteras National Seashore"
                    preload
                    sizes="(max-width: 600px) 100vw, 530px"
                  />
                </div>
              ) : null}
              <MapViewer>
                <RehearsalMap tasks={s.stage === "ready" ? undefined : s.jobs} sharing={s.sharing} tick={s.tick} />
              </MapViewer>
              {s.stage === "active" && (
                <details className="pingdrawer">
                  <summary>Check in with a volunteer</summary>
                  <div className="pingbar">
                    {(["maya", "sam"] as const).map((p) => (
                      <button
                        key={p}
                        disabled={s.ping?.[p] === "waiting"}
                        onClick={() =>
                          change((d) => {
                            d.ping = { ...d.ping, [p]: "waiting" };
                          })
                        }
                      >
                        {s.ping?.[p] === "waiting"
                          ? "Waiting · "
                          : s.ping?.[p] === "received"
                            ? "✓ Ping again · "
                            : "Ping "}
                        {names[p].split(" ")[0]}
                      </button>
                    ))}
                  </div>
                </details>
              )}
              <div className="operations">
                {s.stage === "ready" ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void askAgent("plan", goal.trim());
                    }}
                  >
                    <label>
                      Mission goal
                      <input
                        required
                        maxLength={1000}
                        value={goal}
                        onChange={(e) => setGoal(e.target.value)}
                      />
                    </label>
                    <Button type="submit" disabled={!goal.trim() || Boolean(busy)}>
                      {busy ? "Building plan…" : "Build plan with AI"} <span aria-hidden="true">↗</span>
                    </Button>
                    <button className="quiet justify-self-start" type="button" disabled={Boolean(busy)} onClick={() => change((d) => {
                      if (d.stage !== "ready") return;
                      d.goal = cleanupGoal;
                      d.jobs = jobs();
                      d.stage = "draft";
                      d.plan = { source: "saved", summary: "Saved beach cleanup plan", activity: [], warnings: [] };
                      d.log = ["Beach cleanup plan ready."];
                    })}>Use saved plan</button>
                    {busy === "plan" && <p className="col-span-full" role="status">Rally is checking mission data and matching volunteers.</p>}
                  </form>
                ) : (
                  <>
                    <h3>{s.goal}</h3>
                    {s.plan && <AgentActivity plan={s.plan} />}
                    {s.stage === "draft" && (
                      <div className="approval">
                        <label>
                          <input
                            type="checkbox"
                            checked={safe}
                            onChange={(e) => check(e.target.checked)}
                          />{" "}
                          Crew briefed to report sharps and unknown items.
                        </label>
                        <Button
                          disabled={!safe}
                          onClick={() =>
                            change((d) => {
                              d.stage = "active";
                              d.log.unshift("Organizer published the plan.");
                            })
                          }
                        >
                          Approve plan
                        </Button>
                      </div>
                    )}
                    {dropout && (
                      <div className="approval">
                        <strong>Driver replacement</strong>
                        <p>{dropout.title} · {dropout.time}</p>
                        {!busy && !pending && <Button onClick={() =>
                          void askAgent("replan", `Volunteer declined: ${dropout.title}`, dropout.id)
                        }>Find a replacement</Button>}
                      </div>
                    )}
                    {busy === "replan" && <p role="status">Rally is checking the mission and drafting changes…</p>}
                    {pending && (
                      <div className="approval">
                        <AgentActivity plan={pending.proposal} />
                        {!!proposedJobs?.length && (
                          <ul>
                            {proposedJobs.map((job) => (
                              <li key={job.id}>
                                <strong>{job.title}</strong> · {job.status === "cancelled" ? "Cancel task" : `${job.time} · ${names[job.owner as Person] ?? "Unassigned"}`}
                                {job.status !== "cancelled" && <small> · {job.place}{job.reason && ` · ${job.reason}`}</small>}
                                {job.status !== "cancelled" && job.steps.length > 0 && (
                                  <details>
                                    <summary>Proposed task details</summary>
                                    <ol>{job.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
                                  </details>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                        {!!proposedJobs?.length && <Button onClick={approveChanges}>Approve changes</Button>}
                        <button className="quiet" onClick={() => setPending(undefined)}>Dismiss proposal</button>
                      </div>
                    )}
                    {s.stage === "active" && !dropout && !pending && (
                      <details>
                        <summary>Request a plan change</summary>
                        <form onSubmit={(event) => {
                          event.preventDefault();
                          void askAgent("replan", reason.trim());
                        }}>
                          <label>What changed?
                            <input value={reason} maxLength={1000} required onChange={(event) => setReason(event.target.value)} />
                          </label>
                          <Button type="submit" disabled={!reason.trim() || Boolean(busy)}>Draft changes</Button>
                        </form>
                      </details>
                    )}
                    <ul className="roster">
                      {s.jobs.map((j, i) => (
                        <li key={j.id}>
                          <span>{i + 1}</span>
                          <div>
                            <strong>{j.title}</strong>
                            <small>
                              {names[j.owner as Person] || "Unassigned"}
                            </small>
                          </div>
                          <StatusBadge
                            status={s.stage === "draft" ? "draft" : j.status}
                          />
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {s.jobs
                  .filter((j) => j.status === "submitted")
                  .map((j) => (
                    <article key={j.id} className="proof">
                      <img
                        src={j.proof}
                        alt={"Submitted proof for " + j.title}
                      />
                      <div>
                        <strong>Review proof</strong>
                        <p>{j.note || j.title}</p>
                        <Button
                          onClick={() =>
                            change((d) => {
                              const task = d.jobs.find((t) => t.id === j.id);
                              if (task?.status === "submitted") {
                                task.status = "verified";
                                d.log.unshift(
                                  "Organizer verified " + task.title + ".",
                                );
                              }
                            })
                          }
                        >
                          Approve photo
                        </Button>{" "}
                        <button
                          className="quiet"
                          onClick={() =>
                            change((d) => {
                              const task = d.jobs.find((t) => t.id === j.id);
                              if (task?.status === "submitted")
                                task.status = "in_progress";
                            })
                          }
                        >
                          Request redo
                        </button>
                      </div>
                    </article>
                  ))}
                {s.log.length > 0 && (
                  <p className="feed" role="status">
                    {s.log[0]}
                  </p>
                )}
              </div>
            </>
          )}
        </section>
        <aside>
          <h2>Member · {names[driverView].split(" ")[0]}</h2>
          <iframe title={`${names[driverView]}’s member view`} src={`/member?as=${driverView}`} />
        </aside>
      </div>
    </main>
  );
}
