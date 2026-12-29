import { describe, it, expect, vi, afterEach } from 'vitest';
import { AIMVoiceService } from '../server/voice/AIMVoiceService';
import { VOICE_PROFILES } from '../src/services/voiceProfiles';

const service = AIMVoiceService.getInstance();
const wav = service.pcmToWav(Buffer.alloc(100));
const primary = 'gemini-3.8-flash-tts';
const fallback = 'gemini-3.8-flash-lite-tts';
const apiKey = 'synthetic-key-not-a-credential';

function audioResponse(data = wav, mime = 'audio/wav') {
  return Response.json({ steps: [
    { type: 'user_input', content: [{ type: 'audio', data: 'do-not-select' }] },
    { type: 'model_output', content: [{ type: 'text', text: 'ignored' }] },
    { type: 'model_output', content: [{ type: 'audio', data: data.toString('base64'), mime_type: mime }] },
  ] });
}

function mockFetch() {
  const transport = vi.fn<typeof fetch>().mockImplementation(async () => audioResponse());
  vi.stubGlobal('fetch', transport);
  return transport;
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('natural speech generation', () => {
  it('keeps every voice preview and server identity consistent', () => {
    for (const profile of Object.values(VOICE_PROFILES)) {
      const mapping = service.getGeminiVoiceMapping(profile.genderPresentation, profile.accentStyle);
      expect(mapping.voiceName).toBe(profile.geminiVoiceName);
      expect(mapping.stylePrompt).toContain(profile.accentStyle === 'general_american'
        ? 'neutral American English' : 'Keep the regional accent subtle');
    }
  });

  it('requests stateless speech, separates text and delivery, and preserves the default and legacy Texas voice', async () => {
    const fetcher = mockFetch();
    const fresh = await service.synthesizeSpeech(apiKey, { text: 'Welcome to your calm voice test.' });
    const legacy = await service.synthesizeSpeech(apiKey, { text: 'A gentle celebration test.', voiceProfileId: 'masculine_texan', emotion: 'excited' });
    expect(fresh).toMatchObject({ provider: 'gemini-tts', voiceNameUsed: 'Achernar', mimeType: 'audio/wav', modelUsed: primary });
    expect(Buffer.from(fresh.audioBase64, 'base64')).toEqual(wav);
    expect(legacy.voiceNameUsed).toBe('Algieba');
    for (const [index, [url, init]] of fetcher.mock.calls.entries()) {
      expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
      expect(init?.headers).toMatchObject({ 'x-goog-api-key': apiKey });
      expect(init?.redirect).toBe('error');
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(String(init?.body)).not.toContain(apiKey);
      const request = JSON.parse(String(init?.body));
      expect(request).toMatchObject({
        store: false, model: primary, response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: index ? 'Algieba' : 'Achernar' }] },
      });
      const item = request.input[0].content[0];
      expect(item.text).toBe(index ? 'A gentle celebration test.' : 'Welcome to your calm voice test.');
      expect(item.annotations[0].type).toBe('speech_metadata');
      const style = item.annotations[0].style;
      expect(style).toContain('calm, relaxing, welcoming');
      expect(style).toContain('neutral American English');
      expect(style).toContain('gently unhurried');
      expect(style).not.toMatch(/Texan|Texas|Southwestern|cheerful momentum|lively inflection/);
    }
  });

  it('uses the second supported model for transient errors and wraps unexpected supported PCM', async () => {
    const fetcher = mockFetch();
    fetcher.mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(
      audioResponse(Buffer.alloc(100), 'audio/L16;codec=pcm;rate=22050'),
    );
    const result = await service.synthesizeSpeech(apiKey, { text: 'Find a comfortable pace for this test.', gender: 'feminine', accentStyle: 'southern' });
    expect(fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).model)).toEqual([primary, fallback]);
    expect(result).toMatchObject({ provider: 'gemini-tts', voiceNameUsed: 'Zephyr', modelUsed: fallback, mimeType: 'audio/wav' });
    expect(Buffer.from(result.audioBase64, 'base64').readUInt32LE(24)).toBe(22050);
  });

  it('fails without pretend success when neither model produces usable audio', async () => {
    const fetcher = mockFetch().mockImplementation(async () => audioResponse(Buffer.from('not audio'), 'audio/wav'));
    await expect(service.synthesizeSpeech(apiKey, { text: 'No audio test.' })).rejects.toThrow('no audio');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([400, 401, 403])('does not retry invalid input or credential HTTP %i across models', async status => {
    const fetcher = mockFetch().mockResolvedValue(new Response('fake private provider text', { status }));
    await expect(service.synthesizeSpeech(apiKey, { text: 'Rejected request test.' })).rejects.toMatchObject({
      status, message: 'Natural speech request was rejected',
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('recovers a model-specific 429 with the existing neural fallback and keeps the selected voice', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2020-01-01T00:00:00Z'));
    const fetcher = mockFetch();
    fetcher.mockResolvedValueOnce(new Response('private error body', {status:429, headers:{'Retry-After':'120'}}));
    const result = await service.synthesizeSpeech(apiKey, {text:'Recover from the speech quota.',voiceProfileId:'feminine_general_american'});
    expect(result).toMatchObject({provider:'gemini-tts',modelUsed:fallback,voiceNameUsed:'Achernar'});
    const firstTwo = fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(firstTwo.map(request => request.model)).toEqual([primary,fallback]);
    expect(firstTwo[0].input).toEqual(firstTwo[1].input);
    expect(firstTwo[0].generation_config).toEqual(firstTwo[1].generation_config);
    await service.synthesizeSpeech(apiKey,{text:'New speech while primary cools down.'});
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)?.[1]?.body)).model).toBe(fallback);
    expect(fetcher).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(120_000);
    await service.synthesizeSpeech(apiKey,{text:'Primary ready again.'});
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)?.[1]?.body)).model).toBe(primary);
  });

  it('honors the earliest Retry-After when both models return 429 and does not call either before its cooldown', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2020-02-01T00:00:00Z'));
    const fetcher=mockFetch();
    fetcher.mockResolvedValueOnce(new Response(null,{status:429,headers:{'Retry-After':'120'}}))
      .mockResolvedValueOnce(new Response(null,{status:429,headers:{'Retry-After':'10'}}));
    await expect(service.synthesizeSpeech(apiKey,{text:'Both limited.'})).rejects.toMatchObject({status:429,retryAfterSeconds:10});
    await expect(service.synthesizeSpeech(apiKey,{text:'No new upstream request.'})).rejects.toMatchObject({status:429,retryAfterSeconds:10});
    expect(fetcher).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(10_000);
    const result = await service.synthesizeSpeech(apiKey,{text:'Eligible alternative recovered.'});
    expect(result.modelUsed).toBe(fallback);
    expect(fetcher).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(110_000);
  });

  it('does not reuse audio for different endings or fine-tuning, and preserves cached identity', async () => {
    const fetcher = mockFetch();
    const prefix = 'This is the same beginning. '.repeat(6);
    const first = { text: prefix + 'Choose illustration.', speakingRate: 1 };
    const result = await service.synthesizeSpeech(apiKey, first, 'voice-cache-test');
    await service.synthesizeSpeech(apiKey, { ...first, text: prefix + 'Choose driving.' }, 'voice-cache-test');
    await service.synthesizeSpeech(apiKey, { ...first, speakingRate: 0.8 }, 'voice-cache-test');
    expect(fetcher).toHaveBeenCalledTimes(3);
    const cached = await service.synthesizeSpeech(apiKey, first, 'voice-cache-test');
    expect(cached.cached).toBe(true);
    expect(cached.voiceNameUsed).toBe(result.voiceNameUsed);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
