import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';

vi.mock('firebase-admin/app', () => ({ getApps: () => [{}], initializeApp: vi.fn() }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken: async () => ({ uid:'fictional-voice-qa' }) }) }));
vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => ({ doc: () => ({ get: async () => ({ data: () => ({ plan:'premium',status:'active' }) }) }) }) }));

let server: Server;
let base: string;
let realFetch: typeof fetch;
let provider: ReturnType<typeof vi.fn<typeof fetch>>;
let audio: () => Response;
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('GEMINI_API_KEY','fictional-not-a-key');
  realFetch=globalThis.fetch;
  const { AIMVoiceService } = await import('../server/voice/AIMVoiceService');
  const wav = AIMVoiceService.getInstance().pcmToWav(Buffer.alloc(120));
  audio = () => Response.json({steps:[{type:'model_output',content:[{type:'audio',data:wav.toString('base64'),mime_type:'audio/wav'}]}]});
  provider=vi.fn<typeof fetch>().mockImplementation(async () => audio());
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input)==='https://generativelanguage.googleapis.com/v1beta/interactions') return provider(input,init);
    return realFetch(input,init);
  });
  const { app }=await import('../server');
  server=app.listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve));
  base='http://127.0.0.1:'+(server.address() as {port:number}).port;
});
afterEach(async () => {
  vi.unstubAllEnvs(); vi.unstubAllGlobals();
  if(server) await new Promise<void>(resolve=>server.close(()=>resolve()));
});
const speak = (text: string) => realFetch(base+'/api/aim/voice/speak',{
  method:'POST',headers:{Authorization:'Bearer fictional','Content-Type':'application/json'},
  body:JSON.stringify({text,voiceProfileId:'feminine_general_american',formatForSpeech:false}),
});

it('returns playable Gemini WAV on the authenticated endpoint when primary is quota limited', async () => {
  provider.mockResolvedValueOnce(new Response('private provider error text',{status:429,headers:{'Retry-After':'120'}}));
  const response=await speak('Fictional test of neural speech.');
  expect(response.status).toBe(200);
  const result=await response.json();
  expect(result).toMatchObject({provider:'gemini-tts',modelUsed:'gemini-3.8-flash-lite-tts',voiceNameUsed:'Achernar',mimeType:'audio/wav'});
  expect(Buffer.from(result.audioBase64,'base64').toString('ascii',0,4)).toBe('RIFF');
  expect(provider).toHaveBeenCalledTimes(2);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
});

it('returns bounded quota recovery information when both existing models fail and prevents repeated provider calls', async () => {
  provider.mockResolvedValueOnce(new Response('private provider text 1',{status:429,headers:{'Retry-After':'90'}}))
    .mockResolvedValueOnce(new Response('private provider text 2',{status:429,headers:{'Retry-After':'45'}}));
  const response=await speak('Fictional rate limit test.');
  expect(response.status).toBe(429);
  const retrySeconds=Number(response.headers.get('Retry-After'));
  expect(retrySeconds).toBeGreaterThanOrEqual(44);
  expect(retrySeconds).toBeLessThanOrEqual(45);
  const result=await response.json();
  expect(result).toMatchObject({code:'natural_voice_rate_limited',retryAfterSeconds:retrySeconds});
  expect(JSON.stringify(result)).not.toContain('private provider text');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect((await speak('Another request during cooldown.')).status).toBe(429);
  expect(provider).toHaveBeenCalledTimes(2);
});
