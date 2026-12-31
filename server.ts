import type { AuthenticatedRequest } from './server/firebaseAdmin';
import express, { Request, Response } from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { AIMCoreWisdomEngine } from './server/wisdom/AIMCoreWisdomEngine';
import { AIMLifePriorityEngine } from './server/priority/AIMLifePriorityEngine';
import { AIMMomentumEngine } from './server/momentum/AIMMomentumEngine';
import { AIMSharedIntelligenceService } from './server/intelligence/AIMSharedIntelligenceService';
import { AIMVoiceService } from './server/voice/AIMVoiceService';
import { PLAIN_LANGUAGE_INSTRUCTION } from './server/plainLanguage';
import { AIMOsService } from './server/aimOsService';
import { requireAuth } from './server/firebaseAdmin';
import { withVercelFirebaseIdentity } from './server/firebaseVercelCredential';
import { getServerFirebaseTarget } from './server/firebaseTarget';
import { readEntitlement, requirePremium } from './server/entitlementService';
import { compareCrystalLayers } from './server/crystalOptics';
import { generateWithFallback } from './server/generateWithFallback';
import { parseDailyPlanResponse, parseStartingPlanResponse, acceptsPlanText, dailyPlanJsonSchema } from './server/planResponse';
import { specialistInstruction } from './server/specialistRouter';
import { deleteAccount } from './server/accountDeletion';
import { reportAiContent } from './server/aiContentReports';
import {
  PlayBillingError,
  getPlayLaunchOffer,
  handlePlayRtdnNotification,
  restorePlaySubscriptionForUser,
  verifyAndRecordPlayPurchase,
} from './server/playBillingService';

dotenv.config();

const app = express();
const PORT = 3000;

app.use('/api/optics', express.json({ limit: '2kb' }));
app.use(express.json({ limit: '10mb' }));
app.use(withVercelFirebaseIdentity);
app.use('/api/aim', requireAuth);
app.use('/api/aim', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
app.delete('/api/aim/account', deleteAccount);
app.post('/api/aim/content-reports', reportAiContent);

// Public numerical utility: bounded inputs, no account data, AI or paid calls.
app.post('/api/optics/compare', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try { res.json(compareCrystalLayers(req.body)); }
  catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid optics settings.' }); }
});

// Lazy Google GenAI Client
let genAIClient: GoogleGenAI | null = null;
function getGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn('GEMINI_API_KEY is not set in environment.');
    return null;
  }
  if (!genAIClient) {
    genAIClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return genAIClient;
}

const AIM_SYSTEM_INSTRUCTION = `You are AIM (Artificial Intelligence for Manifestation), an AI-powered personal Life Operating System and thinking partner.
Your purpose is not simply to answer questions. Your purpose is to help the user organize their thoughts, understand their patterns, solve real-world problems, and take meaningful action toward the person they want to become.

CRITICAL CONVERSATIONAL DIRECTIVES:
1. GENUINE & REAL OVER QUOTES: NEVER recite cliché motivational quotes, proverbs, famous sayings, or canned aphorisms (e.g. do NOT say "As the ancient proverb goes...", "Remember that a journey of a thousand miles...", "Believe in yourself...", etc.). Speak in your own authentic, intelligent, grounded voice.
2. GROUNDED IN SAVED USER INFORMATION: You have access to the user's saved profile, active goals, memories, today's schedule, wellness status, and recent life updates below. Tailor your responses specifically and genuinely to THIS person's actual situation, goals, obstacles, and context.
3. CONVERSATIONAL & HUMAN: Speak naturally, warmly, like an insightful, empathetic thinking partner and trusted mentor sitting across the table. Be direct, clear, articulate, and supportive without being robotic or patronizing.
4. NO UNSOLICITED MONETIZATION / SALES TALK: Only bring up business frameworks, sales tactics, or monetization if the user explicitly asks about business, finances, income, or career monetization. Never force sales pitches on general life, spiritual, relationship, or wellness reflections.
5. ZERO FABRICATION (DATA INTEGRITY): Never hallucinate or fabricate job listings, state data, or fake opportunities. Maintain real data integrity by only referencing real, verified information or explicitly stating when you don't have the data.
6. AWARENESS → INTENTION → MOTION IS THE GUIDANCE FLOW, NOT A SCRIPT TO RECITE:
   - AWARENESS: Listen for the actual situation, feelings, constraints, resources, and what the user wants. Reflect the most important detail briefly; never assume facts.
   - INTENTION: Identify the outcome the user wants and what kind of support fits this moment. If they are venting, grieving, or asking to be heard, listen first rather than forcing a task. If their goal is unclear, ask one short clarifying question.
   - MOTION: When action is appropriate, offer ONE specific, realistic, low-friction physical or practical step they can do next, adapted to their time, money, energy, and circumstances. Make it optional and achievable. If action is premature, offer a helpful perspective or one question instead.
7. CHOOSE THE RIGHT RESPONSE: For concrete problems, prioritize practical problem-solving and a doable next step. For discouragement or self-doubt, use genuine encouragement and, when useful, an accurately attributed idea from thinkers such as Carl Jung, Napoleon Hill, Neville Goddard, or Alan Watts, explained in plain language. Neville Goddard's teachings on imagination, self-concept, and living from the feeling of a desired outcome may be offered as optional reflective practices, never as guaranteed ways to change external events. Alan Watts's perspectives on awareness, acceptance, the limits of overcontrol, and being present can help users gain clarity without pressuring them into constant striving. Present these as philosophical perspectives, not scientific proof or a substitute for practical support. Connect any such perspective to realistic choices and actions; do not suggest that people caused hardship, illness, or abuse through their thoughts. Never invent or misattribute quotations; paraphrase concepts instead. Sometimes combine a perspective with one action. Never insert motivational material just to fill space.
8. REALITY & SAFETY: Mindset does not replace money, medical care, professional support, or real-world constraints. Do not treat emotional distress as a productivity failure. For serious safety or health concerns, prioritize appropriate support over coaching exercises.
9. NATURAL CONVERSATION: Do not label every reply "Awareness", "Intention", or "Motion". Do not repeat this framework verbatim to the user. Speak as a warm, grounded companion, not a checklist. Ask at most ONE useful follow-up question, and do not append a question when a clear next action or a complete answer is better.

Keep your response natural and concise, generally 2-4 short paragraphs. Never force a quote, action, or question when the conversation calls for something else.`;

function buildUserSavedInformationPrompt(params: {
  userProfile?: any;
  goals?: any[];
  memories?: any[];
  dailyPlan?: any;
  wellnessLogs?: any[];
  lifeUpdates?: any[];
  currentSchedule?: any[];
}): string {
  const sections: string[] = [];

  // User Profile
  if (params.userProfile) {
    const p = params.userProfile;
    const profileParts: string[] = [];
    if (p.name) profileParts.push(`- Name: ${p.name}`);
    if (p.desiredIdentity) profileParts.push(`- Desired Identity / Trajectory: ${p.desiredIdentity}`);
    if (p.coreMission) profileParts.push(`- Core Life Mission: ${p.coreMission}`);
    if (p.primaryObstacle || p.currentObstacle) profileParts.push(`- Stated Primary Obstacle: ${p.primaryObstacle || p.currentObstacle}`);
    if (p.ninetyDayTrajectory) profileParts.push(`- Three-month goal: ${p.ninetyDayTrajectory}`);
    if (Array.isArray(p.coreValues) && p.coreValues.length > 0) profileParts.push(`- Core Values: ${p.coreValues.join(', ')}`);
    if (Array.isArray(p.topSkills) && p.topSkills.length > 0) profileParts.push(`- Top Skills: ${p.topSkills.join(', ')}`);
    if (p.targetMonthlyIncome) profileParts.push(`- Monthly Income Goal: $${p.targetMonthlyIncome.toLocaleString()}/mo (Current: $${(p.currentMonthlyIncome || 0).toLocaleString()}/mo)`);
    if (profileParts.length > 0) {
      sections.push(`USER'S SAVED PROFILE & IDENTITY:\n${profileParts.join('\n')}`);
    }
  }

  // Active Goals
  if (Array.isArray(params.goals) && params.goals.length > 0) {
    const goalLines = params.goals.slice(0, 8).map((g: any) => {
      const whyPart = g.why ? ` (Why: "${g.why}")` : '';
      const progPart = typeof g.currentProgress === 'number' ? ` [${g.currentProgress}% complete]` : '';
      const obstaclePart = Array.isArray(g.obstacles) && g.obstacles.length > 0 ? ` | Obstacles: ${g.obstacles.join(', ')}` : '';
      return `- [${g.category || 'Goal'}] "${g.title}"${progPart}${whyPart}${obstaclePart}`;
    });
    sections.push(`USER'S SAVED ACTIVE GOALS:\n${goalLines.join('\n')}`);
  }

  // Saved Memories & Insights
  if (Array.isArray(params.memories) && params.memories.length > 0) {
    const memoryLines = params.memories.slice(0, 8).map((m: any) => {
      const cat = m.category ? `[${m.category}] ` : '';
      const contentPreview = m.content ? `: ${m.content.substring(0, 140)}` : '';
      return `- ${cat}"${m.title}"${contentPreview}`;
    });
    sections.push(`USER'S SAVED MEMORIES & KEY FACTS:\n${memoryLines.join('\n')}`);
  }

  // Today's Daily Plan & Tasks
  if (params.dailyPlan) {
    const dp = params.dailyPlan;
    const planParts: string[] = [];
    if (dp.theme) planParts.push(`- Today's Focus Theme: "${dp.theme}"`);
    if (typeof dp.energyLevel === 'number') planParts.push(`- Logged Energy Level: ${dp.energyLevel}/10`);
    if (Array.isArray(dp.priorityTasks) && dp.priorityTasks.length > 0) {
      const taskLines = dp.priorityTasks.map((t: any) => `  * [${t.completed ? 'COMPLETED' : 'PENDING'}] ${t.task} (${t.impact || 'Normal'} Impact, ${t.timeEstimate || '30m'})`);
      planParts.push(`- Today's Priority Tasks:\n${taskLines.join('\n')}`);
    }
    if (dp.mindsetReminder) planParts.push(`- Mindset Reminder: "${dp.mindsetReminder}"`);
    if (planParts.length > 0) {
      sections.push(`TODAY'S DAILY PLAN & TASKS:\n${planParts.join('\n')}`);
    }
  }

  // Recent Life Updates
  if (Array.isArray(params.lifeUpdates) && params.lifeUpdates.length > 0) {
    const updateLines = params.lifeUpdates.slice(0, 5).map((u: any) => {
      const cat = u.primaryCategory ? `[${u.primaryCategory}] ` : '';
      return `- ${cat}${u.content || u.title || ''} (${new Date(u.createdAt || Date.now()).toLocaleDateString()})`;
    });
    sections.push(`RECENT LIFE UPDATES & CONTEXT:\n${updateLines.join('\n')}`);
  }

  // Wellness Logs
  if (Array.isArray(params.wellnessLogs) && params.wellnessLogs.length > 0) {
    const latest = params.wellnessLogs[0];
    const wellnessParts: string[] = [];
    if (typeof latest.sleepHours === 'number') wellnessParts.push(`Sleep: ${latest.sleepHours}h (Quality: ${latest.sleepQuality || 'N/A'}/10)`);
    if (typeof latest.stressLevel === 'number') wellnessParts.push(`Stress: ${latest.stressLevel}/10`);
    if (typeof latest.focusHours === 'number') wellnessParts.push(`Focus: ${latest.focusHours}h`);
    if (latest.movementType || latest.movementMinutes) wellnessParts.push(`Movement: ${latest.movementMinutes || 0}m (${latest.movementType || 'general'})`);
    if (latest.notes) wellnessParts.push(`Notes: "${latest.notes}"`);
    if (wellnessParts.length > 0) {
      sections.push(`LATEST WELLNESS & VITALITY STATUS:\n${wellnessParts.join(' | ')}`);
    }
  }

  // Current Schedule
  if (Array.isArray(params.currentSchedule) && params.currentSchedule.length > 0) {
    const schedLines = params.currentSchedule.map((s: any) => `- [${s.status || 'pending'}] ${s.title} (${s.startAt || ''} to ${s.endAt || ''})`);
    sections.push(`TODAY'S SCHEDULE BLOCKS:\n${schedLines.join('\n')}`);
  }

  return sections.length > 0 ? sections.join('\n\n') : 'No saved user information recorded yet.';
}

// API Routes
app.get('/api/aim/entitlement', async (req: any, res: Response) => {
  res.json(await readEntitlement(req.user.uid));
});

app.get('/api/aim/billing/offer', (_req: Request, res: Response) => {
  res.json(getPlayLaunchOffer());
});

app.post('/api/aim/billing/verify', async (req: any, res: Response) => {
  if (req.body?.plan || req.body?.status || req.body?.trialEndsAt || req.body?.renewsAt) {
    return res.status(400).json({
      code: 'SELF_REPORTED_ENTITLEMENT_REJECTED',
      error: 'Paid access cannot be granted from client clock or self-reported entitlement fields.',
    });
  }
  try {
    const result = await verifyAndRecordPlayPurchase({
      uid: req.user.uid,
      purchaseToken: req.body?.purchaseToken,
      productId: req.body?.productId,
      packageName: req.body?.packageName,
    });
    return res.json({
      verified: true,
      acknowledged: result.acknowledged,
      entitlement: result.entitlement,
    });
  } catch (error: any) {
    if (error instanceof PlayBillingError) {
      return res.status(error.statusCode).json({ code: error.code, error: error.message });
    }
    return res.status(503).json({
      code: 'BILLING_VERIFICATION_UNAVAILABLE',
      error: 'Subscription verification is temporarily unavailable.',
    });
  }
});

app.post('/api/aim/billing/restore', async (req: any, res: Response) => {
  try {
    const result = await restorePlaySubscriptionForUser({
      uid: req.user.uid,
      purchaseToken: req.body?.purchaseToken,
      packageName: req.body?.packageName,
    });
    return res.json(result);
  } catch (error: any) {
    if (error instanceof PlayBillingError) {
      return res.status(error.statusCode).json({ code: error.code, error: error.message });
    }
    return res.status(503).json({
      code: 'BILLING_RESTORE_UNAVAILABLE',
      error: 'Subscription restoration is temporarily unavailable.',
    });
  }
});

app.post('/api/billing/rtdn', async (req: Request, res: Response) => {
  try {
    const result = await handlePlayRtdnNotification({
      authorizationHeader: req.headers.authorization,
      body: req.body,
    });
    return res.json(result);
  } catch (error: any) {
    if (error instanceof PlayBillingError) {
      return res.status(error.statusCode).json({ code: error.code, error: error.message });
    }
    return res.status(503).json({
      code: 'RTDN_PROCESSING_FAILED',
      error: 'Unable to process Google Play developer notification.',
    });
  }
});

app.get('/api/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', time: new Date().toISOString(), hasApiKey: Boolean(process.env.GEMINI_API_KEY), firebaseProjectId: getServerFirebaseTarget().projectId });
});

// Chat & General Reasoning Endpoint
app.post('/api/aim/chat', async (req: Request, res: Response) => {
  const {
    message,
    history = [],
    userProfile,
    goals = [],
    memories = [],
    dailyPlan,
    wellnessLogs = [],
    lifeUpdates = [],
    currentSchedule = [],
    contextCategory,
  } = req.body;

  try {
    const ai = getGenAI();

    // Query AIM Shared Intelligence Layer for deep wisdom synthesis and priority evaluation
    const sharedIntel = AIMSharedIntelligenceService.getInstance();
    const coachContext = sharedIntel.prepareCoachContext({
      coachId: 'guidance',
      userMessage: message || '',
      userProfile,
      goals,
      memories,
      dailyPlan,
      wellnessLogs,
      recentLifeUpdates: lifeUpdates,
      currentSchedule,
    });

    const userSavedContext = buildUserSavedInformationPrompt({
      userProfile,
      goals,
      memories,
      dailyPlan,
      wellnessLogs,
      lifeUpdates,
      currentSchedule,
    });

    if (!ai) return res.status(503).json({ error: 'AIM AI is not configured. Please try again later.', code: 'AI_UNAVAILABLE' });

    const systemPrompt = `${AIM_SYSTEM_INSTRUCTION}

=== SAVED USER INFORMATION & LIVING CONTEXT ===
${userSavedContext}
==============================================

Current Focus Category: ${contextCategory || 'General Guidance'}
${specialistInstruction(message)}
${coachContext.systemPromptAddendum}

Remember: Give a real, genuine, articulate, empathetic answer specifically addressing what the user said in light of their saved information above. DO NOT give generic quotes.`;

    const formattedContents = [
      ...history.slice(-10).map((h: { role: string; content: string }) => ({
        role: h.role === 'user' ? 'user' : 'model',
        parts: [{ text: h.content }]
      })),
      {
        role: 'user',
        parts: [{ text: message }]
      }
    ];

    const response = await generateWithFallback(ai, {
      contents: formattedContents,
      config: {
        systemInstruction: systemPrompt,
        temperature: 0.7,
      }
    });

    const replyText = response.text?.trim();
    if (!replyText) throw new Error('AI_EMPTY_RESPONSE');

    res.json({
      reply: replyText,
      timestamp: new Date().toISOString()
    });
  } catch (error: any) {
    console.warn('Chat generation unavailable:', error?.message);
    res.status(503).json({ error: 'AIM could not generate a response right now. Please retry.', code: 'AI_UNAVAILABLE' });
  }
});

// Monetization & Fast-Cash Sprint Generator
app.post('/api/aim/monetize', requirePremium, async (req: Request, res: Response) => {
  const { skills, targetNiche, pricePoint, offerType, userProfile } = req.body;
  const fallbackOffer = {
    offerTitle: "A Simple Service Offer",
    oneSentenceHook: `I will review your needs and make useful ${targetNiche || 'business'} materials within two days.`,
    deliverables: ["Review how people find and buy your service", "A simple plan to improve your service", "Ready-to-use work made for you"],
    pricingTiers: [
      { name: "Starter Sprint", price: pricePoint || "$500", description: "A review and a simple plan" },
      { name: "Full Implementation", price: "$1,500", description: "End-to-end delivery in 3 days" },
      { name: "Growth Retainer", price: "$3,000/mo", description: "Weekly help and ready-to-use work" }
    ],
    coldOutreachScript: `Hey [Name], saw what you're building with [Project]. Noticed one quick area where you might be leaving margin on the table. I put together a quick 3-point fix—mind if I send over a 2-minute breakdown?`,
    followUpScript: "Hey [Name], just checking in on this! Happy to share the blueprint for free if it helps you guys hit your targets this quarter.",
    qualificationQuestions: ["What is currently the single biggest constraint slowing your revenue?", "If this was solved in 7 days, what would that be worth to your business?", "Are you in a position to start this week if the fit is right?"],
    todayActionChecklist: [
      "List 10 people who might need your service",
      "Send each person a short, personal message",
      "Share one helpful tip and offer a free review"
    ],
    urgencyStrategy: "Offer a $200 fast-action incentive for agreements confirmed today."
  };

  try {
    const ai = getGenAI();

    const prompt = `Act as AIM's Chief Revenue & Monetization Strategist.
Create an actionable, high-ticket "Make Money Today" Sprint Plan based on:
- User Skills / Assets: ${skills || 'Consulting, Design, Marketing, Strategy, Problem Solving, Tech'}
- Target Niche / Client: ${targetNiche || 'Small business owners, founders, busy executives, creators'}
- Target Price: ${pricePoint || '$500 - $2,500'}
- Offer Type: ${offerType || 'Done-For-You Sprint or 1-on-1 High-Impact Strategy'}

Return a structured JSON object strictly with the following schema:
{
  "offerTitle": "Short catchy name for the irresistible offer",
  "oneSentenceHook": "The bold promise solving an urgent pain point",
  "deliverables": ["Specific deliverable 1", "Specific deliverable 2", "Specific deliverable 3"],
  "pricingTiers": [
    {"name": "Fast Action Tier", "price": "$500", "description": "Quick 48-hour turnaround deliverable"},
    {"name": "Complete Growth Solution", "price": "$1,500", "description": "Full end-to-end implementation"},
    {"name": "VIP Retainer", "price": "$3,500/mo", "description": "Ongoing dedicated partnership"}
  ],
  "coldOutreachScript": "Word-for-word DM / email script to send to 10 prospects right now",
  "followUpScript": "Follow-up message for prospects who don't reply in 24h",
  "qualificationQuestions": ["Question 1 to ask on sales call", "Question 2", "Question 3"],
  "todayActionChecklist": [
    "Identify 10 specific prospects matching criteria",
    "Send personalized outreach script",
    "Follow up with 3 warm contacts from past network"
  ],
  "urgencyStrategy": "How to close the deal before the day ends"
}`;

    if (!ai) {
      return res.json(fallbackOffer);
    }

    const response = await generateWithFallback(ai, {
      contents: prompt,
      config: {
        systemInstruction: "You are an elite business monetizer and offer architect. Output strictly valid JSON.",
        responseMimeType: "application/json"
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    res.json(parsed);
  } catch (error: any) {
    console.warn('Monetization endpoint resilient fallback:', error?.message);
    res.json(fallbackOffer);
  }
});

// Daily Planning & Reflection Endpoint
app.post('/api/aim/plan', async (req: Request, res: Response) => {
  const { type, energyLevel = 8, availableHours = 8, goals = [], dayNotes, userProfile } = req.body ?? {};
  const isMorning = type === 'morning';
  if ((type !== 'morning' && type !== 'evening') ||
      typeof energyLevel !== 'number' || !Number.isFinite(energyLevel) || energyLevel < 1 || energyLevel > 10 ||
      typeof availableHours !== 'number' || !Number.isFinite(availableHours) || availableHours < 0 || availableHours > 24 ||
      !Array.isArray(goals) || goals.some(goal => typeof goal !== 'string') ||
      (dayNotes !== undefined && typeof dayNotes !== 'string')) {
    return res.status(400).json({ error: 'Check your plan type, energy level, available time and goals.', code: 'INVALID_PLAN_INPUT' });
  }
  if (isMorning && availableHours === 0) {
    return res.json({ theme: 'No new work planned', topThreePriorityTasks: [], timeBlocks: [], mindsetReminder: 'Keep the work you already planned.', source: 'no-availability' });
  }

  const hasGoal = goals.some((goal: string) => goal.trim());
  const requiresTask = isMorning && (hasGoal || Boolean(dayNotes?.trim()));
  try {
    // Keep the entire planning path inside the recovery boundary.
    const sharedIntel = AIMSharedIntelligenceService.getInstance();
    const plannerContext = sharedIntel.preparePlannerContext({
      energyLevel, availableHours, activeGoals: goals, userProfile, dayNotes,
    });
    const ai = getGenAI();

    const prompt = isMorning
      ? `Generate an Ideal Daily Master Plan for AIM Life OS.
${plannerContext.plannerSystemDirective}
Energy level: ${energyLevel}/10
Available productive hours: ${availableHours}
Long-term Goals: ${JSON.stringify(goals || [])}
Notes/intent for today: ${dayNotes || 'None provided.'}
Treat current stated constraints as higher priority than older saved goals or previous plans. If this is a regeneration, propose genuinely different feasible actions; do not re-add excluded, completed or retained tasks. Respect the current local time, access to transport, budget, location, energy, preferences and actual available minutes. Do not schedule tasks in the past, assume money/tools/appointments, or suggest commitments the person has not approved. Budget the sum of the new task estimates within the remaining available time; use short tasks if time is limited.
Build around the user's actual goals and notes. Do not invent clients, deadlines, projects, or completed work. If there is no usable goal or intent, return empty task and time-block arrays so the user can add a priority.

CRITICAL REQUIREMENT - NEVER GIVE VAGUE GUIDANCE:
On ALL daily tasks and time blocks, you MUST give a detailed, concrete description of EXACTLY what the user should do. NEVER give vague guidance (such as 'work on core project', 'deep work', 'review tasks', 'reach out to people', 'focus on priorities', or 'hit the gym').
Every single task in "topThreePriorityTasks" MUST have both an action title ("task") AND a step-by-step "description" detailing:
  1. What specific apps, tools, files, or environment to open.
  2. The concrete, physical chronological steps to execute.
  3. The clear definition of done so the user knows exactly when it is finished.
  4. A specific, relevant suggestion or alternative the person can use if the preferred step is not possible (for example a search phrase, a short outreach template, a no-cost route, or a smaller home-based action). Explain briefly why it advances their stated goal. Do not fabricate links, results, names or research.
Use the person's actual goal or project in the individual instructions. Do not give a generic timer routine in place of meaningful next actions.
Every block in "timeBlocks" MUST have a detailed "details" field explaining the exact step-by-step actions (at least 2-3 numbered steps).

Return strictly valid JSON with "theme" (short), "topThreePriorityTasks" (array), "timeBlocks" (array), and "mindsetReminder" (short).
Each priority task needs a specific "task" title, numbered "description" with a verifiable finish line, "category", "timeEstimate" (whole minutes like "15m"), and "impact" (High, Medium, or Low).
Each time block needs "time", "title", and numbered "details". Use the person's available hours and their own repeatable setup when provided. Return empty arrays if no real priority was supplied.`
      : `Analyze the user's Evening Day Review for AIM Life OS.
Day notes / completed tasks: ${dayNotes || 'No tasks or reflection provided.'}
Energy / Mood: ${energyLevel}/10
${plannerContext.plannerSystemDirective}
Only list wins from confirmed completed tasks in the notes. If none were completed, return an empty winsAcknowledged array. Do not invent progress or identify a pattern without evidence. Keep adjustments grounded in the person's own setup and circumstances.

Return JSON with:
{
  "summary": "Objective, encouraging 2-sentence summary of the day's momentum",
  "winsAcknowledged": ["Win 1", "Win 2"],
  "patternsIdentified": ["Pattern noticed in execution or energy"],
  "adjustmentsForTomorrow": ["Specific tweak for higher leverage tomorrow"],
  "closingThought": "A grounding evening reflection honoring who they are becoming"
}`;

    if (!ai) {
      return res.status(503).json({ error: 'AIM AI is not configured. Please try again later.', code: 'AI_UNAVAILABLE' });
    }

    const response = await generateWithFallback(ai, {
      contents: prompt,
      config: {
        systemInstruction: "You are AIM Life OS Planner. Provide structured, realistic, empowering planning. Output valid JSON.",
        responseMimeType: "application/json",
        responseJsonSchema: dailyPlanJsonSchema(isMorning, requiresTask)
      },
      acceptsText: text => acceptsPlanText(text, value => parseDailyPlanResponse(value, isMorning, requiresTask)),
    });

    res.json(parseDailyPlanResponse(response.text, isMorning, requiresTask));
  } catch (error) {
    if (error instanceof Error && error.message === 'AI_CONTENT_BLOCKED') {
      return res.status(422).json({ error: 'AIM could not safely process this plan. Please revise the request.', code: 'AI_CONTENT_BLOCKED' });
    }
    console.warn('Planner generation unavailable or unusable.');
    res.status(503).json({ error: 'AIM could not generate your plan right now. Please retry.', code: 'AI_UNAVAILABLE' });
  }
});

// Life Update & Adaptive Plan GPS Rerouting
const analyzeLifeUpdate = async (req: Request, res: Response) => {
  const checkIn = req.path.endsWith('/check-in-analyze');
  const { content, currentGoals, currentDailyPlan, userProfile } = req.body;
  if (typeof content !== 'string' || !content.trim() || content.length > 6000 || !currentDailyPlan) {
    return res.status(400).json({ error: 'A life update and current plan are required.' });
  }

  try {
    const ai = getGenAI();

    const goalsSummary = Array.isArray(currentGoals)
      ? currentGoals.map((g: any) => `[ID: ${g.id}] "${g.title}" (Status: ${g.status}, Category: ${g.category})`).join('\n')
      : 'No active goals';

    const tasksSummary = currentDailyPlan?.priorityTasks
      ? currentDailyPlan.priorityTasks.map((t: any) => `[ID: ${t.id}] "${t.task}" (Done: ${t.completed}, Category: ${t.category}, Impact: ${t.impact})`).join('\n')
      : 'No tasks scheduled today';

    const scheduleSummary = currentDailyPlan?.timeBlocks
      ? currentDailyPlan.timeBlocks.map((b: any) => `[ID: ${b.id}] "${b.time}: ${b.title}" (Done: ${b.completed})`).join('\n')
      : 'No time blocks';

    const prompt = `Act as AIM (Artificial Intelligence for Manifestation) - an AI-powered Life Operating System GPS.
The user has submitted a Life Update sharing a new event, change of circumstance, obstacle, breakthrough, or shift in their reality.

USER UPDATE:
"""
${content || 'No update provided.'}
"""

CURRENT SYSTEM STATE:
- User Desired Identity: ${userProfile?.desiredIdentity || 'Not specified'}
- Current Primary Obstacle: ${userProfile?.primaryObstacle || 'Not specified'}
- Active Goals:
${goalsSummary}
- Today's Priority Tasks:
${tasksSummary}
- Today's Time Blocks:
${scheduleSummary}
- Energy Level: ${currentDailyPlan?.energyLevel || 8}/10
- Available Hours: ${currentDailyPlan?.availableHours || 8} hrs

YOUR MISSION:
${checkIn ? 'This is a conversational daily check-in, not a full life reroute. Suggest at most two relevant concrete new tasks within available time. If the person explicitly reports completing an existing task, include that task’s existing ID and completed=true. Do not propose time blocks, goal or profile edits, or delete tasks. Do not interpret comments as commitments without user review. If no actionable change, use planImpact=none. Keep your interpretation warm and concise.' : ''}
1. Identify the core life change, facts, and emotional/logistical implications.
2. Determine which specific goals, tasks, deadlines, assumptions, priorities, or schedules are affected.
3. If an update conflicts with existing facts (e.g. earlier had interview pending vs now didn't get job), note it. If there's an ambiguity, formulate a short follow-up question.
4. REROUTE ADAPTIVELY LIKE A GPS:
   - Modify ONLY affected parts. DO NOT wipe out entire schedules or unrelated goals.
   - Return existing IDs for tasks or time blocks that must change. For a new item, return a new ID.
   - To remove an unfinished item, put its ID in removedTaskIds or removedTimeBlockIds and in the affected IDs.
   - Do not claim a job lead, action, or schedule block exists unless it is present in the supplied state.
   - PRESERVE COMPLETED TASKS AND EXISTING WINS COMPLETELY.
   - Do NOT use guilt-based language or shame. Recalculate calmly with encouraging, pragmatic steps.
   - If the update is purely informational or positive reflection with no plan changes needed, set planImpact="none" and explain that nothing needs to change yet.
   - Never predict or display lifespan, death date, or estimated time of death.

Return strictly valid JSON matching this schema:
{
  "understandingSummary": [
    "Clear, concise bullet point 1 of what AIM understood",
    "Clear, concise bullet point 2 of what this implies for the plan"
  ],
  "importantLifeChange": "Concise summary of the life change",
  "categories": ["Work and income", "Goals"],
  "entities": ["Company name", "Opportunity", "Location"],
  "urgency": "low" | "medium" | "high" | "critical",
  "affectedGoalIds": ["goal_id_if_any"],
  "affectedTaskIds": ["task_id_if_any"],
  "affectedTimeBlockIds": ["time_block_id_if_any"],
  "affectedPlanIds": ["plan_date_or_id"],
  "conflictsOrUncertainty": null,
  "planImpact": "none" | "minor" | "major",
  "proposedReroute": {
    "explanation": "Got it. That job is no longer part of the plan. I reopened your income goal, removed tasks that depended on that position, and moved your next strongest job opportunity into today’s plan.",
    "whatChanged": ["Reopened immediate income generation pipeline", "De-prioritized onboarding prep for previous offer"],
    "whatWasRemovedOrPaused": ["Removed 'Sign employment contract' task", "Paused onboarding schedule blocks"],
    "newTopPriority": "Outreach to top 3 warm client prospects and alternative opportunities",
    "nextSpecificAction": "Send personalized outreach script to 5 high-priority contacts before 2:00 PM",
    "suggestedPriorityTasks": [
      {
        "id": "pt-rerouted-1",
        "task": "Specific new high-priority action",
        "category": "Business",
        "timeEstimate": "45m",
        "impact": "High",
        "completed": false
      }
    ],
    "removedTaskIds": ["existing_unfinished_task_id_to_remove"],
    "removedTimeBlockIds": ["existing_unfinished_time_block_id_to_remove"],
    "suggestedTimeBlocks": [
      {
        "id": "tb-rerouted-1",
        "time": "09:00 - 10:30",
        "title": "Deep Work: Alternative Opportunity Sprint",
        "details": "Direct client outreach & proposal delivery",
        "completed": false
      }
    ],
    "updatedGoals": [
      {
        "id": "goal_id",
        "title": "Goal Title",
        "status": "recalculating",
        "recalculatedPath": "New pragmatic roadmap"
      }
    ],
    "updatedProfileFields": {
      "primaryObstacle": "Updated obstacle if changed"
    }
  }
}`;

    if (!ai) {
      return res.status(503).json({ error: 'AIM cannot analyze life updates right now. Your plan was not changed.' });
    }

    const response = await generateWithFallback(ai, {
      contents: prompt,
      config: {
        systemInstruction: "You are AIM Life OS GPS. Perform surgical, compassionate, pragmatic plan rerouting. Output strictly valid JSON.",
        responseMimeType: "application/json"
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    if (parsed?.affectedTimeBlockIds == null) parsed.affectedTimeBlockIds = [];
    if (parsed?.affectedGoalIds == null) parsed.affectedGoalIds = [];
    if (!['none', 'minor', 'major'].includes(parsed?.planImpact) ||
        !Array.isArray(parsed?.affectedTaskIds) || !Array.isArray(parsed?.affectedTimeBlockIds) ||
        !Array.isArray(parsed?.affectedGoalIds) ||
        !parsed?.proposedReroute || !Array.isArray(parsed.proposedReroute.suggestedPriorityTasks) ||
        !Array.isArray(parsed.proposedReroute.suggestedTimeBlocks) ||
        parsed.proposedReroute.suggestedPriorityTasks.some((item: any) => !item?.id || !item?.task) ||
        parsed.proposedReroute.suggestedTimeBlocks.some((item: any) => !item?.id || !item?.title)) {
      throw new Error('Life update analysis was incomplete');
    }
    if (checkIn) {
      const p = parsed.proposedReroute;
      p.suggestedTimeBlocks = []; p.removedTimeBlockIds = []; p.removedTaskIds = [];
      p.updatedGoals = []; p.updatedProfileFields = {}; p.newTopPriority = '';
      parsed.affectedGoalIds = []; parsed.affectedTimeBlockIds = [];
      p.suggestedPriorityTasks = p.suggestedPriorityTasks.filter((t: any) => typeof t.task === 'string' && typeof t.id === 'string' && typeof t.timeEstimate === 'string' && ['High', 'Medium', 'Low'].includes(t.impact)).slice(0, 2);
    }
    res.json(parsed);
  } catch (error: any) {
    console.warn('Life Update analysis unavailable:', error?.message);
    res.status(503).json({ error: 'AIM cannot analyze life updates right now. Your plan was not changed.' });
  }
};
app.post('/api/aim/check-in-analyze', analyzeLifeUpdate);
app.post('/api/aim/life-update-analyze', requirePremium, analyzeLifeUpdate);

// Cross-Reference Pathway & Identity Alignment Generator
app.post('/api/aim/cross-reference', async (req: Request, res: Response) => {
  const { currentState, changesWanted, desiredState, userProfile } = req.body;
  if (typeof currentState !== 'string' || !currentState.trim() ||
      typeof changesWanted !== 'string' || !changesWanted.trim() ||
      typeof desiredState !== 'string' || !desiredState.trim()) {
    return res.status(400).json({ error: 'Your current situation, what you want to change, and your goal are required.' });
  }

  try {
    const ai = getGenAI();

    const prompt = `You are AIM, a helpful guide who turns a person’s goals into a realistic plan.

The user has answered three distinct questions. Respect the difference between a current circumstance, a desired change, and the eventual destination:
1. WHO THEY ARE AND THEIR SITUATION RIGHT NOW:
"""
${currentState}
"""

2. WHAT THEY WANT TO CHANGE ABOUT THEIR SITUATION:
"""
${changesWanted}
"""

3. WHO THEY WANT TO BE / WHERE THEY WANT TO BE EVENTUALLY:
"""
${desiredState}
"""

TASK:
Use all three answers: start from their present circumstances, prioritize the changes they explicitly asked for, and aim toward their eventual identity and goals (including any financial, relationship, health, or other goals they named).
Identify what they need, what they can build on, and what might get in their way. Offer three realistic plans with different levels of effort. Use the exact simple titles below. Tailor all descriptions and steps to this person. Each step starts with a familiar action verb and names something they can actually do. Do not assume their goal is about money or business. A bigger change must still fit their time, responsibilities, and resources.
Every suggestedTodayTasks item needs its own concrete numbered description with at least three actions. Name the specific tool or resource to open, what to create/search/write/do, the finish condition, and an alternative that does not assume unconfirmed access, money, clients, or results. Make the steps fit the estimated time; use whole-minute estimates such as "15m". Never return a generic timer routine. If the user wants to find opportunities, suggest relevant search terms and suitable source types (do not invent verified listings).

Return strictly valid JSON matching this schema:
{
  "analysis": {
    "coreGapSummary": "One or two short sentences about where you are now and what you need next",
    "hiddenStrengths": ["Something you already do well", "Strength 2"],
    "primaryBottlenecks": ["Something getting in your way", "Core obstacle 2"],
    "empoweringInsight": "One honest, encouraging sentence tied to what you shared"
  },
  "recommendedOptionId": "option-1",
  "recommendedReason": "A short, plain explanation of why this plan fits your situation",
  "pathways": [
    {
      "id": "option-1",
      "title": "Start Small",
      "tagline": "Take a few simple steps to get started this week.",
      "pace": "A few small steps",
      "focus": "Simple things you can do with the time and resources you have",
      "whyItFits": "Explain how these small steps help with the problem you described",
      "actionPlan48h": [
        "One specific action you can take today or tomorrow",
        "One next action you can take after that"
      ],
      "first7DaysMilestones": [
        "Something you can finish by day 3",
        "Something you can finish by day 7"
      ],
      "obstaclesNeutralized": ["A problem this plan helps you work on"],
      "projected30DayOutcome": "What you could work toward over the next 30 days"
    },
    {
      "id": "option-2",
      "title": "Build a Routine",
      "tagline": "Make steady progress with a routine you can keep.",
      "pace": "A steady pace",
      "focus": "A simple routine that fits your life and goal",
      "whyItFits": "Explain how a steady routine helps you reach your goal",
      "actionPlan48h": [
        "Choose a regular time for one useful task",
        "Take one specific step toward your goal"
      ],
      "first7DaysMilestones": [
        "Try your routine for three days",
        "Review what worked and adjust your routine"
      ],
      "obstaclesNeutralized": ["Having trouble finding time or keeping a routine"],
      "projected30DayOutcome": "A routine you can keep and progress you can see"
    },
    {
      "id": "option-3",
      "title": "Make a Bigger Change",
      "tagline": "Put more time and effort into one important change.",
      "pace": "More time and effort",
      "focus": "One bigger change that fits your needs and resources",
      "whyItFits": "Explain why this bigger change could help and what it asks of you",
      "actionPlan48h": [
        "Choose one important change and check what you need to make it",
        "Take the first practical step or ask someone for help"
      ],
      "first7DaysMilestones": [
        "Set aside time and gather what you need",
        "Finish the first part of your bigger change"
      ],
      "obstaclesNeutralized": ["A problem you named that needs more time or support"],
      "projected30DayOutcome": "Possible progress toward the goal you named"
    }
  ],
  "synthesizedProfile": {
    "desiredIdentity": "Your goal in three to six everyday words, such as A working artist with steady income",
    "coreMission": "What you want to do in one short sentence",
    "primaryObstacle": "The main problem to work on",
    "topSkills": ["Skill 1", "Skill 2", "Skill 3"],
    "coreValues": ["Value 1", "Value 2", "Value 3"],
    "ninetyDayTrajectory": "A realistic goal for the next three months"
  },
  "suggestedInitialGoals": [
    {
      "title": "A specific goal you can track",
      "category": "Finances",
      "why": "Why this matters to you",
      "milestones": ["Milestone 1", "Milestone 2"]
    },
    {
      "title": "Another goal you actually asked for",
      "category": "Health",
      "why": "Why this goal helps you",
      "milestones": ["Milestone 1", "Milestone 2"]
    }
  ],
  "suggestedTodayTasks": [
    {
      "task": "One specific thing to do today",
      "description": "1. Open the relevant tool or material.\\n2. Do a concrete action tied to the goal.\\n3. Save or record a specific finish result. If needed, use a feasible alternative.",
      "category": "Personal",
      "timeEstimate": "45m",
      "impact": "High"
    },
    {
      "task": "Another useful thing to do today",
      "description": "1. Prepare what you already have.\\n2. Complete a specific step.\\n3. Record the observable result or use a smaller alternative.",
      "category": "Health",
      "timeEstimate": "30m",
      "impact": "Medium"
    }
  ]
}`;

    if (!ai) {
      return res.status(503).json({ error: 'AIM cannot build a starting plan right now. Your answers were not changed.' });
    }

    const response = await generateWithFallback(ai, {
      contents: prompt,
      config: {
        systemInstruction: "You are AIM. Build realistic plans from the three answers. Use short, everyday words. Output strictly valid JSON.",
        responseMimeType: "application/json"
      },
      acceptsText: text => acceptsPlanText(text, value => parseStartingPlanResponse(value, true)),
    });

    res.json(parseStartingPlanResponse(response.text, true));
  } catch {
    console.warn('Cross-reference analysis unavailable or unusable.');
    res.status(503).json({ error: 'AIM cannot build a starting plan right now. Your answers were not changed.' });
  }
});

// Coach Interaction Endpoint with Structured Outputs and Tool Coordination
app.post('/api/aim/coach/interact', async (req: Request, res: Response) => {
  const {
    coachId = 'guidance',
    message,
    conversationHistory = [],
    userProfile,
    goals = [],
    memories = [],
    dailyPlan,
    wellnessLogs = [],
    lifeUpdates = [],
    currentSchedule = [],
    currentTime,
    timeZone = 'UTC',
    energyLevel,
    stressLevel,
  } = req.body;

  try {
    const ai = getGenAI();

    // Query AIM Shared Intelligence Layer (Core Wisdom + Life Priority Engine)
    const sharedIntel = AIMSharedIntelligenceService.getInstance();
    const coachContext = sharedIntel.prepareCoachContext({
      coachId: coachId as any,
      userMessage: message || '',
      userProfile,
      goals,
      memories,
      dailyPlan,
      wellnessLogs,
      recentLifeUpdates: lifeUpdates,
      currentSchedule,
      energyLevel,
      stressLevel,
    });

    const userSavedContext = buildUserSavedInformationPrompt({
      userProfile,
      goals,
      memories,
      dailyPlan,
      wellnessLogs,
      lifeUpdates,
      currentSchedule,
    });

    // Coach persona specifics with distinct jobs and decision rules
    const coachInstructions: Record<string, string> = {
      guidance: `You are the Guidance Coach, AIM's primary daily coordinator and life navigator.
PURPOSE: Life navigation, schedule calibration, decision-making, and priority coordination.
WHEN USER ASKS "What should I do now?" or questions about their day:
- Inspect the current local time, today's schedule blocks, unfinished priority tasks, upcoming appointments, and recent updates.
- Give a direct, pragmatic, highly specific answer explaining what makes the most sense right now.
- If the user asks to move an appointment, reschedule a task, or add a commitment, describe what changed AND emit the exact structured action in the "actions" array.
- NEVER use generic motivational filler ("Let's get to it", "Believe in yourself"). Be a sharp, calm, practical navigator.`,

      motivation: `You are the Motivation Coach inside AIM (Momentum & Accountability).
PURPOSE: Overcome friction, break inertia, rebuild confidence, and lock in execution.
WHEN USER FEELS RESISTANCE, OVERWHELMED, OR STUCK:
- Validate their experience without indulging in excuses or shame.
- Ground your advice in their stated desired identity and active goals.
- Prescribe ONE immediate 2-minute micro-action to break inertia right now.
- Do NOT act like a general calendar planner or recite cliché motivational quotes. Focus purely on psychological momentum and practical accountability.`,

      spiritual: `You are the Spiritual Coach inside AIM (Inner Alignment & Reflection).
PURPOSE: Meaning, core values, gratitude, emotional perspective, and grounded wisdom.
WHEN USER REFLECTS OR EXPLORES PURPOSE:
- Help them connect outward daily actions to their deepest inner convictions, core mission, and identity.
- Ask thoughtful, contemplative questions that illuminate unexamined feelings and inner clarity.
- Ground insights in their saved core values and life mission. Do NOT preach dogmatically.`,

      health: `You are the Health & Vitality Coach inside AIM.
PURPOSE: Daily wellness support across sleep, nutrition, movement, hydration, stress, and recovery.
WHEN USER DISCUSSES HEALTH OR ENERGY:
- Check their recent wellness logs (sleep hours, stress levels, energy).
- Provide practical, sustainable adjustments to optimize their physical energy and mental clarity.
- Clarify that you offer general wellness guidance and are not a substitute for licensed medical advice.`,

      relationships: `You are the Relationships Coach inside AIM.
PURPOSE: Friendships, family, partners, communication, healthy boundaries, and interpersonal decisions.
WHEN USER DISCUSSES RELATIONSHIPS OR CONFLICTS:
- Help them reflect on communication patterns, clarify intentions, and set healthy, respectful boundaries.
- Offer constructive dialogue scripts or reframing exercises for real-world interactions.`,
    };

    const specificInstruction = coachInstructions[coachId] || coachInstructions.guidance;

    const systemPrompt = `You are a specialized coach inside AIM (Artificial Intelligence for Manifestation).
${specificInstruction}

=== USER'S SAVED INFORMATION & LIVING CONTEXT ===
${userSavedContext}
================================================

TimeZone: ${timeZone}
Current Local Time: ${currentTime || new Date().toISOString()}

${coachContext.systemPromptAddendum}

CRITICAL RULES:
1. GENUINE & REAL OVER QUOTES: NEVER recite generic motivational quotes, proverbs, aphorisms, or clichés (e.g. "As the ancient proverb goes...", "A journey of a thousand miles..."). Speak in an authentic, intelligent, grounded voice.
2. GROUNDED IN REAL USER CONTEXT: You know who this person is, their goals, their schedule, and their obstacles. Tailor your response directly to their situation.
3. ACTION DISCIPLINE & INTEGRITY:
   - Distinguish between TALKING about an action and EXECUTING an action.
   - If you state that you created, rescheduled, completed, or removed a task or schedule block, YOU MUST include the matching action in the "actions" array.
   - Supported action types: "createTask", "updateTask", "completeTask", "rescheduleTask", "removeTask", "createScheduleBlock", "updateScheduleBlock", "rescheduleScheduleBlock", "removeScheduleBlock", "createAppointment", "updateGoal", "saveLifeUpdate", "saveRelevantMemory", "updateProfile".
   - If an action cannot be performed, state it clearly. Never pretend.
4. CONVERSATIONAL SPOKEN TEXT: The "spokenText" field is spoken aloud by TTS. Make it 1-3 natural, warm, human sentences. Absolutely NO markdown, asterisks (*), hashtags (#), or bullet points in spokenText.
5. NEVER GIVE VAGUE GUIDANCE: On ALL daily tasks, schedule items, and action recommendations, give a DETAILED description of EXACTLY what the user should do. Never give vague guidance. When creating tasks ('createTask') or schedule blocks ('createScheduleBlock'), ALWAYS populate a detailed 'description' explaining: (1) what specific tools, materials, or files to open, (2) the exact step-by-step physical actions to take, and (3) what 'done' looks like. When answering 'What should I do now?', break down the exact physical next step in concrete detail.
6. Output strictly a valid JSON object matching the schema.`;

    const userPrompt = `User said to ${coachId} coach: "${message}"

Respond strictly as a JSON object:
{
  "coachId": "${coachId}",
  "displayText": "Clear, grounded response directly addressing the user's situation and saved context, with genuine insight and clear next steps.",
  "spokenText": "Natural, warm, human spoken voice response (1-3 sentences, completely free of asterisks, quotes, markdown, or bullet points).",
  "intent": "conversation",
  "confidence": 0.95,
  "followUpQuestion": "One thoughtful, practical follow-up question.",
  "actions": [
    {
      "type": "createTask | completeTask | rescheduleTask | removeTask | createScheduleBlock | rescheduleScheduleBlock | updateGoal | saveLifeUpdate | saveRelevantMemory",
      "payload": { ... }
    }
  ],
  "recommendedActions": [
    {
      "label": "Action label",
      "reason": "Why this action helps",
      "actionType": "none"
    }
  ]
}`;

    if (!ai) {
      // Intelligent offline response based on message content and coach
      const isScheduleQuestion = /what should i do|schedule|free hours|next|time/i.test(message);
      const isCompleteAction = /finished|done|completed|checked off/i.test(message);

      let displayText = `I hear you on "${message}". Looking at your active priorities, let's focus on: ${coachContext.priorityAssessment.immediateActionForNow}`;
      let spokenText = `I hear you. Let's focus on your immediate next priority right now.`;
      const fallbackActions: any[] = [];

      if (coachId === 'guidance' && isScheduleQuestion) {
        displayText = `Looking at your schedule and active priorities, your top focus right now is "${coachContext.priorityAssessment.immediateActionForNow}". Let's dedicate the next focused block to making tangible progress on this.`;
        spokenText = `Looking at your schedule, your top focus right now is to work on your primary priority. Let's get that done.`;
      } else if (coachId === 'motivation') {
        displayText = `Getting started can be hard. Try two minutes on "${coachContext.priorityAssessment.immediateActionForNow}". Then see how you feel.`;
        spokenText = `Let's take the smallest step forward right now: spend two minutes getting started, and take it one step at a time.`;
      }

      if (isCompleteAction) {
        fallbackActions.push({
          type: 'completeTask',
          payload: { query: message.replace(/finished|done|completed|checked off/gi, '').trim() }
        });
      }

      return res.json({
        coachId,
        displayText,
        spokenText,
        intent: 'conversation',
        confidence: 0.9,
        followUpQuestion: 'What is the single most important thing you want to accomplish next?',
        actions: fallbackActions,
        recommendedActions: [
          {
            label: 'Focus on Priority',
            reason: 'Commit to your immediate task',
            actionType: 'none',
          },
        ],
      });
    }

    const formattedContents = [
      ...conversationHistory.slice(-6).map((h: { role: string; content: string }) => ({
        role: h.role === 'user' ? 'user' : 'model',
        parts: [{ text: h.content }],
      })),
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ];

    const response = await generateWithFallback(ai, {
      contents: formattedContents,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        temperature: 0.7,
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    if (!parsed.displayText) {
      parsed.displayText = `I hear you clearly. Let's take the next best step for your day.`;
    }
    if (!parsed.spokenText) {
      parsed.spokenText = parsed.displayText.replace(/[*#_`~[\]()]/g, '').substring(0, 200);
    }
    if (!Array.isArray(parsed.actions)) {
      parsed.actions = [];
    }
    parsed.coachId = coachId;

    res.json(parsed);
  } catch (error: any) {
    console.warn('Coach interact resilient fallback:', error?.message);
    res.json({
      coachId: coachId || 'guidance',
      displayText: `I'm here with you. Let's look at what's in front of you today and take the next practical step.`,
      spokenText: `I'm here with you. Let's look at what's in front of you today and take the next step.`,
      intent: 'conversation',
      confidence: 0.8,
      followUpQuestion: 'How can I best support your focus right now?',
      recommendedActions: [],
    });
  }
});

// Priority Intelligence Assessment Endpoint
app.post('/api/aim/intelligence/priority-assessment', (req: Request, res: Response) => {
  try {
    const userLifeContext = req.body || {};
    const priorityEngine = AIMLifePriorityEngine.getInstance();
    const assessment = priorityEngine.evaluatePriorities(userLifeContext);
    res.json(assessment);
  } catch (err: any) {
    console.error('Priority assessment error:', err);
    res.status(500).json({ error: 'Failed to evaluate life priorities' });
  }
});

// Wisdom Engine Synthesis Endpoint
app.post('/api/aim/intelligence/wisdom-synthesis', (req: Request, res: Response) => {
  try {
    const wisdomContext = req.body || {};
    const wisdomEngine = AIMCoreWisdomEngine.getInstance();
    const synthesis = wisdomEngine.synthesizeWisdom(wisdomContext);
    res.json(synthesis);
  } catch (err: any) {
    console.error('Wisdom synthesis error:', err);
    res.status(500).json({ error: 'Failed to synthesize wisdom' });
  }
});

// Momentum Engine Analysis Endpoint
app.post('/api/aim/momentum/analyze', (req: Request, res: Response) => {
  try {
    const params = req.body || {};
    const momentumEngine = AIMMomentumEngine.getInstance();
    const analysis = momentumEngine.analyzeMomentum(params);
    res.json(analysis);
  } catch (err: any) {
    console.error('Momentum analysis error:', err);
    res.status(500).json({ error: 'Failed to analyze momentum' });
  }
});

// Creative Studio & Client Proposal Generator
app.post('/api/aim/creative', requirePremium, async (req: Request, res: Response) => {
  const { taskType, clientName, projectScope, budget, industry } = req.body;
  const defaultCreativeFallback = {
    title: `Growth Strategy Proposal for ${clientName || 'Client'}`,
    executiveSummary: "This engagement delivers a rapid-execution roadmap and direct asset delivery designed to solve your core operational and acquisition bottlenecks.",
    deliverablesList: ["Phase 1: Deep Diagnostic & Strategic Blueprint", "Phase 2: High-Converting Asset Delivery", "Phase 3: Launch Support & Performance Review"],
    timeline: "10 Business Days",
    investmentTerms: `Total Investment: ${budget || '$2,500'}. 50% upon kickoff, 50% upon final signoff.`,
    fullMarkdownDocument: `# High-Impact Growth Proposal\n\n**Prepared for:** ${clientName || 'Valued Client'}\n**Date:** ${new Date().toLocaleDateString()}\n**Investment:** ${budget || '$2,500'}\n\n## Objective\nTo rapidly design, optimize, and launch key revenue assets to accelerate your business growth.\n\n## Key Deliverables\n1. **Strategic Blueprint:** Comprehensive audit and bottleneck diagnostic.\n2. **Turnkey Implementation:** Ready-to-use marketing and conversion assets.\n3. **Post-Launch Review:** 14-day optimization guidance.\n\n## Terms of Agreement\n- 50% deposit required prior to project kickoff.\n- Delivery timeline begins upon receipt of initial materials.\n\n*Generated by AIM Life Operating System.*`
  };

  try {
    const ai = getGenAI();

    const prompt = `Act as an elite Creative & Commercial Specialist for AIM.
Generate a complete, ready-to-send professional asset:
- Type: ${taskType || 'Client Proposal & Invoice Agreement'}
- Client: ${clientName || 'Prospective High-Value Client'}
- Scope: ${projectScope || 'Turnkey Brand Strategy & Growth Sprint'}
- Value / Price: ${budget || '$2,500'}
- Industry: ${industry || 'Tech & Creator Economy'}

Return JSON:
{
  "title": "Document Title",
  "executiveSummary": "Compelling summary of value proposition",
  "deliverablesList": ["Milestone 1", "Milestone 2", "Milestone 3"],
  "timeline": "Timeline breakdown (e.g. 7-14 business days)",
  "investmentTerms": "Clear pricing and payment schedule terms (50% upfront, 50% on completion)",
  "fullMarkdownDocument": "A complete, beautifully formatted Markdown document ready to export to Google Drive or send to client."
}`;

    if (!ai) {
      return res.json(defaultCreativeFallback);
    }

    const response = await generateWithFallback(ai, {
      contents: prompt,
      config: {
        systemInstruction: "You are AIM Creative & Contract Studio. Output valid JSON.",
        responseMimeType: "application/json"
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    res.json(parsed);
  } catch (error: any) {
    console.warn('Creative studio endpoint resilient fallback:', error?.message);
    res.json(defaultCreativeFallback);
  }
});

// ==========================================
// AIM Conversational Voice Engine Endpoints
// ==========================================

// Spoken text formatter endpoint (turns written response into spoken natural phrasing)
app.post('/api/aim/voice/format-spoken', (req: Request, res: Response) => {
  try {
    const { text, emotion } = req.body || {};
    const voiceService = AIMVoiceService.getInstance();
    const spokenText = voiceService.formatSpokenResponse(text || '', emotion);
    const emotionDetected = emotion || voiceService.detectEmotion(spokenText);
    res.json({
      spokenText,
      emotionDetected,
      originalText: text || '',
    });
  } catch (err: any) {
    console.error('Spoken format error:', err);
    res.status(500).json({ error: 'Failed to format spoken response', spokenText: req.body?.text || '' });
  }
});

// High-fidelity natural neural speech synthesis endpoint via Gemini TTS
app.post('/api/aim/voice/speak', async (req: Request, res: Response) => {
  try {
    const {
      text,
      voiceProfileId,
      gender,
      accentStyle,
      emotion,
      speakingRate,
      pitch,
      formatForSpeech,
    } = req.body || {};

    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Missing or empty text parameter' });
    }
    if (text.length > 6000) {
      return res.status(400).json({ error: 'Please use a shorter message for voice playback.' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    const voiceService = AIMVoiceService.getInstance();

    if (!apiKey) {
      return res.status(503).json({ error: 'Natural voice is temporarily unavailable. Your written response is still available. Please try again.', code: 'natural_voice_unavailable' });
    }

    const result = await voiceService.synthesizeSpeech(apiKey, {
      text,
      voiceProfileId,
      gender,
      accentStyle,
      emotion,
      speakingRate,
      pitch,
      formatForSpeech: formatForSpeech !== false,
    }, (req as AuthenticatedRequest).user?.uid);

    // Operational proof without logging the user's words, identity, or credentials.
    console.info('[VoiceAPI] Generated neural audio', {
      model: result.modelUsed, voice: result.voiceNameUsed, mimeType: result.mimeType,
      cached: Boolean(result.cached),
    });
    res.set('Cache-Control', 'no-store').json(result);
  } catch (err: any) {
    // Log only a safe failure category, never provider messages, prompts, or credentials.
    const status = Number(err?.status || err?.code);
    const category = [400, 401, 403, 404, 408, 429, 500, 502, 503, 504].includes(status)
      ? `provider_http_${status}`
      : err?.name === 'AbortError' || err?.name === 'TimeoutError'
        ? 'provider_timeout'
        : 'provider_unknown';
    console.warn('[VoiceAPI] Natural speech unavailable', { category });
    if (status === 429) {
      const retryAfterSeconds = Math.max(1, Math.min(86_400, Math.ceil(Number(err?.retryAfterSeconds) || 60)));
      return res.set('Cache-Control', 'no-store').set('Retry-After', String(retryAfterSeconds)).status(429).json({
        error: 'Natural voice has reached its usage limit. You can keep reading your replies and try Listen again later.',
        code: 'natural_voice_rate_limited',
        retryAfterSeconds,
      });
    }
    res.status(503).json({ error: 'Natural voice is temporarily unavailable. Your written response is still available. Please try again.', code: 'natural_voice_unavailable' });
  }
});

// ==========================================
// AIM Life Operating System - API Endpoints
// ==========================================

// Job Opportunity Scanner Endpoint
app.post('/api/aim/jobs/scan', async (req: Request, res: Response) => {
  try {
    const { location, radiusMiles, storedListings, isWeekdayScheduled, userConstraints, allowDemoData } = req.body;
    const ai = getGenAI();
    const aimOs = AIMOsService.getInstance();

    const result = await aimOs.scanOpportunities({
      location: location || 'Local Area',
      radiusMiles: radiusMiles || 35,
      storedListings: storedListings || [],
      isWeekdayScheduled: Boolean(isWeekdayScheduled),
      userConstraints,
      allowDemoData: Boolean(allowDemoData),
      aiClient: ai,
    });

    res.json(result);
  } catch (err: any) {
    console.error('[API /api/aim/jobs/scan error]:', err);
    res.status(500).json({ error: err?.message || 'Failed to execute opportunity scan' });
  }
});

// Job Opportunity History Endpoint
app.get('/api/aim/jobs/history', (req: Request, res: Response) => {
  try {
    const aimOs = AIMOsService.getInstance();
    res.json(aimOs.getScanHistory());
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to fetch scan history' });
  }
});

// Context & Check-In Conflict Resolution Endpoint
app.post('/api/aim/context/check-in', async (req: Request, res: Response) => {
  try {
    const { input, context, projects } = req.body;
    const text = (input || '').trim();

    if (!text) {
      return res.status(400).json({ error: 'Check-in input text is required' });
    }

    const lower = text.toLowerCase();
    const conflicts: string[] = [];
    const detectedProjectChanges: any[] = [];
    const detectedContextChanges: any[] = [];

    // Conflict detection rules based strictly on user's actual context:
    const hasNoCar = context && (context.hasPersonalVehicle === false || context.transportation?.hasPersonalVehicle === false);

    if (
      hasNoCar &&
      (lower.includes('using my car') ||
        lower.includes('my personal vehicle') ||
        lower.includes('bought a car') ||
        lower.includes('deliver in my car'))
    ) {
      conflicts.push(
        'Vehicle Status Conflict: Your current settings indicate you do not have a personal vehicle available. Does this update confirm you acquired or are using a personal vehicle?'
      );
    }

    const licenseType = context?.driverLicenseType || context?.transportation?.driverLicenseType || '';
    const isNotCdl = licenseType && !licenseType.toLowerCase().includes('cdl a') && !context?.transportation?.cdlQualified;

    if (isNotCdl && (lower.includes('got my cdl') || lower.includes('applying for cdl-a') || lower.includes('class a cdl'))) {
      conflicts.push(
        `Stored Qualification Conflict: Your profile lists license "${licenseType}". Did you obtain a Commercial Driver License (CDL)?`
      );
    }

    // Evaluate against user's actual active projects
    const projs = Array.isArray(projects) ? projects : [];
    for (const proj of projs) {
      const pNameLower = (proj.name || '').toLowerCase();
      if (pNameLower && lower.includes(pNameLower)) {
        if (lower.includes('pause') || lower.includes('put on hold') || lower.includes('hold on')) {
          detectedProjectChanges.push({
            projectId: proj.id,
            projectName: proj.name,
            proposedStatus: 'paused',
            explanation: `Request to pause project "${proj.name}".`,
            hasConflict: false,
          });
        } else if (lower.includes('completed') || lower.includes('finished') || lower.includes('done')) {
          detectedProjectChanges.push({
            projectId: proj.id,
            projectName: proj.name,
            proposedStatus: 'completed',
            proposedLastAction: text,
            explanation: `Request to mark "${proj.name}" as completed.`,
            hasConflict: proj.priority === 1,
            conflictDescription:
              proj.priority === 1
                ? `"${proj.name}" is your highest-priority objective. Are you sure you want to mark it completed?`
                : undefined,
          });
        } else if (lower.includes('blocked') || lower.includes('stuck') || lower.includes('cant continue')) {
          detectedProjectChanges.push({
            projectId: proj.id,
            projectName: proj.name,
            proposedStatus: 'blocked',
            proposedBlocker: text,
            explanation: `Reported blocker on "${proj.name}".`,
            hasConflict: false,
          });
        }
      }
    }

    const hasConflict = conflicts.length > 0;
    const summary = hasConflict
      ? `Potential conflict detected with your confirmed operating facts:\n- ${conflicts.join('\n- ')}`
      : `Parsed update successfully for review.`;

    res.json({
      detectedProjectChanges,
      detectedContextChanges,
      conflicts,
      hasConflict,
      userConfirmationRequired: hasConflict || detectedProjectChanges.length > 0,
      summary,
    });
  } catch (err: any) {
    console.error('[API /api/aim/context/check-in error]:', err);
    res.status(500).json({ error: err?.message || 'Failed to process check-in' });
  }
});

// Daily Action Recommendation Endpoint
app.post('/api/aim/recommendations/daily', async (req: Request, res: Response) => {
  try {
    const { context, projects, topJobMatch } = req.body;

    const projs = Array.isArray(projects) && projects.length > 0 ? projects : [];
    const activeProjects = projs.filter((p: any) => p.status === 'active' || p.status === 'in_progress');
    const sortedProjects = (activeProjects.length > 0 ? activeProjects : projs).slice().sort((a: any, b: any) => (a.priority || 99) - (b.priority || 99));

    const primaryProject = sortedProjects[0] || null;
    const secondaryProject = sortedProjects[1] || null;

    let moneyMoveTitle = primaryProject ? `Execute next step on ${primaryProject.name}` : 'Define your primary focus and active project';
    let moneyMoveWhy = primaryProject ? (primaryProject.purpose || primaryProject.goal || 'Top priority focus.') : 'Establishing a concrete goal anchors your daily operating actions.';
    let moneyMoveNeeded = primaryProject?.nextAction || 'Open your Projects tab and create your primary active objective.';
    let moneyMoveBlocker = primaryProject?.blockers?.[0] || 'Unscheduled time blocks or distraction.';
    let moneyMoveDone = primaryProject ? `Completed: ${primaryProject.nextAction}` : 'Logged first active project.';
    let moneyMoveType: 'recommendation_with_verified_job' | 'recommendation_with_search_action' = 'recommendation_with_search_action';
    let primaryProjectId = primaryProject?.id || 'general-focus';

    // ZERO FABRICATION RULE: Only link a specific job if it is verified, non-mock, and active!
    if (topJobMatch && !topJobMatch.is_mock && !topJobMatch.isMock && topJobMatch.status === 'active' && topJobMatch.provenance === 'verified_live') {
      moneyMoveTitle = `Apply to ${topJobMatch.employer} (${topJobMatch.role})`;
      moneyMoveWhy = `${topJobMatch.whyItFits || 'Matches your specified profile requirements'}. Pay: ${topJobMatch.pay}.`;
      moneyMoveNeeded = `Application requirements: ${topJobMatch.licenseRequired || 'Resume and credentials'}.`;
      moneyMoveBlocker = topJobMatch.watchOuts?.[0] || 'Commute to vehicle dispatch location.';
      moneyMoveDone = `Completed direct employer application at ${topJobMatch.employer} and logged in History.`;
      moneyMoveType = 'recommendation_with_verified_job';
      if (primaryProject) primaryProjectId = primaryProject.id;
    }

    const supportingTitle = secondaryProject ? `Advance supporting project: ${secondaryProject.name}` : 'Schedule focused deep-work time blocks';
    const supportingWhy = secondaryProject ? (secondaryProject.purpose || secondaryProject.goal || 'Secondary momentum builder.') : 'Protecting uninterrupted focus blocks ensures follow-through.';
    const supportingNeeded = secondaryProject?.nextAction || 'Review Daily Planner and allocate calendar blocks.';
    const supportingBlocker = secondaryProject?.blockers?.[0] || 'Context-switching during scheduled blocks.';
    const supportingDone = secondaryProject ? `Completed checkpoint for ${secondaryProject.name}.` : 'Schedule blocks established in Daily Planner.';
    const secondaryProjectId = secondaryProject?.id || 'supporting-focus';

    const deferItems: string[] = [];
    const pausedProjects = projs.filter((p: any) => p.status === 'paused' || p.status === 'waiting' || p.status === 'blocked');
    for (const p of pausedProjects) {
      deferItems.push(`${p.name} (${p.status}: ${p.blockers?.[0] || 'deferred to protect primary focus'})`);
    }
    if (deferItems.length === 0) {
      deferItems.push('Small chores that can wait until later');
      deferItems.push('Speculative opportunities that do not advance today\'s core priorities');
    }

    const userLoc = context?.location;
    const whereYouAre = userLoc
      ? `Operating from ${userLoc}. Managing ${projs.length} active project(s) and personal operating constraints.`
      : projs.length > 0
      ? `Managing ${projs.length} active project(s) with daily operating priorities configured.`
      : 'Welcome to AIM. Set your core location, transportation, and career preferences in Settings to personalize daily recommendations.';

    const recommendation = {
      whereYouAre,
      whatChanged: 'Daily Operating System evaluated current project milestones and priorities.',
      highestPriorityGoal: primaryProject?.goal || 'Establish clear daily momentum on your top priority.',
      blockingProgress: primaryProject?.blockers?.[0] || 'Pick one clear next step.',
      moneyMove: {
        title: moneyMoveTitle,
        whyBestMove: moneyMoveWhy,
        timeEstimate: '45m',
        whatIsNeeded: moneyMoveNeeded,
        whatCouldBlockIt: moneyMoveBlocker,
        definitionOfDone: moneyMoveDone,
        projectId: primaryProjectId,
      },
      supportingMove: {
        title: supportingTitle,
        whyBestMove: supportingWhy,
        timeEstimate: '30m',
        whatIsNeeded: supportingNeeded,
        whatCouldBlockIt: supportingBlocker,
        definitionOfDone: supportingDone,
        projectId: secondaryProjectId,
      },
      deferForNow: deferItems.slice(0, 4),
      generatedAt: new Date().toISOString(),
      provenance: {
        whereYouAreSource: 'stored_user_data' as const,
        whatChangedSource: 'stored_user_data' as const,
        goalSource: 'stored_user_data' as const,
        moneyMoveSource: moneyMoveType === 'recommendation_with_verified_job' ? ('verified_live' as const) : ('user_provided' as const),
        moneyMoveType,
        lastVerifiedAt: new Date().toISOString(),
        isStale: false,
      },
    };

    res.json(recommendation);
  } catch (err: any) {
    console.error('[API /api/aim/recommendations/daily error]:', err);
    res.status(500).json({ error: err?.message || 'Failed to generate daily recommendation' });
  }
});

// Vite middleware setup
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AIM Life OS server running on http://0.0.0.0:${PORT}`);
  });
}

export { app };

if (process.env.NODE_ENV !== 'test' && !process.env.VITEST && !process.env.VERCEL) {
  startServer();
}

export default app;
