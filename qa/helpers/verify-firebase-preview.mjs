import { resolveFirebaseTarget } from '../../config/firebaseTarget.ts';
import staging from '../firebase-staging-web-config.json' with { type: 'json' };

export async function getFirebasePreviewConfig() {
  const url = new URL('/api/health', process.env.AIM_PREVIEW_URL);
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  let health;
  try {
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: bypass ? { 'x-vercel-protection-bypass': bypass } : {},
    });
    if (response.ok) health = await response.json();
  } catch {
    // Keep the preview access header and request detail out of test evidence.
  }
  const env = process.env;
  const configuredTarget = resolveFirebaseTarget(env);
  if (env.VITE_AIM_FIREBASE_ENVIRONMENT?.trim() === 'staging' && health?.firebaseProjectId === configuredTarget.projectId) {
    return configuredTarget;
  }
  if (!env.VITE_AIM_FIREBASE_ENVIRONMENT?.trim() && health?.firebaseProjectId === staging.projectId) {
    return resolveFirebaseTarget({
      VITE_AIM_FIREBASE_ENVIRONMENT: 'staging',
      VITE_AIM_FIREBASE_CONFIG: JSON.stringify(staging),
    });
  }
  throw new Error('BLOCKED: the protected preview must use the configured staging Firebase project for disposable accounts.');
}
