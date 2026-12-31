import { beforeEach, afterEach, it, expect, vi } from 'vitest';
const request = vi.hoisted(() => vi.fn());
vi.mock('../src/services/authenticatedFetch', () => ({ authenticatedFetch: request }));
import { VoiceEngine, resetVoiceSession } from '../src/services/voiceService';
let deviceSpeak: ReturnType<typeof vi.fn>;
let audioPlay: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  deviceSpeak = vi.fn(); audioPlay = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('window', { speechSynthesis: { cancel: vi.fn(), speak: deviceSpeak } });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  vi.stubGlobal('Audio', class { onplay: any; paused = false; currentTime = 0; play = audioPlay; pause() {} removeAttribute() {} });
});
afterEach(() => { resetVoiceSession(); vi.unstubAllGlobals(); });
it.each(['http-error', 'legacy-fallback', 'network-error'])('shows retry rather than robotic speech on %s', async (failure) => {
  if (failure === 'network-error') request.mockRejectedValue(new Error('offline'));
  else request.mockResolvedValue(new Response(JSON.stringify({ provider: 'fallback', spokenText: 'Hello.' }), { status: failure === 'http-error' ? 503 : 200 }));
  const engine = new VoiceEngine(); const onError = vi.fn(); const notification = vi.fn();
  engine.setErrorNotificationListener(notification);
  await engine.speak('Hello from a test.', { onError });
  expect(deviceSpeak).not.toHaveBeenCalled();
  expect(audioPlay).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledOnce();
  expect(notification).toHaveBeenCalledWith(
    'My natural voice is temporarily unavailable. You can still read my reply and retry the speaker.',
    true,
  );
});
it('does not play audio after the user stops while generation is pending', async () => {
  let resolve: (r: Response) => void = () => {};
  request.mockReturnValue(new Promise<Response>(r => { resolve = r; }));
  const engine = new VoiceEngine(); const onError = vi.fn();
  const pending = engine.speak('Canceled test speech.', { onError });
  engine.stopSpeaking();
  resolve(new Response(JSON.stringify({ provider: 'gemini-tts', audioBase64: 'AAAA', mimeType: 'audio/wav' })));
  await pending;
  expect(audioPlay).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});
it('plays natural audio and keeps replay URLs valid', async () => {
  request.mockResolvedValue(new Response(JSON.stringify({ provider: 'gemini-tts', audioBase64: 'AAAA', mimeType: 'audio/wav' })));
  const engine = new VoiceEngine(); const revoke = vi.spyOn(URL, 'revokeObjectURL');
  await engine.speak('Cache test one.');
  request.mockResolvedValue(new Response(JSON.stringify({ provider: 'gemini-tts', audioBase64: 'AAAA', mimeType: 'audio/wav' })));
  await engine.speak('Cache test two.');
  await engine.speak('Cache test one.');
  expect(request).toHaveBeenCalledTimes(2);
  expect(audioPlay).toHaveBeenCalledTimes(3);
  expect(revoke).not.toHaveBeenCalled();
  revoke.mockRestore();
});
it('starts with the calm neutral voice even when stored preferences are corrupt', () => {
  expect(new VoiceEngine().getPreferences()).toMatchObject({ voiceProfileId: 'feminine_general_american', voiceName: 'Achernar', accentStyle: 'general_american', rate: 0.94 });
  vi.stubGlobal('localStorage', { getItem: () => '{invalid', setItem: vi.fn() });
  expect(new VoiceEngine().getPreferences().voiceProfileId).toBe('feminine_general_american');
});
it.each(['masculine', 'feminine'] as const)('moves a saved %s Texas voice to neutral without losing fine tuning or mute', (gender) => {
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ gender, accentStyle: 'texan', voiceProfileId: `${gender}_texan`, voiceName: 'Old voice', rate: 0.86, pitch: 1.05, isMuted: true }), setItem: vi.fn() });
  const engine = new VoiceEngine();
  expect(engine.getPreferences()).toMatchObject({ gender, accentStyle: 'general_american', voiceProfileId: `${gender}_general_american`, rate: 0.86, pitch: 1.05, isMuted: true });
  expect(engine.getCentralConfig().label).toBe('Calm & welcoming');
  engine.setSelection(gender, 'texas');
  expect(engine.getActiveProfile().accentStyle).toBe('general_american');
});
it('keeps finalized speech across silence, replaces interim words, and ignores results after Stop', async () => {
  vi.useFakeTimers();
  const instances: any[] = [];
  vi.stubGlobal('window', { SpeechRecognition: class {
    onstart: any; onend: any; onresult: any; onerror: any;
    start = vi.fn(); stop = vi.fn();
    constructor() { instances.push(this); }
  } });
  const engine = new VoiceEngine(), result = vi.fn(), state = vi.fn();
  const emit = (text: string, final: boolean) => {
    const segment: any = [{ transcript: text }]; segment.isFinal = final;
    instances[0].onresult({ results: [segment] });
  };
  try {
    expect(engine.startListening(result, state)).toBe(true);
    emit('call', false); emit('call the client', true);
    instances[0].onend(); await vi.advanceTimersByTimeAsync(250);
    emit('tomorrow', true);
    expect(result.mock.calls.map(c => c[0])).toEqual(['call', 'call the client', 'call the client tomorrow']);
    expect(instances[0].start).toHaveBeenCalledTimes(2);
    emit('tomorrow morning', false);
    instances[0].onend(); await vi.advanceTimersByTimeAsync(250);
    emit('at ten', true);
    expect(result).toHaveBeenLastCalledWith('call the client tomorrow morning at ten');
    engine.stopListening(); emit('late words', true);
    expect(result).toHaveBeenCalledTimes(5);
    instances[0].onend(); await vi.advanceTimersByTimeAsync(500);
    expect(instances[0].start).toHaveBeenCalledTimes(3);
    expect(state).toHaveBeenLastCalledWith(false);
  } finally { engine.stopListening(); vi.useRealTimers(); }
});
it('hands microphone ownership to another field and reports denied permission', () => {
  const instances: any[] = [];
  vi.stubGlobal('window', { SpeechRecognition: class {
    onerror: any; start = vi.fn(); stop = vi.fn();
    constructor() { instances.push(this); }
  } });
  const first = new VoiceEngine(), second = new VoiceEngine(), state = vi.fn(), error = vi.fn();
  first.startListening(vi.fn(), state);
  second.startListening(vi.fn(), vi.fn(), error);
  expect(instances[0].stop).toHaveBeenCalledOnce();
  expect(state).toHaveBeenLastCalledWith(false);
  instances[1].onerror({ error: 'not-allowed' });
  expect(error).toHaveBeenCalledWith(expect.stringContaining('Allow microphone access'));
  first.stopListening(); second.stopListening();
});

it('does not duplicate Android speech replayed after silence restart', async () => {
  vi.useFakeTimers();
  const instances: any[] = [];
  vi.stubGlobal('window', { SpeechRecognition: class {
    onstart: any; onend: any; onresult: any; start = vi.fn(); stop = vi.fn();
    constructor() { instances.push(this); }
  } });
  const engine = new VoiceEngine(), result = vi.fn();
  const emit = (text: string, final = true) => {
    const segment: any = [{ transcript: text }]; segment.isFinal = final;
    instances[0].onresult({ results: [segment] });
  };
  try {
    engine.startListening(result);
    emit('right now I am testing');
    instances[0].onend(); await vi.advanceTimersByTimeAsync(250);
    emit('right now I am testing the microphone');
    expect(result).toHaveBeenLastCalledWith('right now I am testing the microphone');
    instances[0].onend(); await vi.advanceTimersByTimeAsync(250);
    emit('the microphone works');
    expect(result).toHaveBeenLastCalledWith('right now I am testing the microphone works');
  } finally { engine.stopListening(); vi.useRealTimers(); }
});

it('clears replay audio on account changes and expires idle cached text/audio', async () => {
  vi.useFakeTimers();
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  request.mockResolvedValue(new Response(JSON.stringify({ provider: 'gemini-tts', audioBase64: 'AAAA', mimeType: 'audio/wav' })));
  const engine = new VoiceEngine();
  try {
    await engine.speak('Private account one.');
    resetVoiceSession();
    expect(revoke).toHaveBeenCalledTimes(1);
    engine.replay();
    expect(request).toHaveBeenCalledTimes(1);
    request.mockResolvedValue(new Response(JSON.stringify({ provider: 'gemini-tts', audioBase64: 'AAAA', mimeType: 'audio/wav' })));
    await engine.speak('Private account one.');
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(revoke).toHaveBeenCalledTimes(2);
  } finally { resetVoiceSession(); revoke.mockRestore(); vi.useRealTimers(); }
});

it.each([false, true])('replaces cumulative Android fragments within one result list (final=%s)', (final) => {
  const instances: any[] = [];
  vi.stubGlobal('window', { SpeechRecognition: class {
    onresult: any; start = vi.fn(); stop = vi.fn();
    constructor() { instances.push(this); }
  } });
  const engine = new VoiceEngine(), result = vi.fn();
  const phrases = ["I'm", "I'm testing", "I'm testing the", "I'm testing the mic", "I'm testing the mic to see"];
  try {
    engine.startListening(result);
    for (let count = 1; count <= phrases.length; count++) {
      const results = phrases.slice(0, count).map(text => {
        const segment: any = [{ transcript: text }]; segment.isFinal = final; return segment;
      });
      instances[0].onresult({ resultIndex: count - 1, results });
      expect(result).toHaveBeenLastCalledWith(phrases[count - 1]);
    }
  } finally { engine.stopListening(); }
});

it('keeps intentional repeated words inside one phrase and replaces shrinking interim snapshots', () => {
  const instances: any[] = [];
  vi.stubGlobal('window', { SpeechRecognition: class {
    onresult: any; start = vi.fn(); stop = vi.fn();
    constructor() { instances.push(this); }
  } });
  const engine = new VoiceEngine(), result = vi.fn();
  const emit = (entries: [string, boolean][]) => instances[0].onresult({
    results: entries.map(([text, isFinal]) => Object.assign([{ transcript: text }], { isFinal })),
  });
  try {
    engine.startListening(result);
    emit([['I said no no', true], ['then changed tomorrow', false]]);
    expect(result).toHaveBeenLastCalledWith('I said no no then changed tomorrow');
    emit([['I said no no', true], ['then stopped', false]]);
    expect(result).toHaveBeenLastCalledWith('I said no no then stopped');
    emit([['I said no no', true]]);
    expect(result).toHaveBeenLastCalledWith('I said no no');
  } finally { engine.stopListening(); }
});

it('recovers a mic that starts but never transcribes by switching to single-phrase recognition', async () => {
  vi.useFakeTimers();
  const instances: any[] = [];
  vi.stubGlobal('window', { SpeechRecognition: class {
    onstart: any; onend: any; onresult: any; onerror: any; continuous = true;
    start = vi.fn(() => this.onstart?.()); stop = vi.fn(() => this.onend?.());
    constructor() { instances.push(this); }
  } });
  const engine = new VoiceEngine(), result = vi.fn(), state = vi.fn(), error = vi.fn();
  try {
    engine.startListening(result, state, error);
    expect(instances[0].continuous).toBe(true);
    expect(engine.getIsListening()).toBe(true);
    await vi.advanceTimersByTimeAsync(10_250);
    expect(instances).toHaveLength(2);
    expect(instances[0].stop).toHaveBeenCalledOnce();
    expect(instances[1].continuous).toBe(false);
    const utterance = Object.assign([{ transcript: 'Finish the proposal' }], { isFinal: true });
    instances[0].onresult({ results: [utterance] }); // stale original provider
    expect(result).not.toHaveBeenCalled();
    instances[1].onresult({ results: [utterance] });
    expect(result).toHaveBeenCalledWith('Finish the proposal');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(error).not.toHaveBeenCalled();
    expect(state).toHaveBeenLastCalledWith(true);
  } finally { engine.stopListening(); vi.useRealTimers(); }
});
it('bounds repeated empty recognizer ends and stops with a useful message instead of a stuck mic', async () => {
  vi.useFakeTimers();
  const instances: any[] = [];
  vi.stubGlobal('window', { SpeechRecognition: class {
    onend: any; onstart: any; onerror: any;
    start = vi.fn(() => this.onstart?.()); stop = vi.fn();
    constructor() { instances.push(this); }
  } });
  const engine = new VoiceEngine(), result = vi.fn(), state = vi.fn(), error = vi.fn();
  try {
    engine.startListening(result, state, error);
    for (let i = 0; i < 4; i++) {
      instances.at(-1).onend();
      await vi.advanceTimersByTimeAsync(250);
    }
    expect(instances).toHaveLength(2);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('No speech was transcribed'));
    expect(state).toHaveBeenLastCalledWith(false);
    expect(engine.getIsListening()).toBe(false);
    const starts = instances.map(r => r.start.mock.calls.length);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(instances.map(r => r.start.mock.calls.length)).toEqual(starts);
    expect(result).not.toHaveBeenCalled();
  } finally { engine.stopListening(); vi.useRealTimers(); }
});
it('cancels the silent-mic recovery when the user stops before hearing any text', async () => {
  vi.useFakeTimers();
  const instances: any[] = [];
  vi.stubGlobal('window', { SpeechRecognition: class {
    onstart: any; onresult: any; start = vi.fn(); stop = vi.fn();
    constructor() { instances.push(this); }
  } });
  const engine = new VoiceEngine(), result = vi.fn(), state = vi.fn(), error = vi.fn();
  try {
    engine.startListening(result, state, error);
    expect(engine.getIsListening()).toBe(true);
    engine.stopListening();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(instances).toHaveLength(1);
    expect(error).not.toHaveBeenCalled();
    expect(state).toHaveBeenLastCalledWith(false);
    engine.startListening(result, state, error);
    expect(instances).toHaveLength(2);
    instances[0].onresult({ results: [[{ transcript: 'stale old attempt' }]] });
    expect(result).not.toHaveBeenCalled();
    instances[1].onresult({ results: [[{ transcript: 'new attempt' }]] });
    expect(result).toHaveBeenLastCalledWith('new attempt');
  } finally { engine.stopListening(); vi.useRealTimers(); }
});

it('starts Safari/iOS in single-phrase mode and delivers the recognized draft', () => {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1', maxTouchPoints: 5 });
  const instances: any[] = [];
  vi.stubGlobal('window', { SpeechRecognition: class {
    continuous = true; onresult: any; start = vi.fn(); stop = vi.fn();
    constructor() { instances.push(this); }
  } });
  const engine = new VoiceEngine(), result = vi.fn();
  try {
    engine.startListening(result);
    expect(instances[0].continuous).toBe(false);
    instances[0].onresult({ results: [[{ transcript: 'Safari speech' }]] });
    expect(result).toHaveBeenLastCalledWith('Safari speech');
  } finally { engine.stopListening(); }
});

it('reports quota accurately, replays cached natural audio, and honors Retry-After without robotic substitution', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2020-03-01T00:00:00Z'));
  const engine = new VoiceEngine(), notify = vi.fn(), onError=vi.fn();
  engine.setErrorNotificationListener(notify);
  try {
    const ok = () => new Response(JSON.stringify({provider:'gemini-tts',audioBase64:'AAAA',mimeType:'audio/wav'}));
    request.mockResolvedValueOnce(ok());
    await engine.speak('Already cached natural voice.');
    expect(audioPlay).toHaveBeenCalledOnce();
    request.mockResolvedValueOnce(new Response(JSON.stringify({code:'natural_voice_rate_limited'}),{status:429,headers:{'Retry-After':'30'}}));
    await engine.speak('New words.',{onError});
    expect(request).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('usage limit'),true);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({name:'NaturalVoiceQuotaError'}));
    await engine.speak('No new request before retry.');
    expect(request).toHaveBeenCalledTimes(2);
    await engine.speak('Already cached natural voice.');
    expect(audioPlay).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    request.mockResolvedValueOnce(ok());
    await engine.speak('Voice recovered.');
    expect(request).toHaveBeenCalledTimes(3);
    expect(audioPlay).toHaveBeenCalledTimes(3);
    expect(deviceSpeak).not.toHaveBeenCalled();
  } finally { engine.stopSpeaking(); resetVoiceSession(); vi.useRealTimers(); }
});

it('explicit Stop accepts final browser speech, whereas cancellation still ignores it', () => {
  const recognizers: any[] = [];
  vi.useFakeTimers();
  vi.stubGlobal('window', { SpeechRecognition: class {
    onresult: any; onend: any; start = vi.fn(); stop = vi.fn(); abort = vi.fn();
    constructor() { recognizers.push(this); }
  } });
  const engine = new VoiceEngine(), result = vi.fn(), state = vi.fn();
  try {
    engine.startListening(result, state);
    engine.finishListening();
    expect(recognizers[0].stop).toHaveBeenCalledOnce();
    const segment: any = [{transcript:'final sentence'}]; segment.isFinal = true;
    recognizers[0].onresult({results:[segment]});
    expect(result).toHaveBeenLastCalledWith('final sentence');
    recognizers[0].onend();
    expect(state).toHaveBeenLastCalledWith(false);
    recognizers[0].onresult({results:[[{transcript:'wrong field'}]]});
    expect(result).toHaveBeenCalledTimes(1);
    expect(engine.getIsListening()).toBe(false);
  } finally { engine.stopListening(); vi.useRealTimers(); }
});
