import { timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveFirebaseServerTarget } from '../config/firebaseTarget';
import { getFirebaseAdminApp } from './firebaseAdmin';
import { buildFuturePlans, localMorningSlot } from '../src/services/futurePlanning';
import type { DailyPlan, Goal, UserProfile } from '../src/types';

export function authorizedMorningJob(authorization: string | undefined, secret: string | undefined): boolean {
  if (!secret || secret.length < 32 || !authorization) return false;
  const actual = Buffer.from(authorization);
  const expected = Buffer.from('Bearer ' + secret);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Disabled by default. No model calls. Only create missing daily plans. */
export async function prepareMorningPlans(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authorizedMorningJob(req.headers.authorization, process.env.CRON_SECRET)) {
    return res.status(401).json({error:'Unauthorized'});
  }
  const maximum = Number(process.env.AIM_DAILY_MAX_USERS || 0);
  if (process.env.AIM_DAILY_PREPARATION_ENABLED !== 'true' || !Number.isInteger(maximum) || maximum < 1 || maximum > 25) {
    return res.status(503).json({error:'Morning preparation is disabled or has no approved work limit.'});
  }
  const app = getFirebaseAdminApp();
  if (!app) return res.status(503).json({error:'Preparation unavailable'});
  const db = getFirestore(app, resolveFirebaseServerTarget({ VITE_AIM_FIREBASE_ENVIRONMENT: process.env.VITE_AIM_FIREBASE_ENVIRONMENT, VITE_AIM_FIREBASE_CONFIG: process.env.VITE_AIM_FIREBASE_CONFIG, FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID }).firestoreDatabaseId);
  try {
    const users = await db.collection('users').where('onboardingCompleted','==',true).limit(maximum + 1).get();
    if (users.size > maximum) return res.status(503).json({error:'Approved preparation limit exceeded; no plans changed.'});
    let prepared=0, skipped=0, failed=0;
    for (const account of users.docs) {
      try {
        const profile = account.data() as UserProfile;
        if (!profile.timeZone) { skipped++; continue; }
        const slot = localMorningSlot(new Date(), profile.timeZone);
        if (!slot.due) { skipped++; continue; }
        const plans = account.ref.collection('daily_plans');
        const nextRef = plans.doc(slot.localDate);
        const didPrepare = await db.runTransaction(async tx => {
          if ((await tx.get(nextRef)).exists) return false;
          const previous = await tx.get(plans.where('date','<',slot.localDate).orderBy('date','desc').limit(1));
          const goals = await tx.get(account.ref.collection('goals').limit(101));
          if (goals.size > 100) throw new Error('Goal work limit exceeded');
          const source = previous.docs[0]?.data() as DailyPlan | undefined;
          const fallback: DailyPlan = {date:slot.localDate,theme:'One step at a time',energyLevel:8,availableHours:6,
            priorityTasks:[],timeBlocks:[],mindsetReminder:'One step at a time.',notes:''};
          const candidate = buildFuturePlans(source || fallback, goals.docs.map(d=>d.data() as Goal), slot.localDate, 1)[0];
          tx.create(nextRef,candidate);
          return true;
        });
        if (didPrepare) prepared++; else skipped++;
      } catch { failed++; }
    }
    return res.status(failed ? 503 : 200).json({prepared,skipped,failed});
  } catch {
    return res.status(503).json({error:'Morning preparation will need a retry.'});
  }
}
