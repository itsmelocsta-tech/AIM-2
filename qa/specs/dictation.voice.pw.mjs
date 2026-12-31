import { test, expect } from '@playwright/test';

async function fakeRecognition(page) {
  await page.addInitScript(() => {
    window.recognizers = [];
    window.SpeechRecognition = class {
      constructor() { this.starts = 0; this.stops = 0; window.recognizers.push(this); }
      start() { this.starts++; this.onstart?.(); }
      stop() { this.stops++; this.onend?.(); }
    };
    window.emitSpeech = (text, final = false, index = window.recognizers.length - 1) => {
      const result = [{ transcript: text }]; result.isFinal = final;
      window.recognizers[index].onresult?.({ results: [result] });
    };
  });
}
const note = page => page.getByPlaceholder('Capture any thought, framework, script, or idea...');
const mic = page => page.getByRole('button', { name: /Speak into Capture/ });
test.beforeEach(async ({ page }) => { await fakeRecognition(page); await page.goto('/qa/dictation-harness/'); });

test('Quick Capture appends editable dictation, restarts after silence, and saves only on Save', async ({ page }, testInfo) => {
  await note(page).fill('My note:');
  await mic(page).click();
  await page.evaluate(() => window.emitSpeech('call'));
  await expect(note(page)).toHaveValue('My note: call');
  await page.evaluate(() => window.emitSpeech('call the client', true));
  await expect(note(page)).toHaveValue('My note: call the client');
  await page.evaluate(() => window.recognizers.at(-1).onend());
  await expect.poll(() => page.evaluate(() => window.recognizers.at(-1).starts)).toBe(2);
  await page.evaluate(() => window.emitSpeech('tomorrow', true));
  await expect(note(page)).toHaveValue('My note: call the client tomorrow');
  await expect(page.getByLabel('Saved captures')).toHaveText('[]');
  await page.getByRole('button', { name: /Stop dictation for Capture/ }).click();
  await page.evaluate(() => window.emitSpeech('late words', true));
  await expect(note(page)).toHaveValue('My note: call the client tomorrow');
  await note(page).fill('Call the client tomorrow at 10.');
  const box = await page.locator('.aim-field-mic').boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('quick-capture-microphone.png') });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByLabel('Saved captures')).toHaveText('["Call the client tomorrow at 10."]');
});

test('task capture stops on Save and close ignores stale callbacks after reopening', async ({ page }) => {
  await page.getByRole('button', { name: 'Today’s Task' }).click();
  const input = page.getByPlaceholder('Enter high-priority action for today...');
  await page.getByRole('button', { name: /Speak into Enter high-priority/ }).click();
  await page.evaluate(() => window.emitSpeech('Finish the draft', true));
  await expect(input).toHaveValue('Finish the draft');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByLabel('Saved captures')).toHaveText('["Finish the draft"]');
  await expect.poll(() => page.evaluate(() => window.recognizers.at(-1).stops)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Open Quick Capture' }).click();
  await page.evaluate(() => window.emitSpeech('Old transcript', true));
  await expect(input).toHaveValue('');
  await page.getByRole('button', { name: /Speak into Enter high-priority/ }).click();
  // Close while actively listening, then verify it cannot update a hidden draft.
  await page.getByRole('button', { name: 'Close Quick Capture' }).click();
  await page.evaluate(() => window.emitSpeech('Hidden transcript', true));
  await page.getByRole('button', { name: 'Open Quick Capture' }).click();
  await expect(input).toHaveValue('');
});

test('field switching, typing, max length, numeric validation and disabled controls are safe', async ({ page }) => {
  await page.getByRole('button', { name: 'Close Quick Capture' }).click();
  const first = page.getByRole('textbox', { name: 'First field', exact: true });
  await page.getByRole('button', { name: 'Speak into First field' }).click();
  const oldIndex = await page.evaluate(() => window.recognizers.length - 1);
  await page.evaluate(() => window.emitSpeech('First draft', true));
  await expect(first).toHaveValue('First draft');
  await page.getByRole('button', { name: 'Speak into Second field' }).click();
  await expect(page.getByRole('button', { name: 'Speak into First field' })).toHaveAttribute('aria-pressed', 'false');
  await page.evaluate(i => window.emitSpeech('stale', true, i), oldIndex);
  await expect(first).toHaveValue('First draft');
  await page.evaluate(() => window.emitSpeech('A'.repeat(80), true));
  await expect(page.getByRole('textbox', { name: 'Second field', exact: true })).toHaveValue('A'.repeat(30));
  await page.getByRole('textbox', { name: 'Second field', exact: true }).fill('Edited');
  await page.evaluate(() => window.emitSpeech('Do not overwrite', true));
  await expect(page.getByRole('textbox', { name: 'Second field', exact: true })).toHaveValue('Edited');
  await page.getByRole('button', { name: 'Speak into Number' }).click();
  await page.evaluate(() => window.emitSpeech('nonsense', true));
  await expect(page.getByRole('spinbutton', { name: 'Number', exact: true })).toHaveValue('');
  await expect(page.getByRole('alert')).toContainText('digits');
  await page.evaluate(() => window.emitSpeech('1,250', true));
  await expect(page.getByRole('spinbutton', { name: 'Number', exact: true })).toHaveValue('1250');
  await expect(page.getByRole('button', { name: 'Speak into Read only' })).toBeDisabled();
});

test('permission failures show recovery and another tap retries', async ({ page }) => {
  await mic(page).click();
  await page.evaluate(() => window.recognizers.at(-1).onerror({ error: 'not-allowed' }));
  await expect(page.getByRole('alert')).toContainText('Allow microphone access');
  await expect(mic(page)).toHaveAttribute('aria-pressed', 'false');
  await mic(page).click();
  await page.evaluate(() => window.emitSpeech('Recovered', true));
  await expect(note(page)).toHaveValue('Recovered');
});

test('page hiding stops capture and late events cannot change the draft', async ({ page }) => {
  await mic(page).click();
  await page.evaluate(() => window.emitSpeech('Keep this draft', false));
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect(mic(page)).toHaveAttribute('aria-pressed', 'false');
  await page.evaluate(() => window.emitSpeech('Late hidden words', true));
  await expect(note(page)).toHaveValue('Keep this draft');
});

test('unsupported browser keeps microphone visible and typing available', async ({ page }) => {
  await page.addInitScript(() => { window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; });
  await page.reload(); await mic(page).click();
  await expect(page.getByRole('alert')).toContainText('Voice input is unavailable');
  await note(page).fill('Typed fallback');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByLabel('Saved captures')).toHaveText('["Typed fallback"]');
});

test('Android cumulative speech and overlapping restart results do not echo', async ({ page }) => {
  await mic(page).click();
  await page.evaluate(() => window.emitSpeech('right now I am testing', true));
  await page.evaluate(() => window.recognizers.at(-1).onend());
  await expect.poll(() => page.evaluate(() => window.recognizers.at(-1).starts)).toBe(2);
  await page.evaluate(() => window.emitSpeech('right now I am testing the microphone', false));
  await expect(note(page)).toHaveValue('right now I am testing the microphone');
  await page.evaluate(() => window.emitSpeech('right now I am testing the microphone', true));
  await expect(note(page)).toHaveValue('right now I am testing the microphone');
  await page.evaluate(() => window.recognizers.at(-1).onend());
  await expect.poll(() => page.evaluate(() => window.recognizers.at(-1).starts)).toBe(3);
  await page.evaluate(() => window.emitSpeech('the microphone works', true));
  await expect(note(page)).toHaveValue('right now I am testing the microphone works');
  await page.getByRole('button', { name: /Stop dictation for Capture/ }).click();
  await page.evaluate(() => window.emitSpeech('late repeated words', true));
  await expect(note(page)).toHaveValue('right now I am testing the microphone works');
});

async function localCapableBrowser(page, status) {
  await page.evaluate(initialState => {
    window.localMicInstances = [];
    window.localMicChecks = [];
    window.localMicInstalls = 0;
    window.localMicStatus = initialState;
    window.SpeechRecognition = class {
      processLocally = false;
      constructor() { window.localMicInstances.push(this); }
      static async available(options) { window.localMicChecks.push(options); return window.localMicStatus; }
      static async install() { window.localMicInstalls++; window.localMicStatus = 'available'; return true; }
      start() { this.onstart?.(); }
      stop() { this.onend?.(); }
      abort() { this.onerror?.({ error: 'aborted' }); }
    };
  }, status);
}

test('browser service failure switches to installed on-device dictation and preserves draft text', async ({ page }) => {
  await localCapableBrowser(page, 'available');
  await note(page).fill('My note:');
  await mic(page).click();
  await page.evaluate(() => {
    const online = window.localMicInstances.at(-1);
    const first = [{ transcript: 'call' }]; first.isFinal = true;
    online.onresult({ results: [first] });
    online.onerror({ error: 'network' });
    online.onend();
  });
  await expect.poll(() => page.evaluate(() => window.localMicInstances.at(-1)?.processLocally)).toBe(true);
  await page.evaluate(() => {
    const second = [{ transcript: 'tomorrow' }]; second.isFinal = true;
    window.localMicInstances.at(-1).onresult({ results: [second] });
  });
  await expect(note(page)).toHaveValue('My note: call tomorrow');
  expect(await page.evaluate(() => window.localMicChecks)).toEqual([{ langs: ['en-US'], processLocally: true }]);
  await page.getByRole('button', { name: /Stop dictation for Capture/ }).click();
  await expect(page.getByLabel('Saved captures')).toHaveText('[]');
});

test('language setup requires a new mic tap and denied permission does not trigger it', async ({ page }) => {
  await localCapableBrowser(page, 'downloadable');
  await mic(page).click();
  await page.evaluate(() => window.localMicInstances.at(-1).onerror({ error: 'not-allowed' }));
  await expect(page.getByRole('alert')).toContainText('Allow microphone access');
  expect(await page.evaluate(() => window.localMicChecks.length)).toBe(0);
  await mic(page).click();
  await page.evaluate(() => window.localMicInstances.at(-1).onerror({ error: 'service-not-allowed' }));
  await expect(page.getByRole('alert')).toContainText('Tap the mic again to set up');
  expect(await page.evaluate(() => window.localMicInstalls)).toBe(0);
  await mic(page).click();
  await expect(page.getByRole('alert')).toContainText('On-device dictation is ready');
  expect(await page.evaluate(() => window.localMicInstalls)).toBe(1);
  await mic(page).click();
  await expect.poll(() => page.evaluate(() => window.localMicInstances.at(-1)?.processLocally)).toBe(true);
  await page.evaluate(() => {
    const speech = [{ transcript: 'Recovered' }]; speech.isFinal = true;
    window.localMicInstances.at(-1).onresult({ results: [speech] });
  });
  await expect(note(page)).toHaveValue('Recovered');
});

test('a Chromium embed that blocks the microphone points to standalone AIM', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium exposes the tested effective document policy.');
  // An inert host page avoids letting the outer app's open dialog cover the iframe.
  await page.route('**/qa/blocked-mic-host.html', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><title>Test host</title><iframe title="Blocked AIM microphone" allow="microphone 'none'" src="/qa/dictation-harness/?embedded=1" style="width:100%;height:95vh;border:0"></iframe>`,
  }));
  await page.goto('/qa/blocked-mic-host.html');
  const frame = page.frameLocator('iframe[title="Blocked AIM microphone"]');
  await frame.getByRole('button', { name: /Speak into Capture/ }).click();
  await expect(frame.getByRole('alert')).toContainText('Open AIM directly in Chrome or Edge');
  await expect(frame.getByRole('button', { name: /Speak into Capture/ })).toHaveAttribute('aria-pressed', 'false');
  const starts = await frame.locator('body').evaluate(() => window.recognizers.reduce((sum, r) => sum + r.starts, 0));
  expect(starts).toBe(0);
});

test('silent active microphone recovers to single-phrase dictation and fills the same field', async ({page}, testInfo) => {
  await page.clock.install();
  await note(page).fill('Existing draft:');
  await mic(page).click();
  const first = await page.evaluate(() => window.recognizers.length - 1);
  await expect(page.getByRole('button',{name:/Stop dictation for Capture/})).toHaveAttribute('aria-pressed','true');
  await page.clock.runFor(10_250);
  await expect.poll(() => page.evaluate(() => window.recognizers.at(-1).continuous)).toBe(false);
  await page.evaluate(i => window.emitSpeech('stale old speech', true, i), first);
  await expect(note(page)).toHaveValue('Existing draft:');
  await page.evaluate(() => window.emitSpeech('review the project today', true));
  await expect(note(page)).toHaveValue('Existing draft: review the project today');
  await page.getByRole('button',{name:/Stop dictation for Capture/}).click();
  await expect(page.getByLabel('Saved captures')).toHaveText('[]');
  await page.screenshot({path:testInfo.outputPath('silent-mic-recovered.png')});
});
test('when no recognizer returns words AIM releases the mic, preserves text, and allows retry', async ({page}, testInfo) => {
  await page.clock.install();
  await note(page).fill('Keep my draft');
  await mic(page).click();
  await page.clock.runFor(20_500);
  await expect(page.getByRole('alert')).toContainText('No speech was transcribed');
  await expect(mic(page)).toHaveAttribute('aria-pressed','false');
  await expect(note(page)).toHaveValue('Keep my draft');
  await page.screenshot({path:testInfo.outputPath('silent-mic-recovery-message.png')});
  await mic(page).click();
  await page.evaluate(() => window.emitSpeech('and keep moving', true));
  await expect(note(page)).toHaveValue('Keep my draft and keep moving');
});
test('an installed on-device recognizer supplies words after two silent online modes', async ({page}) => {
  await localCapableBrowser(page,'available');
  await page.clock.install();
  await mic(page).click();
  await page.clock.runFor(20_500);
  await expect.poll(() => page.evaluate(() => window.localMicInstances.at(-1)?.processLocally)).toBe(true);
  await page.evaluate(() => {
    const result = [{transcript:'on-device words'}]; result.isFinal = true;
    window.localMicInstances.at(-1).onresult({results:[result]});
  });
  await expect(note(page)).toHaveValue('on-device words');
  expect(await page.evaluate(() => window.localMicInstalls)).toBe(0);
  await page.getByRole('button',{name:/Stop dictation for Capture/}).click();
});

test('Quick Capture accepts the final phrase delivered after tapping Stop, then rejects late speech', async ({page}) => {
  await note(page).fill('My note:');
  await mic(page).click();
  await page.evaluate(() => {
    const recognizer = window.recognizers.at(-1);
    recognizer.stop = function() { this.stops++; }; // asynchronous Safari final result
  });
  await page.getByRole('button', {name:/Stop dictation for Capture/}).click();
  await page.evaluate(() => {
    window.emitSpeech('final words after stop', true);
    window.recognizers.at(-1).onend();
  });
  await expect(note(page)).toHaveValue('My note: final words after stop');
  await expect(mic(page)).toHaveAttribute('aria-pressed','false');
  await page.evaluate(() => window.emitSpeech('stale words', true));
  await expect(note(page)).toHaveValue('My note: final words after stop');
  await expect(page.getByLabel('Saved captures')).toHaveText('[]');
});
