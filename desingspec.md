Rally: Design Specification
Dec 5, 2026 · @William
Overview
Rally turns one sentence into a volunteer operation: a plan on a live map, the right job for each person, and photo proof when it's done.
Problem (to confirm with one real organizer): volunteer groups coordinate through chats and spreadsheets. People don't know what to do, skills and cars go unused, and plans break when something changes.
Mission type
Example goal
SDGs
Food sharing
"Move today's surplus bread to the shelter by 6"
2, 12
Cleanup
"Clean the beach Saturday with 15 people"
11, 14
Disaster relief
"Check on supply requests after the flood"
11, 13
Custom
"Set up our community garden day"
11
What makes it stand out
1.  The AI builds the whole operation from one typed goal, using live weather, tide, place and route data.
2.  It matches jobs to each member's profile and explains every choice.
3.  It repairs the plan when someone drops out or conditions change.
4.  Anyone can ask "Who should I help?" and get a job that fits them.
Volunteer, mapping and AI task marketplace tools already exist. Pitch the self-building, self-repairing operation, and don't claim to be first.
Out of scope: speech input, payments, native apps, public group discovery, emergency dispatch.
Users, roles and profiles
One account can join many groups, with a different role in each.
Ability
Organizer
Team lead
Member
Create group and invite code
Yes
No
No
Create missions, approve AI plans
Yes
No
No
See all tasks and live progress
Yes
Own team
Own and open tasks
Confirm photo proof
Yes
Own team
No
Submit proof, report problems, ask AI
Yes
Yes
Yes
Member profile
Field
Example
Used for
Rule type
Skills
cooking, first aid, photography
Role matching
Preference
Certifications
food handler, CPR (self-reported)
Restricted tasks
Hard
Transport
none, bike, car, truck
Pickups and deliveries
Hard
Lifting limit
none, light, heavy
Hauling
Hard
Mobility needs
no stairs, seated tasks
Site fit
Hard
Availability
Sat 9–1
Scheduling
Hard
Travel radius
5 km
Distance
Hard
Languages
English, Spanish
Public-facing tasks
Preference
Interests
marine life, cooking
Motivation
Preference
Age band
under 18, adult
Safety limits
Hard
Notes
"Nervous around dogs"
AI context
Preference
Onboarding takes under 60 seconds: tap chips, then add one optional free-text line. Members choose what to share. Organizers see matching fields; other members see name and skills only.
Core flows and screens
Organizer flow
1.  Create a group and share its code or QR.
2.  Tap New mission, pick a type, type the goal, drop a pin and set a time.
3.  Watch the AI work: each data check appears as a line, then pins and tasks land on the map.
4.  Review the draft, edit or reassign, then Publish.
5.  Follow progress, approve proof and approve plan changes.
Member flow
1.  Join by code and fill in the profile.
2.  Open My plan and tap Accept or Can't do it.
3.  Follow the steps and tap Directions, then Start.
4.  Take a photo, add a note and tap Done.
5.  Free afterward? Tap Who should I help?
Task states
Open → Assigned → Accepted → In progress → Submitted → Verified. Needs help and Cancelled can happen along the way. Rejected proof returns the task to In progress with a reason.
Screens
Screen
Device
Contents
Sign in and join
Both
Email or demo login, group code
Profile setup
Phone
Chips, availability, notes
Group home
Both
Missions, members, invite QR
New mission
Laptop
Type, goal box, map pin, time window
Command map
Laptop
Pins, routes, team colors, task list, activity feed
Plan review
Laptop
Draft tasks, reasons, warnings, Publish
My plan
Phone
Next task on top, then the timeline
Task detail
Phone
Steps, place, teammates, supplies, safety, proof button
Help finder
Phone
Chat box and up to 3 suggested tasks with Join
Review queue
Both
Photos, AI note, Approve or Redo
Mission recap
Both
Verified tasks, volunteer hours, entered totals, photo wall
My plan card
Each task reads in this order: what, when, where, steps (5 at most), bring, with whom, why you. One large button shows the next action.
Live location
Members can share their position, Life360 style, for one mission at a time.
• The command map shows avatars, current task, accuracy and last-seen time.
• Organizers see everyone sharing. Members see teammates on their own tasks. Minors are visible to organizers only.
• Sharing is opt-in, shows a banner with a Stop button, and ends with the mission. No history is kept.
• Positions update about every 15 seconds and pause when the web page is closed or the phone is locked.
• Matching and Help finder use a fresh shared position to judge distance.
• Data: a locations table, plus POST and DELETE /api/location.
AI system
The model proposes; code enforces the rules; a person approves. Use the OpenAI API with tool calling and structured JSON output. Keep the model name in a setting.
Agent
Trigger
Output
Planner
New mission
Draft plan: tasks, pins, teams, schedule, supplies, risks
Replanner
Dropout, problem report, weather change
A list of changes to approve
Help finder
Member asks
Up to 3 open tasks, each with a reason
Proof checker
Photo submitted
Looks complete, unclear, or doesn't match
Tools
Tool
Returns
Source
get_group_members
Availability and matching fields
Database
get_mission_state
Tasks, statuses, reports
Database
geocode
Coordinates for a place
OpenStreetMap Nominatim
find_places
Nearby shelters, bins, parking, toilets
OpenStreetMap Overpass
get_weather
Hourly forecast
Open-Meteo
get_alerts
Active warnings (US)
National Weather Service
get_tides
Tide predictions (US)
NOAA CO-OPS
get_route
Distance, time, path
OSRM
find_candidates
Members who pass hard rules, ranked
Our code
save_draft_plan
Validation errors or draft ID
Our code
Cache every external response. Respect the public map services' usage limits. If a source fails, show "not checked" and never invent a value.
Assignment rules
1.  Code removes anyone who fails a hard rule: availability, transport, lifting, mobility, certification, age or radius.
2.  Code scores the rest: skill match 40%, distance 25%, fair workload 20%, interest and language 15%.
3.  The model picks teams from that shortlist and writes a one-line reason.
4.  Code rejects double-booking and unknown IDs, then sends errors back for one retry.
5.  If nobody qualifies, the task stays open with a warning.
Plan output
{"title":"","summary":"","start":"","end":"","why_this_time":"",
 "supplies":[],"risks":[],
 "tasks":[{"title":"","steps":[],"lat":0,"lng":0,"start":"","minutes":0,
   "people_needed":1,"requires":{"transport":"none","lifting":"light","certs":[]},
   "assignees":[{"user_id":"","reason":""}],"proof_needed":""}]}
Replanning and proof
• Replanning changes only affected tasks and never rewrites verified ones. The organizer sees before and after.
• The proof checker compares the photo with proof_needed. It advises; a person verifies. A photo alone can't prove who took it or when.
• Treat member notes and reports as data, so text inside them can't change the AI's rules.
Technical design
A mobile-friendly web app, so phones join by QR with nothing to install.
Layer
Choice
Frontend and server
Next.js with TypeScript, Tailwind
Accounts, database, photos, live updates
Supabase
Map
Leaflet with OpenStreetMap tiles
AI
OpenAI API, called only from the server
Hosting
Vercel
Data model
Table
Key fields
profiles
user_id, name, skills, certs, transport, lifting, mobility, languages, age_band, radius_km, notes
groups
id, name, type, join_code
memberships
group_id, user_id, role, availability
missions
id, group_id, type, goal, location, start, end, status
tasks
id, mission_id, title, steps, location, time, requirements, people_needed, status, proof_needed
assignments
task_id, user_id, status, reason
submissions
task_id, user_id, photo_path, note, ai_verdict, reviewer_decision
reports
mission_id, user_id, type, text, location
plan_versions
mission_id, changes, status, approved_by
agent_log
mission_id, tool, summary, time
API
Endpoint
Purpose
POST /api/groups and /api/groups/join
Create or join
PUT /api/profile
Save profile
POST /api/missions
Create a mission
POST /api/missions/:id/plan
Run Planner
POST /api/missions/:id/replan
Run Replanner
POST /api/plans/:id/approve
Publish changes
POST /api/tasks/:id/respond
Accept, decline, start
POST /api/tasks/:id/submit
Photo and note
POST /api/submissions/:id/review
Approve or redo
POST /api/help
Run Help finder
Reliability
• Turn on row-level security so people read only their own groups.
• Compress photos on the phone and strip location metadata.
• Time out each tool after 8 seconds and cap each agent run at 10 tool calls.
• Keep one saved plan as a clearly labeled fallback if the AI or Wi-Fi fails.
Design, safety and privacy
The map is the show on the laptop; the next action is the show on the phone.
• Look: dark command map, light phone cards, large type and buttons.
• Status: gray open, blue assigned, amber in progress, purple submitted, green verified, red needs help. Pair each color with an icon and label.
• Wow moments: pins drop one by one as the plan builds, routes draw themselves, and changed tasks pulse during a replan.
• Trust: every assignment shows "why you," and every data claim shows its source and time.
• Empty and error states: say what happened and give one next step.
Safety and privacy rules
• Never map or photograph homeless people or aid recipients individually. Use partner drop-off sites.
• Food tasks carry a pickup time, a use-by time and an organizer food-safety check.
• Disaster mode supports volunteers only. It shows emergency numbers and never sends people into hazard zones.
• Cleanup tasks never ask members to handle needles or unknown chemicals; they report them.
• Members under 18 need adult-led teams and get no solo or driving tasks.
• Home addresses stay private. Live location is off by default and follows the rules under Live location.
• Anyone can decline a task without giving a reason.
Build plan, demo and risks
The schedule assumes three people and a finish around 12:30 AM. Shift it to match the real deadline.
Time
Person A: data
Person B: AI
Person C: interface and pitch
Done when
1:30–3:30 PM
Accounts, groups, tables
Weather, places, route tools
Map and phone layout
A phone joins a group
3:30–6:00
Tasks and live updates
Planner and rule checks
My plan and plan review
One sentence makes a published plan
6:00–8:00
Photo upload, review
Replanner, Help finder
Task detail, review queue
A dropout gets repaired
8:00–9:30
Security rules
Proof checker
Animation, recap
Full run on 4 phones
9:30–11:00
Seed demo data
Fix bad outputs
Pitch and backup video
3 clean runs
11:00–12:30
Bugs only
Bugs only
Rehearse
No new features
Cut in this order: team lead role, recap, tides, proof checker, disaster mode. Never cut planning, My plan, photo submit or replanning.
Demo, 2 minutes
1.  "Volunteer groups run on messy chats. Watch this." Type the food mission.
2.  The map builds while the AI's data checks scroll.
3.  The judge joins by QR, picks "I have a car" and gets a fitting task after the organizer approves.
4.  A teammate taps Can't do it. The AI repairs the plan.
5.  The judge submits a photo, and the pin turns green after approval.
6.  Type a beach cleanup goal to show the same engine working.
Label seeded members, donors and events as simulated.
Likely judge questions
Question
Answer
Is this a wrapper?
The model plans. Our rules, live data, shared state and approval loop make the plan usable.
What if the AI is wrong?
Hard rules run in code, and a person approves changes.
Why not a group chat?
A chat doesn't match people to jobs or repair a schedule.
Risks and open questions
Risk
Response
Planning takes too long on stage
Stream each step; limit demo missions to 8 tasks
Too much scope
Follow the cut order
Venue Wi-Fi fails
Phone hotspot and backup video
Feels like existing volunteer software
Lead with building and repairing, not accounts
[ ] What is the real deadline and judging rubric?
[ ] Can one real organizer react to the flow today?
[ ] Do we have OpenAI API credits and a tested key?