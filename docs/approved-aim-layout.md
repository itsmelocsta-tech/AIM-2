# AIM — approved UX layout (2026-12-29)

Owner approved the UX Architect proposal: "Let's go with your proposed layout. Implement it. Lock it in."

## Locked layout
- Returning accounts open Today's Plan. Brand/logo returns to the plan. One header with combined time/weather and contextual Life Spaces; no second navigation row or “My day” button. Keep the approved moon-responsive fractal artwork and logo.
- Heading, date/current focus, secondary Regenerate daily plan (owner-requested replacement for Adjust today’s plan, with a keep/exclude list, current constraints, energy and remaining hours) and sync controls; timeline/horizon selector; **Here's what we're doing today** immediately below it.
- The first unfinished, persisted priority appears once as **Your next move**. Start task opens its actual action steps and focuses the detail heading. Reading/start does not mark it done; only the explicit completion control changes task status. Completed tasks remain accessible and after unfinished ones. No hardcoded personal tasks or promises.
- Immediately below the next action, a single Check-In shortcut opens the separate conversational Check-In page, not a duplicate form. It asks “So what's up? Anything interesting today?” Accept open text or voice; preview actual changes, correct/reanalyze if needed, then confirm and save. Do not add evening check-in or schedule cards to Today's Plan.
- Other priorities, add task, Reminder for today (Napoleon Hill, Neville Goddard, Alan Watts, Marcus Aurelius — sourced paraphrased teaching), then Notice, finish, make it easier at the bottom. Future horizons and timeline remain functional.
- Settings: user data and contextual appearance/sound controls, with a shortcut to Your Opportunities only when relevant. Search location, radius and vehicle access are editable only in the job opportunity context; retain the user's saved values, no second employer-vehicle checkbox or scheduled scan UI. No assumed city or license.
- Account: clear sign-in and guest actions, labeled fields, keyboard-safe modal, recovery via existing Firebase email/password auth; privacy-preserving generic reset result. Never record a password with a microphone.
- Preserve original three-question onboarding, coaches, voice/text, planning generation and persistence, contextual domain reveal, security, existing data and mobile/PWA behavior. No paid services.

## Release acceptance
Phone (320/375/390px), tablet and desktop reflow; primary action visible and readable, keyboard focus, explicit completion, Check-In separate, task and cloud data preserved. Run Quality Gate and exact-head Playwright Browser QA before promotion. Record preview and evidence. Do not rearrange or reintroduce retired controls unless the owner explicitly approves a revised layout.
