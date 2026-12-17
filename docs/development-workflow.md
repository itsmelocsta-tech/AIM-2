# AIM design, build, deploy, and QA

## Orchestration
The development agent coordinates GitHub, Figma, Vercel, and Playwright during each AIM work session. AGENTS.md makes these steps persistent repository instructions. The Workflow Evidence check requires evidence fields on every change request and checks that QA refers to its current commit.

The AIM event-driven automation coordinates design review and inspects GitHub browser-test results. Repeating browser tests run with Playwright in GitHub Actions; ChatGPT plugin connections are not GitHub Actions credentials. The automation must never invoke TinyFish or another metered browser-testing service. Use the existing GitHub allocation and report exhausted limits as BLOCKED without buying capacity.

## Figma
For changes to screens, navigation, visual styling, onboarding, or user-facing interaction:
- Use Figma to inspect the existing AIM design or create a review file if no source exists.
- Preserve the calm mobile experience, progressive onboarding, clear next action, readable text, and accessible controls.
- Record file/node URL, inspected screens, review outcome, and unresolved defects.
- Compare the deployed mobile and desktop screenshots with the intended design.
- Populate Design evidence with the Figma URL and findings. Backend-only changes use "not-applicable:" followed by a concrete reason.

## Playwright QA
After Vercel reports READY, verify its commit matches the change request head.
Run the branch's Browser QA GitHub Actions workflow and inspect its Playwright steps, tests, and uploaded evidence. Record the exact tested head SHA, run URL, report/artifact links, preview URL when applicable, and individual outcomes. Configure checkout to use the change-request head SHA, not a synthetic merge SHA.

Playwright currently has an activity-alarm regression suite on the activity-alarms change request. It tests the browser-only harness at a phone-sized viewport. Its pass does not prove deployed onboarding, Firebase, Gemini, or Google sign-in. A branch without a Playwright runner or affected-path tests must add the applicable suite or report BLOCKED; never silently switch providers.

For deployed checks, point Playwright at the matching READY Vercel preview using only authorized preview access. Preserve deployment protection. If account selection, credentials, quota, or access prevents a path, report BLOCKED. An authorized interactive browser can supplement checks requiring user interaction. Do not publish authentication state or secret-bearing traces.

Use fictional test data and disposable accounts. Cover:
1. Fresh guest and email signup/login; Google login with an authorized test profile.
2. All three onboarding answers and back/forward navigation.
3. Real plan generation, visible recovery after errors, and bounded loading.
4. Reload and sign-out/sign-in retain the correct saved plan without restarting onboarding.
5. A life update reroutes the plan.
6. Opportunity focus accepts the user's own category/description/location without inheriting Cisco's DFW preferences.
7. Mobile and desktop layouts; failures in the browser/API/database chain.

A smoke test does not count as a full-path pass. List each PASS, FAIL, and BLOCKED separately. Never report Google login, Gemini generation, persistence, or billing as passed without direct evidence.

## Defect loop
Give the implementation agent the exact failed action, expected/actual behavior, preview commit, browser evidence, and relevant Vercel runtime error. Fix the first broken boundary; redeploy; rerun affected paths and relevant regression checks. Do not claim automatic repair outside an active agent session.

## Review evidence
Complete all template fields, including QA runner: Playwright. QA commit must equal the current head SHA; new code invalidates earlier QA. QA result must be PASS before Workflow Evidence can pass. Design evidence must link Figma or explain why design is inapplicable. QA evidence must link the current Playwright GitHub run/report/artifact or an authorized supplementary browser report. The check rejects another QA runner and TinyFish evidence. It validates the record, not the truth of screenshots or test claims; reviewers and agents inspect the supporting evidence.

Branch protection is not configured by this change. To enforce checks at merge time, Workflow Evidence and Quality Gate must be required in repository rules.

## Google AI Studio and live Gemini documentation

Use [AI Studio Build](https://aistudio.google.com/apps) for isolated prototypes and the existing GitHub repository as the source of truth for releases. Pull current changes before editing, review the AI Studio GitHub diff before pushing, and resolve conflicts file by file. Never overwrite a working project with a remix.

Trusted Codex checkouts have a project-scoped documentation-only Gemini MCP configuration in `.codex/config.toml`. Confirm `geminiDocs` is listed with `codex mcp list`, then test a documentation-only search and retrieval before relying on it. No Gemini generation entitlement is conferred. If unavailable, use the [documentation index](https://aistudio.google.com/llms.txt), [coding-agent guide](https://aistudio.google.com/docs/coding-agents.md) and [setup guide](https://aistudio.google.com/docs/agent-setup-prompt.md).

Before any new Gemini integration or model change, verify the current model ID, supported capabilities, request schema, retirement schedule, SDK compatibility and [pricing](https://aistudio.google.com/docs/pricing.md). Use the existing official `@google/genai` SDK in JavaScript/TypeScript rather than installing legacy SDKs. Do not switch API surfaces merely because a new one is advertised. Retain server-only secrets, established auth, access controls, rate limits and charge approvals. Test with fixtures first. Free AI Studio prototyping is not proof of free API usage, deployed hosting, or media generation. Do not enable billing, share private projects publicly, or call paid models without approval.

### AIM application

- Preserve the approved three-question onboarding, purpose-first plan, user-selected pace, voice behavior, fractal styling and existing Firebase/Vercel deployment. Existing package.json already uses @google/genai; metadata.json already declares microphone and geolocation. Do not add duplicate integrations or permissions.
- Use the Build preview to isolate and iterate voice, grounded Search/Maps, or document-reading experiments with synthetic data; use a feature branch for code changes. For uploads, use explicit user consent, file-size/type limits and minimal retention. Never send identifiable health or personal information to external model services without authorization.
- Test grounded results against their actual source links. For voice, check the current voice model lifecycle and microphone permission denial/recovery. For persistence, check per-user isolation and reload in the existing staging flow. Follow the existing Figma, Quality Gate, exact-head Playwright and Vercel evidence policy above.
- Free Starter Tier publishing is optional, not a replacement for the existing deployment. In particular, verify Firebase Admin/IAM compatibility before considering it. Keep billing disabled unless the owner approves.
