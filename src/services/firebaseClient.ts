/// <reference types="vite/client" />
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser,
  signInAnonymously,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { initializeFirestore } from 'firebase/firestore';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { googleSignInError } from './googleSignInError';
import { resolveFirebaseTarget } from '../../config/firebaseTarget';

const firebaseConfig = resolveFirebaseTarget({
  VITE_AIM_FIREBASE_ENVIRONMENT: import.meta.env.VITE_AIM_FIREBASE_ENVIRONMENT,
  VITE_AIM_FIREBASE_CONFIG: import.meta.env.VITE_AIM_FIREBASE_CONFIG,
});

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();
const appCheckSiteKey = import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY?.trim();
if (appCheckSiteKey && typeof document !== 'undefined') {
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
}
export const auth = getAuth(app);
export const db = initializeFirestore(app, { ignoreUndefinedProperties: true }, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();

export async function signInWithGoogle() {
  // Google forbids OAuth inside embedded WebViews. Do not start a broken popup.
  if ((typeof window !== 'undefined' && (window as any).AimAndroidApp)) {
    return { user: null, error: 'Google sign-in is available in the AIM website. In the Android app, sign in or create an account with email.' };
  }
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return { user: result.user, error: null };
  } catch (error: any) {
    return { user: null, error: googleSignInError(error) };
  }
}

export async function signInWithEmail(email: string, pass: string) {
  try {
    const result = await signInWithEmailAndPassword(auth, email, pass);
    return { user: result.user, error: null };
  } catch (error: any) {
    return { user: null, error: error.message || 'Failed to sign in' };
  }
}

export async function signUpWithEmail(email: string, pass: string) {
  try {
    const result = await createUserWithEmailAndPassword(auth, email, pass);
    return { user: result.user, error: null };
  } catch (error: any) {
    return { user: null, error: error.message || 'Failed to create account' };
  }
}

/** Existing Firebase email/password recovery; do not disclose account existence. */
export async function requestPasswordReset(email: string): Promise<{error: string | null}> {
  try {
    await sendPasswordResetEmail(auth, email.trim());
    return { error: null };
  } catch (error: any) {
    if (error?.code === 'auth/user-not-found') return { error: null };
    if (error?.code === 'auth/invalid-email') return { error: 'Enter a valid email address.' };
    if (error?.code === 'auth/too-many-requests') return { error: 'Too many attempts. Wait a little before trying again.' };
    return { error: 'AIM could not request a reset email. Check your connection and try again.' };
  }
}

export async function signInAsGuest() {
  try {
    const result = await signInAnonymously(auth);
    return { user: result.user, error: null };
  } catch (error: any) {
    return { user: null, error: error.message || 'Failed to initialize private guest session' };
  }
}

export async function logOut() {
  try {
    await signOut(auth);
    return { error: null };
  } catch (error: any) {
    return { error: error.message || 'Failed to sign out' };
  }
}

export async function getIdToken(): Promise<string | null> {
  await auth.authStateReady();
  if (!auth.currentUser) return null;
  return await auth.currentUser.getIdToken();
}

export { onAuthStateChanged };
export type { FirebaseUser };
