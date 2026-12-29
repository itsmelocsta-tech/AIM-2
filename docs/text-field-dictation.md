# Text field dictation

Objective: make Quick Capture and every editable text or numeric field speakable without submitting fragments or adding a separate voice page.

The shared VoiceInput and VoiceTextarea preserve each field's controlled value, validation, refs and existing save/search handlers. They show a 44px microphone beside the field. Tap to start; tap again to stop. The draft stays editable; saving and sending remain explicit. Interim speech replaces the current interim words. Final segments survive browser silence restarts. Existing text is preserved when a new dictation starts. Numeric fields accept recognized digits and leave the previous value unchanged when recognition is not numeric. Existing maximum lengths still apply.

Stop and release the microphone on typing, form submission, field unmount, read-only/disabled state, page hiding and field switching. Ignore late results after stopping. Denied permission and unsupported browsers show recovery text and preserve typing. Existing home, onboarding, coach, voice-modal and primary life-update composers retain their dedicated microphones. Passwords and non-text controls (checkboxes, ranges, dates, times and file pickers) keep their existing input methods.

Affected modules: authentication email, Quick Capture memory/task, reports, weather search, atmosphere description, advisor, Check-In, crystal numeric settings, daily planning, profile foundation, goals, life-update editors, memories, projects, opportunities, settings and wellness notes. Check-In no longer creates a single-phrase recognizer on each toggle.

Acceptance and regression checks:
- Source audit rejects editable fields missing shared dictation or an existing dedicated microphone.
- VoiceEngine tests check silence restarts, cumulative text, interim replacement, stale results, microphone ownership and permission errors.
- Playwright in the Natural Voice Browser QA workflow checks actual Quick Capture memory/task saving, stop/close cleanup, multiple fields, manual edits, max length, numeric validation, disabled controls, permissions/retry, unsupported typing fallback, touch targets and phone/desktop bounds with a simulated recognizer.
- Existing Quality Gate and other affected browser suites remain required. Local type checks, 171 unit tests and production build passed before the first push.

Design reference: https://www.figma.com/design/bkpDV0yonvzZeuaK4Q4v5G?node-id=12-2 . File structure was inspected. Detailed review and deployment comparison are BLOCKED by the connected Figma Starter MCP call limit; no upgrade was made. Commit-bound preview, CI results and screenshots belong in PR #37. Simulated recognition does not prove physical audio capture or Android device behavior. Preserve unrelated working features and the existing release gates.

If the browser's online recognizer fails, AIM checks for on-device US English recognition. If the browser already has the language pack, dictation continues on-device and keeps the visible draft. If setup is available, a separate microphone tap requests the browser's language pack; no pack downloads on an automatic retry. An explicit microphone denial never bypasses permission. This change adds no recording or transcription endpoint and leaves natural voice playback unchanged.

For embedded Chromium pages, AIM checks whether the parent page explicitly blocks the microphone. If it does, AIM explains that it needs to be opened directly in the browser; AIM does not request an audio stream or override the host page's policy.


## Silent microphone recovery (2026-12-29)

An active microphone is not proof that its speech service is returning transcripts. If recognition never starts or returns no words, AIM tries single-phrase recognition (Safari/iOS starts in single-phrase mode); after repeated empty ends or a bounded wait, it tries already-installed on-device recognition when the browser supports it. The same editable field receives the replacement recognizer’s words. If no option yields speech, AIM stops capture and explains how to retry or use keyboard dictation without deleting the typed draft. The browser’s existing permission decisions still apply, and an explicit denial never triggers another provider. Stopping, changing fields or signing out cancels pending recovery and rejects old callbacks. No audio recording, new permission, new paid provider or server transcription endpoint is added.

Regression coverage: simulated zero-result microphone, repeated empty sessions, recovery to single-phrase and on-device modes, preserved drafts, stale callback rejection and actual deployed Quick Capture save. Physical microphone and OS/browser speech provider availability still require a device test; a simulated passing test does not prove live audio recognition.
