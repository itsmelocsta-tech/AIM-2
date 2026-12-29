import type { App } from 'firebase-admin/app';
import { Firestore, getFirestore } from 'firebase-admin/firestore';
import { getServerFirebaseTarget } from './firebaseTarget';
import { VercelFirebaseCredential } from './firebaseVercelCredential';

const previewDatabases = new WeakMap<App, Firestore>();

export function getFirebaseFirestore(app: App) {
  const { projectId, firestoreDatabaseId } = getServerFirebaseTarget();
  const credential = app.options?.credential;
  if (!(credential instanceof VercelFirebaseCredential)) return getFirestore(app, firestoreDatabaseId);

  const existing = previewDatabases.get(app);
  if (existing) return existing;
  const database = new Firestore({ projectId, databaseId: firestoreDatabaseId, auth: credential.googleAuth });
  previewDatabases.set(app, database);
  return database;
}
