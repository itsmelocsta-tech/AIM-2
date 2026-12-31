import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
const generation = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../server/generateWithFallback', () => ({ generateWithFallback: generation.run }));
vi.mock('firebase-admin/app', () => ({ getApps: () => [{}], initializeApp: vi.fn() }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken: async () => ({ uid:'fictional-planning' }) }) }));
vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => ({ doc: () => ({ get: async () => ({ data: () => ({ plan:'premium',status:'active' }) }) }) }) }));
let server: Server;
let base: string;
beforeEach(async () => {
  vi.resetModules(); generation.run.mockReset(); vi.stubEnv('GEMINI_API_KEY','fictional-not-a-key');
  const { app } = await import('../server');
  server = app.listen(0,'127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + (server.address() as {port:number}).port;
});
afterEach(async () => { vi.unstubAllEnvs(); await new Promise<void>(resolve => server.close(() => resolve())); });
const request = (body: unknown) => fetch(base + '/api/aim/plan', {
  method:'POST', headers:{ Authorization:'Bearer fictional', 'Content-Type':'application/json' }, body:JSON.stringify(body),
});
const input = { type:'morning', energyLevel:2, availableHours:0.25, goals:['Write a paragraph'] };
const plan = { theme:'Finish a paragraph', mindsetReminder:'Take one step', topThreePriorityTasks:[
  {task:'Write a paragraph',description:'Open the draft and write and save one paragraph.',category:'Personal',timeEstimate:'15m',impact:'High'}
], timeBlocks:[{time:'10:00 - 10:15',title:'Draft',details:'Write and save the paragraph.'}] };
it('honors zero available hours without a provider call', async () => {
  const response = await request({...input,availableHours:0});
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({topThreePriorityTasks:[],timeBlocks:[]});
  expect(generation.run).not.toHaveBeenCalled();
});
it('validates malformed input before shared intelligence or provider calls', async () => {
  for (const changed of [{availableHours:-1},{availableHours:'2'},{goals:'Write'},{type:'unknown'},{dayNotes:{}}]) {
    expect((await request({...input,...changed})).status).toBe(400);
  }
  expect(generation.run).not.toHaveBeenCalled();
});
it('passes the real capacity through and accepts validated morning output', async () => {
  generation.run.mockResolvedValue({text:JSON.stringify(plan)});
  const response = await request(input);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(plan);
  const args = generation.run.mock.calls[0][1];
  expect(args.contents).toContain('Available productive hours: 0.25');
  expect(args.config.responseJsonSchema.properties.topThreePriorityTasks).toMatchObject({minItems:1,maxItems:3,items:{required:['task','description','category','timeEstimate','impact']}});
  expect(args.acceptsText('{}')).toBe(false);
  expect(args.acceptsText(JSON.stringify(plan))).toBe(true);
});
it('rejects incomplete model output without a false success', async () => {
  generation.run.mockResolvedValue({text:'{}'});
  const response = await request(input);
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({code:'AI_UNAVAILABLE'});
});

it('does not accept empty provider output when the user supplied goals', async () => {
  const empty = {...plan, topThreePriorityTasks:[],timeBlocks:[]};
  generation.run.mockResolvedValue({text:JSON.stringify(empty)});
  expect((await request(input)).status).toBe(503);
  expect(generation.run.mock.calls[0][1].acceptsText(JSON.stringify(empty))).toBe(false);
});
it('distinguishes a content block from temporary unavailability', async () => {
  generation.run.mockRejectedValue(new Error('AI_CONTENT_BLOCKED'));
  const response = await request(input);
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({code:'AI_CONTENT_BLOCKED'});
});
