import { getApps, initializeApp, cert, App } from 'firebase-admin/app';
import { getAuth, DecodedIdToken } from 'firebase-admin/auth';
import { Request, Response, NextFunction } from 'express';
import { getServerFirebaseTarget } from './firebaseTarget';
import { getVercelFirebaseCredential } from './firebaseVercelCredential';

let appInstance: App | null = null;

export function getFirebaseAdminApp(): App | null {
  if (!appInstance) {
    const existing = getApps();
    if (existing.length > 0) {
      appInstance = existing[0];
    } else {
      try {
        const { projectId } = getServerFirebaseTarget();
        const previewCredential = getVercelFirebaseCredential(projectId, process.env);
        const rawCredential = previewCredential ? undefined : process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
        const serviceAccount = rawCredential ? JSON.parse(rawCredential) : null;
        if (serviceAccount && serviceAccount.project_id !== projectId) {
          throw new Error('Firebase credential project does not match AIM');
        }
        appInstance = initializeApp({
          projectId,
          ...(previewCredential || serviceAccount ? { credential: previewCredential ?? cert(serviceAccount) } : {}),
        });
      } catch (err) {
        // Credential parsing errors can include secret-bearing input; never log them.
        console.warn('[firebaseAdmin] Unable to initialize the configured credential');
      }
    }
  }
  return appInstance;
}

export interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const match = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization || '');
  if (!match) {
    return res.status(401).json({ error: 'Authentication required. Missing or malformed Bearer token.' });
  }

  try {
    const app = getFirebaseAdminApp();
    if (!app) {
      return res.status(500).json({ error: 'Authentication service unavailable' });
    }
    const decoded = await getAuth(app).verifyIdToken(match[1], true);
    req.user = decoded;
    return next();
  } catch (error: any) {
    const invalidCredentials = new Set([
      'auth/argument-error', 'auth/invalid-argument', 'auth/invalid-id-token',
      'auth/id-token-expired', 'auth/id-token-revoked', 'auth/user-disabled',
      'auth/user-not-found',
    ]);
    if (!invalidCredentials.has(error?.code)) {
      return res.status(503).json({ error: 'Authentication service temporarily unavailable. Please try again.' });
    }
    return res.status(401).json({ error: 'Unauthorized: Invalid, expired, or revoked authentication token' });
  }
}

// Compatibility export: authentication must never be optional on private routes.
export const verifyAuthToken = requireAuth;
