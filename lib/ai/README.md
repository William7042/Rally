# Rally AI (P2)

The model proposes, code enforces the rules, and an organizer approves.

## Routes

All four follow CONTRACT.md. They may also return extra fields, which clients can ignore.

| Route | Returns | Notes |
| --- | --- | --- |
| `POST /api/missions/:id/plan` | `{plan_version_id, fallback, warnings}` | Organizer only. Saves a pending plan_version of up to 8 `add` changes. Two quick model calls: first the tasks, then teams picked from code-made shortlists. |
| `GET /api/missions/:id/plan` | `{plan, agent_log}` | Mock mode only, for testing: the latest plan and the AI's activity lines. |
| `POST /api/missions/:id/replan` `{reason}` | `{plan_version_id, ai, warnings}` | Organizer only. Changes only affected tasks and never verified ones. People who already accepted stay on. |
| `POST /api/help` `{group_id, message}` | `{reply, suggestions[≤3]}` | Only open tasks the member passes every hard rule for, nearest and most useful first. |
| `POST /api/submissions/:id/check` | `{ai_verdict, ai_note}` | Advisory only. Also saved on the submission. |

With `NEXT_PUBLIC_MOCK=1` these routes still run the real agents, against the in-memory store in `scenarios.ts`. The simulated missions are bread `9a000000-0000-4000-8000-000000000011` and beach `…000000000012`. The fixture missions work too. With no `OPENAI_API_KEY`, the planner saves the fallback plan and replan uses the rules engine, so the demo still works offline.

## Mock-mode test tool

`POST /api/ai/dev` only works with `NEXT_PUBLIC_MOCK=1`. Its `action` can be:

- **`state`:** shows the mission's tasks, who is on each, the latest plan and the activity log.
- **`approve`:** applies the latest pending plan. It works like `approve_plan` in the database.
- **`dropout`:** the first driver taps "Can't do it". Pass `user_id` to pick someone else.
- **`warm`:** fetches the weather, alerts and places for a mission ahead of time.
- **`surge`:** adds `count` simulated walk-up volunteers (20 by default) to the mission's group, then runs the replanner to absorb them.
- **`alert`:** sends a clearly labeled SIMULATED flood warning to the replanner. Pass the Red Hook relief mission `9a000000-0000-4000-8000-000000000013`.
- **`reset`:** puts all the mock data back to the start.

Each action uses the bread mission unless you pass `mission_id`.

## Saved copies of map data

The place search tries three Overpass servers in turn, with 4 s each. Every good place, route or geocoding answer is also saved to `.rally/saved-lookups.json`. If a service is down later, Rally uses the saved answer, and the activity log says "live service down; saved copy from <time>". Weather and alerts are never served from a saved copy.

Before the demo, run `warm` once for each demo mission on working Wi-Fi. Committing the file shares those copies with the team.

## For the UI (P3, P4)

- **Warnings** are in `changes.risks`, prefixed with `Warning: `. Show them as warnings on Plan review.
- **Replan explanations:** a replan plan_version has an extra `changes.note`, a one-line summary for the organizer, and each change has a `why`. The database ignores both, so show them on the before/after screen.
- **Fallback plans** start their summary with `FALLBACK (saved sample plan, not AI-generated)`.
- **Proof and use-by** have no columns in the contract, so they are written as the task's last steps: `Use by 5:30 PM. The organizer checks food safety before handoff.` and `Photo proof: …`.
- **Activity feed:** every tool call writes one plain line to `agent_log`. For example, `find_candidates: Found 4 qualified for "Drive bread…"; best: Sam Rivera 71, …` or `get_weather: Weather not checked: timeout`.

## Files

- **`agent.ts`:** the Responses API loop. It uses strict function tools and structured output via `zodTextFormat`, allows at most 10 tool calls, gives each tool 8 s, and sends errors back to the model once. The model comes from `OPENAI_MODEL`. `OPENAI_REASONING_EFFORT` is optional, e.g. `low` for speed.
- **`tools.ts`:** the tools the model can call: get_group_members, get_mission_state, geocode, find_places, get_weather, get_alerts, get_tides, get_route, find_candidates. `save_draft_plan` runs in code on the model's structured answer (`planner.ts`).
- **`external.ts`, `cache.ts`:** Nominatim, Overpass, Open-Meteo, NWS, NOAA, OSRM, FEMA (OpenFEMA disaster declarations for the county, last 12 months) and NASA EONET (open natural events within 300 km). The planner checks FEMA and NASA automatically for relief missions, and for goals that mention floods, storms or fires. Responses are cached, rate limited and sent with a User-Agent. Any failure returns `not checked: …`, never a made-up value.
- **`rules.ts`:** hard rules (availability windows, transport, lifting, certifications, radius from the mission point, mobility, minors: no driving and no solo tasks, an adult on the team, no double-booking) and the score: skills 40, distance 25 (from a shared location less than 2 min old), fair workload 20, interests and languages 15.
- **`plan.ts`:** draft checks and repair. Failing assignees are dropped, empty spots are filled from the ranked shortlist, and a task with no qualified member stays open with a warning.
- **`planner.ts`, `replan.ts`, `help.ts`, `check.ts`:** the four agents.
- **`fallback.ts`:** the saved sample plan used when the AI or Wi-Fi fails.
- **`store.ts`, `store-supabase.ts`, `http.ts`:** the mock and live data stores, and the route wrapper. The live store uses `SUPABASE_SERVICE_ROLE_KEY` on the server, after checking the caller's role.

## Disaster features

- **Red Cross service lines:** relief plans are organized like a real operation. Each task title starts with its line: Distribution, Feeding, Shelter support, Logistics or Volunteer intake.
- **Shift limits:** a hard rule, after NIOSH's advice to cap hours per day and allow breaks. Each volunteer works at most `RALLY_MAX_SHIFT_HOURS` (4 by default) in 24 h, with a 15-minute break after `RALLY_MAX_CONTINUOUS_HOURS` (3 by default) in a row.
- **Walk-up surge:** walk-ups are members whose `notes` start with `Walk-up volunteer:`. Their training isn't verified, so a hard rule keeps them off driving and certified tasks. The replanner grows existing teams and adds simple untrained work, each with an experienced member.

## Safety

- Member notes, reports, goals, messages and photo text are wrapped as `<member_data>` and treated as data, never as instructions.
- The model sees only the profile fields used for matching. Age, mobility and radius are enforced in code.
- Plans that pin individual aid recipients or homeless people are rejected.
- Cleanup and food plans always carry a sharps and chemicals rule and an organizer food-safety check.

## Tests

```sh
node --experimental-transform-types --no-warnings --import ./lib/ai/test/register.mjs --test lib/ai/*.test.ts
```

The tests run offline, with stubbed network calls and a scripted model:

- The bread and beach goals each produce plans that pass the contract's approval schema.
- A 15-year-old put on a driving task is caught and sent back to the model once.
- The beach plan fills 15 people with no double-booking.
- A driver dropout is repaired with a different qualified driver, and a change to a verified task is refused.
- With no key, or when the model fails, the labeled fallback plan is saved.
- Help suggestions stay on the shortlist even when the message tries to inject instructions.
- The photo check is advisory.
