import productionConfig from '../firebase-applet-config.json' with { type: 'json' };

interface FirebaseTarget {
  projectId: string;
  firestoreDatabaseId: string;
  appId: string;
  apiKey: string;
  authDomain?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

interface TargetEnvironment {
  VITE_AIM_FIREBASE_ENVIRONMENT?: string;
  VITE_AIM_FIREBASE_CONFIG?: string;
  FIREBASE_PROJECT_ID?: string;
}

const projectIdPattern = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const databaseIdPattern = /^(?:\(default\)|[a-z][a-z0-9-]{2,61}[a-z0-9])$/;
const publicConfigKeys = new Set([
  'projectId', 'appId', 'apiKey', 'authDomain', 'storageBucket', 'messagingSenderId', 'measurementId',
  'databaseURL', 'firestoreDatabaseId',
]);

function readStagingConfig(raw: string | undefined): FirebaseTarget {
  let value: unknown;
  try { value = JSON.parse(raw ?? ''); } catch { /* Report the setting name without exposing its value. */ }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Staging requires a valid VITE_AIM_FIREBASE_CONFIG JSON object.');
  }
  const config = value as Record<string, unknown>;
  if (Object.entries(config).some(([key, field]) => !publicConfigKeys.has(key) || typeof field !== 'string')) {
    throw new Error('Staging Firebase configuration accepts only public Firebase web SDK fields.');
  }
  const read = (key: string) => typeof config[key] === 'string' ? config[key].trim() : '';
  const projectId = read('projectId');
  const appId = read('appId');
  const apiKey = read('apiKey');
  const firestoreDatabaseId = read('firestoreDatabaseId') || '(default)';

  if (!projectIdPattern.test(projectId) || !/^1:\d+:web:[\da-f]+$/i.test(appId) || !apiKey ||
      !databaseIdPattern.test(firestoreDatabaseId)) {
    throw new Error('Staging requires a Firebase web app, project ID, API key, and a valid Firestore database ID.');
  }
  if (projectId === productionConfig.projectId || appId === productionConfig.appId || apiKey === productionConfig.apiKey) {
    throw new Error('Staging cannot reuse AIM’s production Firebase project, app, or API key.');
  }

  return {
    projectId, firestoreDatabaseId, appId, apiKey,
    authDomain: read('authDomain') || `${projectId}.firebaseapp.com`,
    storageBucket: read('storageBucket') || undefined,
    messagingSenderId: read('messagingSenderId') || undefined,
    measurementId: read('measurementId') || undefined,
  };
}

export function resolveFirebaseTarget(env: TargetEnvironment): FirebaseTarget {
  const target = env.VITE_AIM_FIREBASE_ENVIRONMENT?.trim() || 'production';
  if (target === 'staging') return readStagingConfig(env.VITE_AIM_FIREBASE_CONFIG);
  if (target !== 'production') throw new Error('VITE_AIM_FIREBASE_ENVIRONMENT must be production or staging.');
  if (env.VITE_AIM_FIREBASE_CONFIG?.trim()) {
    throw new Error('Custom Firebase configuration is only accepted for staging.');
  }
  return productionConfig;
}

export function resolveFirebaseServerTarget(env: TargetEnvironment) {
  const target = resolveFirebaseTarget(env);
  const override = env.FIREBASE_PROJECT_ID?.trim();
  if (env.VITE_AIM_FIREBASE_ENVIRONMENT?.trim() && override && override !== target.projectId) {
    throw new Error('FIREBASE_PROJECT_ID does not match the selected Firebase environment.');
  }
  // Keep backward compatibility with existing deployments that do not select a named environment.
  return { projectId: override || target.projectId, firestoreDatabaseId: target.firestoreDatabaseId };
}
