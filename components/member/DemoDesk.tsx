"use client";
import { useEffect, useState, useRef } from "react";
import { MapViewer } from "./MapViewer";
import Image from "next/image";
import poster from "./beach-cleanup.webp";
import { Button, StatusBadge } from "@/components/ui";
import {
  cleanupGoal,
  decline,
  edit,
  initial,
  jobs,
  listen,
  names,
  read,
  type Person,
  type Show,
} from "./rehearsal";

function MapBoard({ s }: { s: Show }) {
  const coords = [
    [27, 64],
    [71, 37],
    [76, 54],
  ];
  return (
    <div className="mapboard" aria-label="Simulated neighborhood map">
      <svg
        className="streets"
        viewBox="0 0 600 300"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <pattern
            id="blocks"
            width="66"
            height="41"
            patternTransform="rotate(-17)"
            patternUnits="userSpaceOnUse"
          >
            <rect
              x="3"
              y="3"
              width="59"
              height="34"
              rx="4"
              fill="#323853"
              stroke="#515775"
            />
          </pattern>
        </defs>
        <rect width="600" height="300" fill="url(#blocks)" />
        <path
          d="M0 15 Q130 28 151 110 T273 300"
          fill="none"
          stroke="#5275ad"
          strokeWidth="42"
        />
        <path
          d="M0 230 L600 55 M50 0 L440 300"
          stroke="#7c7793"
          fill="none"
          strokeWidth="6"
        />
        {s.stage !== "ready" && (
          <path
            d="M162 192 L302 149 L345 177 L426 111"
            fill="none"
            stroke="#ffd16a"
            strokeWidth="3"
            className="routeTrace"
            pathLength="1"
            strokeDasharray="1"
          />
        )}
      </svg>
      <span className="mapplace bakery">North Beach</span>
      <span className="mapplace pantry">Dune Lot</span>
      <span className="maplegend">SIMULATED LOCATIONS</span>
      {s.jobs.map((j, i) => (
        <span
          key={j.id}
          className={"pin pin-" + j.status}
          style={{ left: coords[i][0] + "%", top: coords[i][1] + "%" }}
          title={j.title + " · " + j.status}
        >
          {i + 1}
        </span>
      ))}
      {(["maya", "sam"] as Person[])
        .filter((p) => s.sharing[p])
        .map((p) => (
          <span
            className="mover"
            data-person={p}
            key={p}
            style={{
              left:
                32 +
                (p === "maya" ? 0 : 13) +
                14 * Math.sin(s.tick * 0.6 + (p === "maya" ? 0 : 1)) +
                "%",
              top:
                64 -
                (p === "maya" ? 0 : 13) -
                8 * Math.sin(s.tick * 0.6 + (p === "maya" ? 0 : 1)) +
                "%",
            }}
          >
            {names[p].split(" ")[0]}
          </span>
        ))}
    </div>
  );
}
export default function DemoDesk() {
  const [focus, setFocus] = useState<"organizer" | "maya" | "sam" | "all">(
    "organizer",
  );
  const [s, set] = useState(initial),
    [goal, setGoal] = useState(cleanupGoal),
    [error, fail] = useState(""),
    [real, setReal] = useState(false),
    [safe, check] = useState(false);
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
    setFocus("organizer");
    check(false);
    setGoal(cleanupGoal);
    change((d) => Object.assign(d, initial()));
  }
  const team=useRef<HTMLDialogElement>(null);
  const driver = s.jobs.find((j) => j.id === "drive");
  return (
    <main className="desk simpledesk" data-focus={focus} data-stage={s.stage}>
      <header className="mast">
        <span className="brand">
          Rally<span>↗</span>
        </span>
        <nav aria-label="Demo view">
          <button aria-pressed={focus==="organizer"} onClick={()=>setFocus("organizer")}>Mission</button>
          <button aria-haspopup="dialog" aria-pressed={focus==="maya"||focus==="sam"} onClick={()=>team.current?.showModal()}>Crew</button>
          <button aria-pressed={focus==="all"} onClick={()=>setFocus("all")}>All views</button>
        </nav>
        <dialog ref={team} className="crewDialog" aria-label="Cleanup crew">
          <header><h2>Cleanup crew</h2><button onClick={()=>team.current?.close()} aria-label="Close crew">×</button></header>
          {(["maya","sam","noor"] as const).map(p=>{
            const task=s.stage==="active"?s.jobs.find(j=>j.owner===p):undefined;
            const label=<><span className="crewInitial" data-person={p}>{names[p][0]}</span><span><b>{names[p]}</b><small>{task?.title || (p==="noor"?"Backup driver":"Volunteer")}</small></span></>;
            return p==="noor"?<div className="crewRow" key={p}>{label}</div>:<button className="crewRow" key={p} onClick={()=>{setFocus(p);team.current?.close()}}>{label}<span aria-hidden="true">→</span></button>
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
                  const j = d.jobs.find((j) => j.id === "drive");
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
                    <span className="kicker">Saved mission demo</span>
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
              ) : (
                <MapViewer><MapBoard s={s}/></MapViewer>
              )}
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
                      change((d) => {
                        if (d.stage !== "ready") return;
                        d.goal = goal.trim();
                        d.jobs = jobs();
                        d.stage = "draft";
                        d.log = ["Beach cleanup plan ready."];
                      });
                    }}
                  >
                    <label>
                      Mission goal
                      <input
                        required
                        value={goal}
                        onChange={(e) => setGoal(e.target.value)}
                      />
                    </label>
                    <Button type="submit" disabled={!goal.trim()}>
                      Preview saved plan <span aria-hidden="true">↗</span>
                    </Button>
                  </form>
                ) : (
                  <>
                    <h3>{s.goal}</h3>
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
                    {s.repair && (
                      <div className="approval">
                        <strong>Driver replacement</strong>
                        <p>
                          Sam Rivera → Noor Ali · Noor has a car and is
                          available at 10 AM.
                        </p>
                        <Button
                          onClick={() =>
                            change((d) => {
                              const j = d.jobs.find((j) => j.id === "drive");
                              if (!d.repair || !j || j.status !== "open")
                                return;
                              j.owner = "noor";
                              j.status = "assigned";
                              j.reason =
                                "Available driver for the 10 AM handoff.";
                              d.repair = false;
                              d.log.unshift(
                                "Organizer approved Noor for delivery.",
                              );
                            })
                          }
                        >
                          Approve repair
                        </Button>
                      </div>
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
          <h2>Member · Sam</h2>
          <iframe title="Sam’s member view" src="/member?as=sam" />
        </aside>
      </div>
    </main>
  );
}
