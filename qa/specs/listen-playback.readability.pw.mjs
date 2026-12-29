import { test, expect } from '@playwright/test';

function fixtureWav() {
  const rate = 24000;
  const frames = Math.floor(rate * 0.72);
  const wav = Buffer.alloc(44 + frames * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) wav.writeInt16LE(Math.round(2400 * Math.sin(2 * Math.PI * 440 * i / rate)), 44 + i * 2);
  return wav.toString('base64');
}

test('Conversation Listen plays decoded audio through the native browser player', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('aim_voice_preferences', JSON.stringify({ isMuted: false }));
    const NativeAudio = window.Audio;
    window.qaAudio = { playing: false, ended: false, maxPosition: 0, device: 0 };
    if (window.speechSynthesis) window.speechSynthesis.speak = () => { window.qaAudio.device++; };
    window.Audio = class extends NativeAudio {
      constructor(...args) {
        super(...args);
        this.addEventListener('playing', () => { window.qaAudio.playing = true; });
        this.addEventListener('timeupdate', () => { window.qaAudio.maxPosition = Math.max(window.qaAudio.maxPosition, this.currentTime); });
        this.addEventListener('ended', () => { window.qaAudio.ended = true; });
      }
    };
  });
  const requests = [];
  await page.route('**/api/aim/voice/speak', async route => {
    requests.push(route.request().postDataJSON());
    await new Promise(resolve => setTimeout(resolve, 325));
    await route.fulfill({ json: { provider: 'gemini-tts', audioBase64: fixtureWav(), mimeType: 'audio/wav' } });
  });
  await page.goto('/qa/readability-harness/?advisor');
  await page.getByRole('button', { name: 'Listen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.qaAudio.ended)).toBe(true);
  const observed = await page.evaluate(() => window.qaAudio);
  expect(observed.playing).toBe(true);
  expect(observed.maxPosition).toBeGreaterThan(0.5);
  expect(observed.device).toBe(0);
  expect(requests).toHaveLength(1);
  expect(requests[0].text).toBe('Choose one next step.');
  await expect(page.getByRole('button', { name: 'Listen', exact: true })).toBeVisible();
});

test('Listen does not burn a second request at a quota limit; text and replay still work', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('aim_voice_preferences', JSON.stringify({ isMuted: false }));
    const NativeAudio = window.Audio;
    window.qaPlays = 0;
    window.Audio = class extends NativeAudio {
      constructor(...args) {
        super(...args);
        this.addEventListener('ended', () => window.qaPlays++);
      }
    };
  });
  let requests = 0;
  let quotaLimited = true;
  await page.route('**/api/aim/voice/speak', async route => {
    requests++;
    if (quotaLimited) {
      await route.fulfill({ status: 429, json: { code: 'natural_voice_rate_limited' } });
      return;
    }
    await route.fulfill({ json: { provider: 'gemini-tts', audioBase64: fixtureWav(), mimeType: 'audio/wav' } });
  });
  await page.goto('/qa/readability-harness/?advisor');
  const listen = page.getByRole('button', { name: 'Listen', exact: true });
  await listen.click();
  await expect(listen).toBeVisible();
  await expect(page.getByText('Choose one next step.', { exact: true })).toBeVisible();
  expect(requests).toBe(1);
  quotaLimited = false;
  await listen.click();
  await expect.poll(() => page.evaluate(() => window.qaPlays)).toBe(1);
  await listen.click();
  await expect.poll(() => page.evaluate(() => window.qaPlays)).toBe(2);
  expect(requests).toBe(2);
});

test('Listen respects provider Retry-After without losing the written reply or using a device voice', async ({page}) => {
  await page.addInitScript(() => {
    localStorage.setItem('aim_voice_preferences',JSON.stringify({isMuted:false}));
    window.deviceCalls=0;
    window.speechSynthesis.speak=()=>{window.deviceCalls++};
  });
  let requests=0;
  await page.route('**/api/aim/voice/speak',async route=>{
    requests++;
    if(requests===1) return route.fulfill({status:429,headers:{'Retry-After':'30'},json:{code:'natural_voice_rate_limited',retryAfterSeconds:30}});
    return route.fulfill({json:{provider:'gemini-tts',audioBase64:fixtureWav(),mimeType:'audio/wav'}});
  });
  await page.goto('/qa/readability-harness/?advisor');
  await page.clock.install();
  const listen=page.getByRole('button',{name:'Listen',exact:true});
  await listen.click();
  await expect(listen).toBeVisible();
  expect(requests).toBe(1);
  await listen.click();
  await expect(listen).toBeVisible();
  expect(requests).toBe(1);
  await expect(page.getByText('Choose one next step.',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>window.deviceCalls)).toBe(0);
  await page.clock.fastForward(30_000);
  await listen.click();
  await expect.poll(()=>requests).toBe(2);
  expect(await page.evaluate(()=>window.deviceCalls)).toBe(0);
});
