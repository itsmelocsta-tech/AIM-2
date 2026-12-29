# AIM Firebase readiness

The current checked-in web configuration points to `gen-lang-client-0573723214` and a named Firestore database. Confirm that this is the project serving production before tagging it. A separate Firebase project for staging protects production accounts, documents, billing, and telemetry. [Firebase environments](https://firebase.google.com/docs/projects/dev-workflows/overview-environments)

| Environment | Firebase target | Verification |
| --- | --- | --- |
| Local | Firestore emulator for rules and fictional fixtures for component browser tests | `npm ci --prefix qa/rules`, then `npm test --prefix qa/rules` and `npm run check` |
| Staging | A distinct project and Firebase web app, with its own Auth, Firestore, App Check settings, and disposable users | Protected preview, apply rules to the staging database, then run Playwright with the matching settings and verify Android on a device |
| Production | The verified live AIM project and database | Keep write access restricted and apply registry, enforcement, and infrastructure changes only after staging verification |

## Select the same project throughout a deployment

Set `VITE_AIM_FIREBASE_ENVIRONMENT=staging` and `VITE_AIM_FIREBASE_CONFIG` to the staging app's **public Firebase web SDK configuration JSON** for the staging preview branch's builds and API runtime. Include `firestoreDatabaseId` for a named database. Set `FIREBASE_PROJECT_ID`, if used, to the same project. Once that Vercel preview is configured for staging, set `AIM_QA_FIREBASE_BRANCH` to its Git branch and set the matching GitHub Actions repository variables `AIM_QA_FIREBASE_ENVIRONMENT` and `AIM_QA_FIREBASE_CONFIG` for Playwright. Apply and test rules against this exact database. Use deployment-specific Firebase Authentication authorized domains and scoped API keys. The staging resolver rejects missing configuration, the checked-in production project/app/key, and mismatched explicit server projects. An unconfigured deployment uses the checked-in project. Keep service-account keys, Gemini keys, user data, and App Check debug tokens out of `VITE_` and GitHub Actions repository variables. [Firebase Admin setup](https://firebase.google.com/docs/admin/setup) · [Firebase security checklist](https://firebase.google.com/support/guides/security-checklist)

For keyless Vercel staging access, configure `FIREBASE_VERCEL_WIF_AUDIENCE` as the full Google workload identity provider audience beginning with `//iam.googleapis.com/projects/` and `FIREBASE_VERCEL_WIF_SERVICE_ACCOUNT` as the staging service account email. Restrict the Google provider to the expected Vercel team ID, project ID, and preview environment. Scope the Vercel settings to the staging Git branch and override any inherited `FIREBASE_SERVICE_ACCOUNT_JSON` with an inert value on that branch. The staging service account needs only Firestore access plus Firebase Auth account lookup and deletion. [Vercel Google Cloud federation](https://vercel.com/docs/oidc/gcp)

Playwright checks the protected preview's Firebase project before creating accounts. When repository variables are unset and the preview reports `aim-2-staging`, Playwright uses the checked-in public staging web configuration in `qa/firebase-staging-web-config.json`. An explicitly configured mismatch stops the run before any writes.

## App Check

1. In the verified staging project, register the Firebase web app under **Security → App Check** with a score-based reCAPTCHA Enterprise web key for the reviewed preview domains. Put only the public site key in `VITE_FIREBASE_APP_CHECK_SITE_KEY` at build time. The app initializes App Check before Auth and Firestore when this key is set. Repeat registration separately for production. [Web App Check setup](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)
2. Review verified and unverified requests before enforcing anything. Exercise email, Google, and guest sign-in, Firestore writes and reload, the protected preview, and the Android WebView that loads AIM's web app. Any test debug token must be private and scoped to staging. Android's native SDK attestation does not automatically cover Firebase requests made by JavaScript inside its WebView. [App Check metrics](https://firebase.google.com/docs/app-check/monitor-metrics) · [Enforcement](https://firebase.google.com/docs/app-check/enable-enforcement)
3. Enable enforcement one Firebase product at a time after verification, starting with Firestore in staging. AIM's custom server routes still use Firebase Authentication. Attestation enforcement for that server requires a separate server-side App Check verification rollout. App Check does not replace Firestore security rules or grant Firebase Admin permissions to AI Studio. [Custom backend protection](https://firebase.google.com/docs/app-check/custom-resource-backend)

## Crashlytics

Register `app.aim.lifeos.debug` in staging and `app.aim.lifeos` in production. Fetch each registered app's SDK config with `npx -y firebase-tools@latest apps:sdkconfig ANDROID APP_ID --project PROJECT_ID`. Place the configs in `android/app/src/debug/google-services.json` and `android/app/src/release/google-services.json` respectively. The Android build rejects a shared config and blocks a production project in the debug variant. [Android Crashlytics setup](https://firebase.google.com/docs/crashlytics/android/get-started)

From the `android` directory, build the configured debug app with `./gradlew :app:assembleDebug -PaimCrashlytics=true`. Include `-PaimCrashlyticsUpload=true` only for an intentional upload test or a reviewed rollout. The app does not add emails, Firebase user IDs, onboarding text, or WebView content to reports. On a disposable staging device, use a temporary local test crash, restart the app, and confirm the report in the staging Crashlytics dashboard. Remove the crash trigger before sharing any build. [Android test crash](https://firebase.google.com/docs/crashlytics/android/test-implementation)

Browser Crashlytics is a separate preview product. It requires a project Owner, enabled telemetry APIs, and the Blaze plan. Check the project's billing and telemetry scope before enabling it. Native crash reporting does not cover JavaScript exceptions in the web app. [Web Crashlytics prerequisites](https://firebase.google.com/docs/crashlytics/web/get-started#before_you_begin)

## Security review

- Verify the deployed Firestore rules against the repository version. The checked-in rules default to denial, isolate users by UID, and reserve billing writes for trusted server code. The emulator suite is the regression check for these boundaries. Owner-writable documents outside billing have broad shape and size allowances. Before adding stricter validation, inventory legitimate paths and legacy documents and test their migrations in staging.
- Review Firebase API key restrictions and authorized domains per environment. Keep the Gemini key separate and server-only. Prefer an attached, least-privilege runtime identity to a downloadable service-account key. Check current IAM members, two-factor authentication for owners, alerts, recovery contacts, and usage or budget alerts in the live console. Those settings are not established by repository tests. [Firebase security checklist](https://firebase.google.com/support/guides/security-checklist)

## Protect and organize the projects

1. Inventory the live AIM project IDs and confirm which project serves production. Set **Project settings → General → Environment → Production** for the confirmed project. This is a Firebase console label. [Firebase environment labels](https://firebase.google.com/support/faq#set-environment-type)
2. List project liens before adding one. Add only the `resourcemanager.projects.delete` restriction on each selected AIM project with a clear reason and origin. Record the resulting lien resource name and verify it with the list command. Example after authenticated project identification:

   ```sh
   gcloud alpha resource-manager liens list --project=PROJECT_ID
   gcloud alpha resource-manager liens create --project=PROJECT_ID --restrictions=resourcemanager.projects.delete --reason="Protect AIM Firebase data from accidental deletion" --origin=aim-firebase-safety
   ```

   [Project lien permissions and commands](https://cloud.google.com/resource-manager/docs/project-liens)
3. Use an existing Google Cloud organization or provision one through a verified Google Workspace or Cloud Identity domain. Confirm the destination organization and each source project, then review inherited organization policies, current access, billing, service accounts, external integrations, and rollback before migrating. Move and check staging first. Moving a project out of an organization to **No organization** can require Cloud Customer Care. [Set up an organization](https://docs.cloud.google.com/resource-manager/docs/creating-managing-organization) · [Project migration](https://docs.cloud.google.com/resource-manager/docs/project-migration)
