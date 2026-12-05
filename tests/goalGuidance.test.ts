import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { goalGuidanceInstruction } from '../server/wisdom/goalGuidance';

const provider = vi.hoisted(() => ({ generateContent: vi.fn() }));
vi.mock('@google/genai', () => ({ GoogleGenAI: class { models = provider; } }));
vi.mock('firebase-admin/app', () => ({ getApps: () => [{}], initializeApp: vi.fn() }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken: async () => ({ uid: 'fictional-user' }) }) }));
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({ doc: () => ({ get: async () => ({ data: () => ({ plan: 'premium', status: 'active' }) }) }) }),
}));

describe('curated AIM guidance', () => {
  it.each([
    ['Help me set a clear goal for my first workshop', 'Napoleon Hill'],
    ['Help me imagine the person I want to become', 'Neville Goddard'],
    ['I keep doing the same thing when my values conflict', 'Carl Jung'],
    ['I got rejected. What can I choose to do now?', 'Marcus Aurelius'],
  ])('selects a relevant perspective for %s', (situation, thinker) => {
    const instruction = goalGuidanceInstruction({ situation });
    expect(instruction).toContain(`Optional philosophical lens: ${thinker}`);
    expect(instruction.match(/Optional philosophical lens:/g)).toHaveLength(1);
  });

  it('takes the current barrier over an older one and keeps cited research distinct', () => {
    const changed = goalGuidanceInstruction({
      situation: 'The proposal was rejected. I can’t control that decision.',
      obstacle: 'I want to visualize getting this contract',
    });
    expect(changed).toContain('Optional philosophical lens: Marcus Aurelius');
    expect(changed).not.toContain('Optional philosophical lens: Neville Goddard');

    const science = goalGuidanceInstruction({ situation: 'Research only. Help me study for my exam.' });
    expect(science).not.toContain('Optional philosophical lens:');
    expect(science).toContain('Ebbinghaus (1885)');
    expect(science).toContain('Roediger and Karpicke (2006)');
    expect(goalGuidanceInstruction({ situation: 'Tell me about Donders and reaction time.' })).toContain('Donders (1868)');
    expect(goalGuidanceInstruction({ situation: 'I want a trusted friend to keep me accountable.' })).toContain('Peetz, Buehler, and Wells (2026)');
  });
});

describe('AIM passes grounded guidance through its normal routes', () => {
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    vi.stubEnv('GEMINI_API_KEY', 'local-test-placeholder');
    const { app } = await import('../server');
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server.once('listening', resolve));
    origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    vi.unstubAllEnvs();
  });

  async function submit(path: string, body: object, modelReply: string | object) {
    provider.generateContent.mockClear();
    provider.generateContent.mockResolvedValueOnce({ text: typeof modelReply === 'string' ? modelReply : JSON.stringify(modelReply) });
    const response = await fetch(`${origin}/api/aim/${path}`, {
      method: 'POST', headers: { Authorization: 'Bearer fictional-token', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    expect(response.status).toBe(200);
    expect(provider.generateContent).toHaveBeenCalledTimes(1);
    return { request: provider.generateContent.mock.calls[0][0], output: await response.json() };
  }

  it('includes a confirmed correction in chat and keeps a draft update out', async () => {
    const { request } = await submit('chat', {
      message: 'The offer was rejected. What can I do next?',
      goals: [{ title: 'Publish the first edition', status: 'completed' }],
      dailyPlan: { eveningReflection: { userNotes: 'Walking first helped me start.', patternsIdentified: ['Unconfirmed personality inference'] } },
      lifeUpdates: [
        { originalContent: 'I switched from full time to weekends.', userConfirmed: true },
        { originalContent: 'Unconfirmed draft about leaving town.', userConfirmed: false },
      ],
    }, 'Try the next suitable application this weekend.');
    expect(request.config.systemInstruction).toContain('Marcus Aurelius');
    expect(request.config.systemInstruction).toContain('I switched from full time to weekends.');
    expect(request.config.systemInstruction).toContain('status: completed');
    expect(request.config.systemInstruction).toContain('Walking first helped me start.');
    expect(request.config.systemInstruction).not.toContain('Unconfirmed draft about leaving town.');
    expect(request.config.systemInstruction).not.toContain('Unconfirmed personality inference');
  });

  it('uses the shared guidance in a coach and the onboarding plan', async () => {
    const coaching = await submit('coach/interact', { coachId: 'spiritual', message: 'Can I use Neville Goddard to imagine becoming a better writer?' }, { displayText: 'Picture sitting down to write, then draft one paragraph.' });
    expect(coaching.request.config.systemInstruction).toContain('Optional philosophical lens: Neville Goddard');

    const onboarding = await submit('cross-reference', {
      currentState: 'I have trouble remembering what I read.', changesWanted: 'Study for the exam with confidence.', desiredState: 'A confident student who passes the exam.',
    }, {
      analysis: { hiddenStrengths: [], primaryBottlenecks: [] },
      pathways: [{ id: 'option-1', title: 'Start Small', actionPlan48h: [], obstaclesNeutralized: [] }],
      synthesizedProfile: { desiredIdentity: 'A confident student' }, suggestedInitialGoals: [], suggestedTodayTasks: [],
    });
    expect(onboarding.request.config.systemInstruction).toContain('Roediger and Karpicke (2006)');
  });

  it('uses known progress and never schedules work when the person has no time', async () => {
    const { request, output } = await submit('plan', {
      type: 'morning', energyLevel: 3, availableHours: 0, goals: ['Finish an illustrated story'],
      dayNotes: 'I want to focus on one page when I next have time.',
      userProfile: { desiredIdentity: 'A working illustrator' }, completedPriorities: ['Draw the cover sketch'],
    }, { topThreePriorityTasks: [{ task: 'Ink the first page' }], timeBlocks: [{ title: 'Inking' }] });
    expect(request.contents).toContain('Available productive hours: 0');
    expect(request.contents).toContain('A working illustrator');
    expect(request.contents).toContain('Confirmed finished priorities: ["Draw the cover sketch"]');
    expect(request.contents).toContain('Gollwitzer and Brandstätter (1997)');
    expect(output.topThreePriorityTasks).toEqual([]);
    expect(output.timeBlocks).toEqual([]);
  });

  it('adapts a plan using the current life update without restarting finished work', async () => {
    const { request } = await submit('life-update-analyze', {
      content: 'The grant was rejected. I want to decide what I can do next.',
      currentGoals: [{ id: 'goal-1', title: 'Publish a visual essay', status: 'active' }],
      currentDailyPlan: { priorityTasks: [{ id: 'finished', task: 'Send the grant form', completed: true }], timeBlocks: [] },
    }, { planImpact: 'none', affectedTaskIds: [], proposedReroute: { suggestedPriorityTasks: [], suggestedTimeBlocks: [] } });
    expect(request.config.systemInstruction).toContain('Optional philosophical lens: Marcus Aurelius');
    expect(request.contents).toContain('Send the grant form');
    expect(request.contents).toContain('Done: true');
  });
});
