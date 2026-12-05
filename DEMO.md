# Rally · laptop demo

## Run it

Use Node.js 22 or newer, a current Edge or Chrome browser, and a 1440 × 900 window at 100% zoom. From the Rally checkout, double-click `Start Rally Demo.cmd` or run the following in PowerShell.

```powershell
npm.cmd ci
$env:NEXT_PUBLIC_MOCK="1"
$env:NEXT_PUBLIC_DEMO="1"
npm.cmd run dev -- --hostname 127.0.0.1
```

Open the local address printed by Next.js and append `/demo`. Wait for both member panels before presenting. The first install needs internet. Rehearse once before disconnecting. Use Reset demo before each run. Keep the packaged Bread-crates.jpg handy for the file picker and Rally-backup.webm open in another tab. The recording is silent so you can narrate it.

## Two-minute stage script

| Time | Say | Do |
| --- | --- | --- |
| 0:00–0:20 | “A bakery has surplus bread. Our organizer needs it packed and delivered by six. Here’s our saved demo scenario.” | Show the goal. Click Preview saved plan, confirm the food-safety check, then Approve plan. |
| 0:20–0:40 | “Maya knows packing. Sam has a car. Each person gets a different next step and a reason.” | Point to the two assignments. Click each member’s sharing switch, then Start simulated movement. Positions advance every 15 seconds. |
| 0:40–1:00 | “Maya accepts and starts packing. Now our driver drops out.” | On Maya’s card click Accept task, then Start task. Click Driver cancels at the top. |
| 1:00–1:20 | “Sam’s delivery opens up. Noor can drive at five. The organizer decides whether to make that change.” | Click Approve repair. Point to Noor in the organizer list and Maya’s still-active packing job. |
| 1:20–1:50 | “Maya uploads what she packed. The organizer checks it before the job counts as complete.” | In Maya’s panel choose Bread-crates.jpg, enter “Six wrapped loaves packed for pickup,” and click Submit proof. Scroll the center panel to Review proof. Click Approve photo. |
| 1:50–2:00 | “That green pin is a verified handoff. The team saw the change, found a replacement, and kept the other work moving.” | Point to pin 1 and Maya’s Verified badge. |

If asked about extra help, expand Who should I help? in Sam’s frame, click Find tasks and Join task. If Wi-Fi, installation or projection interrupts the live run, play the packaged backup recording.

## Team integration

The normal member route at `/member` reads and mutates through P1’s `lib/data`, subscribes to mission updates and uses the signed-in identity. The demo route needs both public flags set to 1. Its two frames render the same member component with isolated fictional identities. The saved bread scenario uses browser storage with a write lock and BroadcastChannel for updates. Reset clears only the rehearsal state. Use localhost or HTTPS for browser locks. Uploaded rehearsal proofs stay in the local rehearsal state until reset. Use a sample photo.

The organizer route on main at commit 1011d15 is a placeholder. “Open team workspace” embeds the team’s real `/organizer` route. The rehearsal map is an offline schematic. The rehearsal uses a fixed plan and fixed replacement; editing the goal changes its title. It does not invoke Grace’s planner. It never reads device GPS.

P1 integration request: provide distinct Supabase auth storage keys for organizer, Maya and Sam, seeded identities gated on NEXT_PUBLIC_DEMO, and mission synchronization across frames. Once P1, P2 and P3 are integrated, rehearse the same story against the real organizer, AI endpoints and signed-in member sessions. P3 can use the existing Button, StatusBadge, Avatar, Chip and Card exports in components/ui.

The packaged proof photo is AI-generated using the built-in image tool. Prompt: “Generate a single realistic volunteer proof photograph, horizontal. A tidy shallow cardboard crate of six individually bagged loaves of bread on a wooden bakery counter. No people, logos, text or addresses. Soft afternoon window light. Ordinary documentary phone photo.”


## UI review

Open / for the volunteer entry screen. A QR invite from the organizer should encode the hosted site origin followed by /join?code=GROUPCODE. For the local mock demo, use MAPLE1. A phone needs a reachable HTTPS deployment to use a real invite. The join screen uses existing accounts.

In /demo, approve the plan, then select Mission map in either member frame. Turn on simulated sharing to show that volunteer in the center map. Click Ping Maya in the rehearsal controls and Acknowledge ping in Maya’s frame. This scripted check-in works independently of location sharing. Live push notifications require a team messaging backend.

Outside mock mode, a signed-in volunteer with an active mission can explicitly enable browser location in Mission map. The client uses P1’s mission location API at most every 15 seconds and offers Stop sharing. Verify this with the team’s configured Supabase project on HTTPS before presenting it as live. The laptop rehearsal uses only simulated positions.

## Focused demo layout

Open /demo. Mission shows the organizer and its next action. Select Maya or Sam in the top navigation for a single volunteer, or All views for the three-panel rehearsal. Controls contains movement, cancellation, reset and the team workspace. Open Mission map inside a member view to enable sharing. Check in with a volunteer on the organizer map contains the two pings. Task details contains steps, supplies, teammates and the assignment reason.
