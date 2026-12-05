"use client";
import { useEffect, useState } from "react";
import { Button, StatusBadge } from "@/components/ui";
import {
  bread,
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
              fill="#253d39"
              stroke="#39514a"
            />
          </pattern>
        </defs>
        <rect width="600" height="300" fill="url(#blocks)" />
        <path
          d="M0 15 Q130 28 151 110 T273 300"
          fill="none"
          stroke="#163d4a"
          strokeWidth="42"
        />
        <path
          d="M0 230 L600 55 M50 0 L440 300"
          stroke="#647166"
          fill="none"
          strokeWidth="6"
        />
        {s.stage !== "ready" && (
          <path
            d="M162 192 L302 149 L345 177 L426 111"
            fill="none"
            stroke="#def486"
            strokeWidth="3"
            strokeDasharray="6 5"
          />
        )}
      </svg>
      <span className="maplegend">SCHEMATIC · MAPLE DISTRICT</span>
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
        .map((p, i) => (
          <span
            className="mover"
            key={p}
            style={{
              left: 32 + i * 13 + 14 * Math.sin(s.tick * 0.6 + i) + "%",
              top: 64 - i * 13 - 8 * Math.sin(s.tick * 0.6 + i) + "%",
            }}
          >
            {names[p].split(" ")[0]}
          </span>
        ))}
    </div>
  );
}
export default function DemoDesk() {
  const [s, set] = useState(initial),
    [goal, setGoal] = useState(bread),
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
    check(false);
    setGoal(bread);
    change((d) => Object.assign(d, initial()));
  }
  const driver = s.jobs.find((j) => j.id === "drive");
  return (
    <main className="desk">
      <header className="mast">
        <span className="brand">
          Rally<span>↗</span>
        </span>
        <span>Volunteer operations</span>
        <b>Demo studio</b>
      </header>
      <div className="deskhead">
        <div>
          <p className="kicker">Maple Food Share</p>
          <h1>Mission control</h1>
        </div>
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
          <button onClick={reset}>Reset demo</button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="stagegrid">
        <aside>
          <h2>Member · Maya</h2>
          <iframe title="Maya’s member view" src="/member?as=maya" />
        </aside>
        <section className="command">
          <div className="commandhead">
            <h2>Organizer</h2>
            <button className="quiet" onClick={() => setReal(!real)}>
              {real ? "Show rehearsal" : "Open team workspace"}
            </button>
          </div>
          {real ? (
            <iframe title="Team organizer workspace" src="/organizer" />
          ) : (
            <>
              <MapBoard s={s} />
              <div className="operations">
                <p className="kicker">Simulated locations · Saved scenario</p>
                {s.stage === "ready" ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      change((d) => {
                        if (d.stage !== "ready") return;
                        d.goal = goal.trim();
                        d.jobs = jobs();
                        d.stage = "draft";
                        d.log = ["Saved bread handoff plan loaded."];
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
                    <p className="hint">
                      Rehearse the bakery-to-pantry handoff with this saved
                      plan.
                    </p>
                    <Button type="submit" disabled={!goal.trim()}>
                      Preview saved plan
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
                          Confirm food-safety check · pickup 4:30 PM · use by 6
                          PM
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
                          available at 5 PM.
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
                                "Available driver for the 5 PM handoff.";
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
