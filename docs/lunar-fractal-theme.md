# App-wide lunar fractal theme

The original Today fractal photo now sits behind a shared wrapper outside authentication and route selection. Welcome, onboarding, Today, planner, coaches, settings, public previews, legal routes and dialogs inherit one palette. Dark translucent surfaces protect readability. The public preview no longer creates a second competing shell.

The tropical geocentric Moon sign selects one of twelve palettes. Eight lunar phase categories select distinct static branching fractal compositions, with phase-based illumination and photo crop. This preserves the approved original photograph while changing its tint, composition and overlaid fractal image; it does not generate new photographic scenes. There are 96 sign/phase artwork combinations. No location, API, subscription, new dependency or paid generation is needed. The current phase/sign appears at the bottom of the app. Refresh occurs every five minutes and on focus, page restore and visibility return; listeners and timers are cleaned up. Reduced motion disables the transition. Existing manually calibrated Adaptive Atmosphere scenes retain their settings.

## Calculation

UTC orbital calculations use the Sun and Moon's orbital elements, a bounded Kepler solver and lunar longitude perturbations described by [Paul Schlyter](https://stjarnhimlen.se/comp/ppcomp.html), sections 3-9. This is a low-precision decorative ephemeris; ingress times are approximate. Zodiac means twelve tropical 30-degree sectors, not the astronomical constellations or the user's birth sign. Palette assignments are design choices.

## Evidence and remaining verification

- Figma pre-implementation review: https://www.figma.com/design/bkpDV0yonvzZeuaK4Q4v5G/AIM?node-id=170-2. Scope and readability intent recorded; deployed screenshot comparison is pending.
- PASS: TypeScript check; production build and release-output check.
- PASS: four lunar tests, covering the April 2024 new Moon in Aries, March 2024 full Moon in Libra, timezone invariance, invalid dates, every sign/phase and 96 unique artwork combinations.
- Full local suite: 183 passed, 26 failed. Failing backend suites report blocked loopback requests (`connect EACCES 127.0.0.1`); no backend code was changed by this task.
- Local Playwright attempt: BLOCKED; the runner could not reach its local Vite web server in this restricted session. No browser pass or screenshot comparison claimed.
- Existing Browser QA GitHub Actions automatically includes the new phone/desktop lunar fixture tests. Deployed public tests now verify the shared lunar wrapper, sign-in, public routes, timezone-independent phase changes and screenshots. These are prepared tests, not claimed passes.
- Required next verification: exact-head Quality Gate and Playwright Actions results, matching READY Vercel preview, screenshot comparison against Figma. Signed-in and live AI paths remain separate from theme verification.

No production merge, credential change or paid service was performed.
