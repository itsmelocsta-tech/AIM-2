import { describe, expect, it } from 'vitest';
import productionConfig from '../firebase-applet-config.json';
import { resolveFirebaseServerTarget, resolveFirebaseTarget } from '../config/firebaseTarget';

const stagingApp = {
  projectId: 'aim-fictional-staging',
  apiKey: 'fictional-client-key',
  appId: '1:123456:web:ab12cd34',
};
const stage = (config: Record<string, unknown>) => ({
  VITE_AIM_FIREBASE_ENVIRONMENT: 'staging',
  VITE_AIM_FIREBASE_CONFIG: JSON.stringify(config),
});

describe('Firebase environment isolation', () => {
  it('preserves the checked-in production target for unconfigured deployments', () => {
    expect(resolveFirebaseTarget({})).toEqual(productionConfig);
    expect(resolveFirebaseServerTarget({})).toEqual({
      projectId: productionConfig.projectId, firestoreDatabaseId: productionConfig.firestoreDatabaseId,
    });
  });

  it('shares the staging project and database selection with the API', () => {
    const env = stage({ ...stagingApp, firestoreDatabaseId: 'aim-staging-data' });
    expect(resolveFirebaseTarget(env)).toMatchObject({ projectId: stagingApp.projectId, firestoreDatabaseId: 'aim-staging-data' });
    expect(resolveFirebaseServerTarget(env)).toEqual({ projectId: stagingApp.projectId, firestoreDatabaseId: 'aim-staging-data' });
    expect(resolveFirebaseTarget(stage(stagingApp)).firestoreDatabaseId).toBe('(default)');
  });

  it('blocks staging without complete configuration and never falls back to production', () => {
    expect(() => resolveFirebaseTarget({ VITE_AIM_FIREBASE_ENVIRONMENT: 'staging' })).toThrow(/requires/);
    expect(() => resolveFirebaseTarget(stage({ ...stagingApp, firestoreDatabaseId: 'bad/path' }))).toThrow(/valid Firestore/);
    expect(() => resolveFirebaseTarget(stage({ ...stagingApp, projectId: productionConfig.projectId }))).toThrow(/cannot reuse/);
    expect(() => resolveFirebaseTarget(stage({ ...stagingApp, appId: productionConfig.appId }))).toThrow(/cannot reuse/);
    expect(() => resolveFirebaseTarget(stage({ ...stagingApp, apiKey: productionConfig.apiKey }))).toThrow(/cannot reuse/);
  });

  it('rejects mismatched server projects and unknown environments', () => {
    expect(() => resolveFirebaseServerTarget({ ...stage(stagingApp), FIREBASE_PROJECT_ID: productionConfig.projectId })).toThrow(/does not match/);
    expect(() => resolveFirebaseTarget({ VITE_AIM_FIREBASE_ENVIRONMENT: 'test' })).toThrow(/production or staging/);
    expect(() => resolveFirebaseTarget({ VITE_AIM_FIREBASE_CONFIG: JSON.stringify(stagingApp) })).toThrow(/only accepted for staging/);
  });

  it('refuses to embed server-only credential fields in the web build', () => {
    expect(() => resolveFirebaseTarget(stage({ ...stagingApp, private_key: 'fictional' }))).toThrow(/only public/);
  });
});
