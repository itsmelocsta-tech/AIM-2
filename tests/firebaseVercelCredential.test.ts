import { describe, expect, it } from 'vitest';
import { getVercelFirebaseCredential, VercelFirebaseCredential } from '../server/firebaseVercelCredential';

const projectId = 'aim-fictional-staging';
const preview: NodeJS.ProcessEnv = {
  VERCEL: '1',
  VERCEL_ENV: 'preview',
  VITE_AIM_FIREBASE_ENVIRONMENT: 'staging',
  FIREBASE_VERCEL_WIF_AUDIENCE: '//iam.googleapis.com/projects/12345/locations/global/workloadIdentityPools/aim-preview/providers/vercel',
  FIREBASE_VERCEL_WIF_SERVICE_ACCOUNT: 'aim-preview@aim-fictional-staging.iam.gserviceaccount.com',
};

describe('Vercel Firebase preview identity', () => {
  it('uses the existing credential path when federation is unset', () => {
    expect(getVercelFirebaseCredential(projectId, {})).toBeUndefined();
  });

  it('initializes federation for a Vercel staging preview', () => {
    expect(getVercelFirebaseCredential(projectId, preview)).toBeInstanceOf(VercelFirebaseCredential);
  });

  it('rejects an incomplete configuration and restricts federation to staging previews', () => {
    expect(() => getVercelFirebaseCredential(projectId, { ...preview, FIREBASE_VERCEL_WIF_AUDIENCE: '' })).toThrow();
    expect(() => getVercelFirebaseCredential(projectId, { ...preview, VERCEL_ENV: 'production' })).toThrow();
    expect(() => getVercelFirebaseCredential(projectId, { ...preview, VITE_AIM_FIREBASE_ENVIRONMENT: 'production' })).toThrow();
  });

  it('rejects a service account from a different project', () => {
    expect(() => getVercelFirebaseCredential('aim-fictional-production', preview)).toThrow();
  });
});
