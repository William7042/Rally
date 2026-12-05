# Beach Cleanup demo

Use Node.js 22 or newer. Launch Start Rally Demo.cmd and open the printed local address with /demo appended. On macOS or Linux, run `NEXT_PUBLIC_MOCK=1 NEXT_PUBLIC_DEMO=1 npm run dev` and open `/demo`. Add `OPENAI_API_KEY` to `.env.local` on the presentation laptop to enable the live model. The crew and volunteer locations are simulated.

1. In Mission, choose **Build plan with AI** to generate a new plan from the goal, then confirm the safety briefing and approve. **Data checks and activity** shows what Rally checked, including unavailable services or saved lookups. If AI is unavailable, this button shows an error and leaves the mission in place. Choose **Use saved plan** separately for the fixed Maya and Sam rehearsal below.
2. Open Crew and choose Maya. Accept and start clearing the north shore. Task details contains the steps and supplies. Mission map contains her sharing switch.
3. Return to Mission and choose Expand map. Close map or press Escape to return. Controls provides simulated movement, driver cancellation, and reset.
4. Have Sam choose **Can’t do it**, or use **Driver cancels** under Controls. Rally checks the roster and proposes a replacement. Approve the change and open Noor in Crew to see the updated assignment. With no available model, Rally labels the rules-based suggestion. To change a task or report a new condition, use **Request a plan change** from Mission.
5. In Maya’s task, choose Add proof photo and use Beach-cleanup.jpg from the package. Add a note if desired, then submit. On Mission approve the photo.
6. Use All views for the side-by-side presentation. Use the packaged recording for a backup.

Member check-ins are available from the active mission. The real member page uses P1’s lib/data. Real GPS and live authentication require the configured team backend. The volunteer invite landing page accepts /join?code=GROUPCODE.

## Photo credit

“Volunteers clean up beach debris,” Cape Hatteras National Seashore, National Park Service, March 16, 2023. Public domain in the United States. The archival photograph illustrates the simulated mission and serves as sample proof during rehearsal.

[Original photograph](https://www.flickr.com/photos/106602675@N05/52752158883/) · [License and provenance](https://commons.wikimedia.org/wiki/File:Volunteers_clean_up_beach_debris.jpg)
