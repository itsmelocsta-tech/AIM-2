import { resolveFirebaseServerTarget } from '../config/firebaseTarget';

export function getServerFirebaseTarget() {
  return resolveFirebaseServerTarget(process.env);
}
