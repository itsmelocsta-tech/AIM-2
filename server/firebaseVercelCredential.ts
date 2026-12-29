import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';
import type { Credential } from 'firebase-admin/app';
import { GoogleAuth, IdentityPoolClient } from 'google-auth-library';

const vercelOidcToken = new AsyncLocalStorage<string>();
const audiencePattern = /^\/\/iam\.googleapis\.com\/projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/;

export function withVercelFirebaseIdentity(req: Request, _res: Response, next: NextFunction) {
  const token = req.get('x-vercel-oidc-token');
  if (process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'preview' && token) {
    return vercelOidcToken.run(token, next);
  }
  next();
}

export class VercelFirebaseCredential implements Credential {
  private readonly identity: IdentityPoolClient;
  readonly googleAuth: GoogleAuth;

  constructor(projectId: string, audience: string, serviceAccount: string) {
    if (!audiencePattern.test(audience) || !/^[a-z][a-z0-9-]+@/.test(serviceAccount) ||
        !serviceAccount.endsWith(`@${projectId}.iam.gserviceaccount.com`)) {
      throw new Error('Invalid Firebase preview identity configuration.');
    }
    this.identity = new IdentityPoolClient({
      audience,
      subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
      token_url: 'https://sts.googleapis.com/v1/token',
      service_account_impersonation_url:
        `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${serviceAccount}:generateAccessToken`,
      subject_token_supplier: {
        async getSubjectToken() {
          const token = vercelOidcToken.getStore();
          if (!token) throw new Error('Vercel OIDC token unavailable.');
          return token;
        },
      },
    });
    this.googleAuth = new GoogleAuth({ projectId, authClient: this.identity });
  }

  async getAccessToken() {
    const { token } = await this.identity.getAccessToken();
    const expiry = this.identity.credentials.expiry_date;
    if (!token || !expiry || expiry <= Date.now()) throw new Error('Firebase preview credential is unavailable.');
    return { access_token: token, expires_in: Math.ceil((expiry - Date.now()) / 1000) };
  }
}

export function getVercelFirebaseCredential(projectId: string, env: NodeJS.ProcessEnv) {
  const audience = env.FIREBASE_VERCEL_WIF_AUDIENCE?.trim();
  const serviceAccount = env.FIREBASE_VERCEL_WIF_SERVICE_ACCOUNT?.trim();
  if (!audience && !serviceAccount) return undefined;
  if (!audience || !serviceAccount || env.VERCEL !== '1' || env.VERCEL_ENV !== 'preview' ||
      env.VITE_AIM_FIREBASE_ENVIRONMENT?.trim() !== 'staging') {
    throw new Error('Workload identity requires both settings in a Vercel staging preview.');
  }
  return new VercelFirebaseCredential(projectId, audience, serviceAccount);
}
