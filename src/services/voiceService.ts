import { authenticatedFetch } from './authenticatedFetch';
import {
  VoiceState,
  SpeakerState,
  VoicePreference,
  VoiceProfile,
  GenderPresentation,
  AIMAccentStyle,
  USAccentStyle,
  CentralVoiceConfig,
  GreetingSessionState,
} from '../types';
import {
  VOICE_PROFILES,
  DEFAULT_VOICE_PROFILE_ID,
  PREVIEW_SENTENCE,
  getVoiceProfile,
  getProfileIdForSelection,
  getCentralVoiceConfig,
  normalizeAccentKey,
} from './voiceProfiles';

export type {
  VoiceState,
  SpeakerState,
  VoicePreference,
  VoiceProfile,
  GenderPresentation,
  AIMAccentStyle,
  USAccentStyle,
  CentralVoiceConfig,
  GreetingSessionState,
};

export interface SpeakOptions {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: any) => void;
  onPause?: () => void;
  onResume?: () => void;
  onStateChange?: (state: SpeakerState) => void;
  rate?: number;
  pitch?: number;
  voiceName?: string;
  profileId?: string;
  gender?: GenderPresentation;
  accentStyle?: AIMAccentStyle;
  emotion?: 'casual' | 'motivational' | 'planning' | 'reflective' | 'excited' | 'serious';
  formatForSpeech?: boolean;
}

const VOICE_PREFS_KEY = 'aim_voice_preferences';
const CENTRAL_VOICE_CONFIG_KEY = 'aim_central_voice_config';
const GREETING_SESSION_KEY = 'aim_greeting_session_state';

// In-memory client-side audio cache for instantaneous replay/preview
const clientAudioCache = new Map<string, { audioUrl: string; spokenText: string; timestamp: number; expiry: ReturnType<typeof setTimeout> }>();
const MAX_CLIENT_CACHE = 50;
let voiceQuotaRetryAt = 0;
const voiceQuotaMessage = 'Natural voice has reached its usage limit. You can keep reading your replies and try Listen again later.';
class NaturalVoiceQuotaError extends Error {
  constructor() { super(voiceQuotaMessage); this.name = 'NaturalVoiceQuotaError'; }
}

let microphoneOwner: VoiceEngine | null = null;
// Only prefer local recognition after the browser's online recognizer fails.
// Keep this in memory; it is a capability hint, not a saved user preference.
let preferLocalDictation = false;
const DICTATION_LANGUAGE = 'en-US';
const localDictationOptions = { langs: [DICTATION_LANGUAGE], processLocally: true };
const recognitionServiceErrors = new Set(['service-not-allowed', 'language-not-supported', 'network']);
const recognitionStartTimeout = 20_000;
const firstTranscriptTimeout = 10_000;
function noTranscriptHelp() {
  const recovery = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)
    ? 'Click the text field and press Windows + H to dictate, or type.'
    : 'Use your keyboard’s microphone to dictate, or type.';
  return 'No speech was transcribed. Check your microphone and try again. ' + recovery;
}
function needsSinglePhraseDictation() {
  if (typeof navigator === 'undefined') return false;
  const agent = navigator.userAgent;
  // Safari (including iPadOS desktop UA) can deliver no interim words in continuous mode.
  return /iPhone|iPad|iPod/i.test(agent) ||
    (/Macintosh/i.test(agent) && navigator.maxTouchPoints > 1) ||
    (/Safari/i.test(agent) && !/Chrome|Chromium|Edg|OPR|Android/i.test(agent));
}
function dictationServiceHelp() {
  return typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)
    ? 'The browser speech service is unavailable. Click a text field and press Windows + H to dictate, or type.'
    : 'The browser speech service is unavailable. Try your keyboard’s microphone, or type.';
}
function microphoneBlockedByEmbedding(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined' || window.top === window) return false;
  // Chromium exposes the effective frame policy. Do not assume every embed is blocked.
  const page = document as Document & {
    permissionsPolicy?: { allowsFeature(name: string): boolean };
    featurePolicy?: { allowsFeature(name: string): boolean };
  };
  try { return (page.permissionsPolicy ?? page.featurePolicy)?.allowsFeature('microphone') === false; }
  catch { return false; }
}
let speakerOwner: VoiceEngine | null = null;

function clearClientVoiceCache(): void {
  for (const entry of clientAudioCache.values()) {
    clearTimeout(entry.expiry);
    URL.revokeObjectURL(entry.audioUrl);
  }
  clientAudioCache.clear();
}

// Clear playback, pending requests and text/audio retained by the previous account.
export function resetVoiceSession(): void {
  const owners = new Set([microphoneOwner, speakerOwner]);
  for (const owner of owners) owner?.clearSession();
  microphoneOwner = null;
  speakerOwner = null;
  clearClientVoiceCache();
}

export class VoiceEngine {
  private recognition: any = null;
  private onRecognitionError: ((message: string) => void) | null = null;
  private keepListening = false;
  private recognitionRestartTimer: ReturnType<typeof setTimeout> | null = null;
  private recognitionFinalText = '';
  private currentRecognitionSessionText = '';
  private recognitionStateCallback: ((listening: boolean) => void) | null = null;
  private voiceState: VoiceState = 'idle';
  private speakerState: SpeakerState = 'ready';

  private onResultCallback: ((text: string) => void) | null = null;
  private onVoiceStateChange: ((state: VoiceState) => void) | null = null;
  private onSpeakerStateChange: ((state: SpeakerState) => void) | null = null;
  private onErrorNotification: ((message: string, canRetry: boolean) => void) | null = null;

  // Active Audio Playback
  private currentAudioElement: HTMLAudioElement | null = null;
  private currentBlobUrl: string | null = null;
  private currentText = '';
  private currentSpokenText = '';
  private activeOptions: SpeakOptions | null = null;
  private isPausedInternally = false;
  private activeAbortController: AbortController | null = null;

  // Central User Voice Preference (persisted across sessions and refreshed)
  private userPrefs: VoicePreference = {
    gender: VOICE_PROFILES[DEFAULT_VOICE_PROFILE_ID].genderPresentation,
    accentStyle: VOICE_PROFILES[DEFAULT_VOICE_PROFILE_ID].accentStyle,
    voiceProfileId: DEFAULT_VOICE_PROFILE_ID,
    voiceName: VOICE_PROFILES[DEFAULT_VOICE_PROFILE_ID].geminiVoiceName,
    rate: VOICE_PROFILES[DEFAULT_VOICE_PROFILE_ID].speakingRate,
    pitch: VOICE_PROFILES[DEFAULT_VOICE_PROFILE_ID].pitch,
    isMuted: false,
  };

  constructor() {
    this.loadPreferences();
    if (typeof window !== 'undefined') {
      this.recognitionClass = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      this.recognition = this.createRecognizer(false);
    }
  }

  private recognitionClass: any = null;
  private attempt = 0;
  private localTried = false;
  private recovering = false;
  private recognitionWatchdog: ReturnType<typeof setTimeout> | null = null;
  private singlePhraseTried = false;
  private emptyEnds = 0;
  private receivedTranscript = false;
  private finishingDictation = false;
  private finishTimer: ReturnType<typeof setTimeout> | null = null;

  private clearRecognitionWatchdog() {
    if (this.recognitionWatchdog !== null) clearTimeout(this.recognitionWatchdog);
    this.recognitionWatchdog = null;
  }

  private watchRecognition(delay: number, onTimeout: () => void) {
    this.clearRecognitionWatchdog();
    const attempt = this.attempt;
    this.recognitionWatchdog = setTimeout(() => {
      this.recognitionWatchdog = null;
      if (this.keepListening && microphoneOwner === this && this.attempt === attempt) onTimeout();
    }, delay);
  }

  private beginRecognition(recognition: any) {
    // Some browser engines never emit either a start, result or error. Do not
    // leave the mic lit indefinitely and never send the audio to a new service.
    if (!this.receivedTranscript) this.watchRecognition(recognitionStartTimeout, () => this.recoverEmptyRecognition());
    try { recognition.start(); }
    catch { this.finishRecognitionError('The browser could not start your microphone. Check the site microphone permission or try again.'); }
  }

  private retireRecognizer(recognition: any) {
    try {
      if (typeof recognition?.abort === 'function') recognition.abort();
      else recognition?.stop();
    } catch { /* It may already have ended. */ }
  }

  private recoverEmptyRecognition() {
    if (!this.keepListening || this.recovering || this.receivedTranscript) return;
    this.clearRecognitionWatchdog();
    clearTimeout(this.recognitionRestartTimer ?? undefined);
    if (!this.singlePhraseTried && !this.localTried) {
      this.singlePhraseTried = true;
      const previous = this.recognition;
      const alternative = this.createRecognizer(false, false);
      if (alternative) {
        this.recognition = alternative; // Invalidate late callbacks before stopping the old stream.
        this.emptyEnds = 0;
        this.retireRecognizer(previous);
        this.recognitionRestartTimer = setTimeout(() => {
          if (this.keepListening && this.recognition === alternative && microphoneOwner === this) this.beginRecognition(alternative);
        }, 250);
        return;
      }
    }
    // Use the existing on-device Web Speech path only when available. Explicit
    // mic denial never enters this path. No recorder, uploads or paid service.
    if (!this.localTried) void this.tryLocalRecognition(false, noTranscriptHelp());
    else this.finishRecognitionError(noTranscriptHelp());
  }

  private createRecognizer(local: boolean, continuous = !needsSinglePhraseDictation()) {
    if (!this.recognitionClass) return null;
    let recognition: any;
    try {
      recognition = new this.recognitionClass();
      if (local) recognition.processLocally = true;
      recognition.continuous = continuous;
      recognition.interimResults = true;
      recognition.lang = DICTATION_LANGUAGE;
    } catch {
      return null;
    }
    const isCurrent = () => this.keepListening && microphoneOwner === this && this.recognition === recognition;
    recognition.onstart = () => {
      if (!isCurrent() || this.recovering || this.finishingDictation) return;
      this.setVoiceState('listening');
      if (!this.receivedTranscript) this.watchRecognition(firstTranscriptTimeout, () => this.recoverEmptyRecognition());
    };
    recognition.onresult = (event: any) => {
      if (!isCurrent() || this.recovering) return;
      // Results are a snapshot. Merge overlapping hypotheses from Android.
      let sessionText = '';
      for (let i = 0; i < (event.results?.length ?? 0); i++) {
        sessionText = this.appendRecognitionText(sessionText, event.results[i]?.[0]?.transcript || '');
      }
      this.currentRecognitionSessionText = sessionText;
      const transcript = this.appendRecognitionText(this.recognitionFinalText, sessionText);
      if (sessionText) {
        this.receivedTranscript = true;
        this.emptyEnds = 0;
        this.clearRecognitionWatchdog();
      }
      if (transcript) this.onResultCallback?.(transcript);
      if (!this.finishingDictation) this.setVoiceState('listening');
    };
    recognition.onend = () => {
      if (!isCurrent() || this.recovering) return;
      if (this.finishingDictation) {
        if (!this.receivedTranscript) this.onRecognitionError?.(noTranscriptHelp());
        this.stopListening(); return;
      }
      this.clearRecognitionWatchdog();
      if (!this.receivedTranscript && ++this.emptyEnds >= 2) {
        this.recoverEmptyRecognition();
        return;
      }
      this.preserveRecognitionText();
      clearTimeout(this.recognitionRestartTimer ?? undefined);
      this.recognitionRestartTimer = setTimeout(() => {
        if (!isCurrent() || this.recovering) return;
        this.beginRecognition(recognition);
      }, 250);
    };
    recognition.onnomatch = () => {
      if (isCurrent() && !this.recovering && !this.finishingDictation && !this.receivedTranscript) this.recoverEmptyRecognition();
    };
    recognition.onerror = (event: { error: string }) => {
      if (!isCurrent() || this.recovering) return;
      const error = event.error;
      if (this.finishingDictation) {
        if (!this.receivedTranscript) this.finishRecognitionError(noTranscriptHelp());
        else this.stopListening();
        return;
      }
      if (!local && recognitionServiceErrors.has(error)) {
        void this.tryLocalRecognition(false);
      } else if (error === 'not-allowed') {
        this.finishRecognitionError('Allow microphone access for this AIM site in your browser and Windows or device settings, then try again.');
      } else if (error === 'audio-capture') {
        this.finishRecognitionError('The browser could not open your microphone. Check the selected input device and microphone access, then try again.');
      } else if (recognitionServiceErrors.has(error)) {
        preferLocalDictation = false;
        this.finishRecognitionError(dictationServiceHelp());
        this.recognition = this.createRecognizer(false);
      } else if (error === 'no-speech') {
        if (!this.receivedTranscript) this.recoverEmptyRecognition();
        // A pause after real text is handled by onend and keeps the draft.
      } else if (error === 'aborted') {
        this.finishRecognitionError('The browser stopped dictation. Tap the microphone to try again.');
      } else {
        this.finishRecognitionError(noTranscriptHelp());
      }
    };
    return recognition;
  }

  private preserveRecognitionText() {
    this.recognitionFinalText = this.appendRecognitionText(this.recognitionFinalText, this.currentRecognitionSessionText);
    this.currentRecognitionSessionText = '';
  }

  private finishRecognitionError(message: string) {
    // Invalidate pending availability checks before stopping. Tell the
    // consumer about the failure before resetting its per-field attempt.
    this.onRecognitionError?.(message);
    this.stopListening();
    this.setVoiceState('error');
  }

  private async tryLocalRecognition(allowInstall: boolean, unavailableMessage = dictationServiceHelp()) {
    const api = this.recognitionClass;
    if (this.localTried || typeof api?.available !== 'function' ||
      !this.recognition || !('processLocally' in this.recognition)) {
      preferLocalDictation = false;
      this.finishRecognitionError(unavailableMessage);
      return;
    }
    this.localTried = true;
    this.recovering = true;
    this.retireRecognizer(this.recognition);
    this.clearRecognitionWatchdog();
    clearTimeout(this.recognitionRestartTimer ?? undefined);
    this.watchRecognition(recognitionStartTimeout, () => this.finishRecognitionError(unavailableMessage));
    const attempt = this.attempt;
    const current = () => this.keepListening && this.attempt === attempt && microphoneOwner === this;
    let status: string;
    try { status = await api.available(localDictationOptions); }
    catch { status = 'unavailable'; }
    if (!current()) return;
    if ((status === 'downloadable' || status === 'downloading') && typeof api.install === 'function') {
      preferLocalDictation = true;
      if (!allowInstall) {
        this.finishRecognitionError('The browser speech service is unavailable. Tap the mic again to set up on-device English dictation.');
        return;
      }
      this.watchRecognition(60_000, () => this.finishRecognitionError('On-device dictation setup did not finish. Try again or use your keyboard’s microphone.'));
      let installed = false;
      try { installed = await api.install(localDictationOptions); }
      catch { /* The browser may block the language download. */ }
      if (!current()) return;
      preferLocalDictation = installed;
      this.finishRecognitionError(installed ? 'On-device dictation is ready. Tap the mic to speak.' : dictationServiceHelp());
      return;
    }
    if (status !== 'available') {
      preferLocalDictation = false;
      this.finishRecognitionError(unavailableMessage);
      return;
    }
    this.preserveRecognitionText();
    const localRecognizer = this.createRecognizer(true, false);
    if (!localRecognizer) {
      preferLocalDictation = false;
      this.finishRecognitionError(unavailableMessage);
      return;
    }
    this.recognition = localRecognizer;
    this.recovering = false;
    preferLocalDictation = true;
    this.emptyEnds = 0;
    this.clearRecognitionWatchdog();
    this.beginRecognition(localRecognizer);
  }

  // Android may replay the previous phrase when speech recognition restarts.
  // Remove only the overlapping boundary, not repeated words elsewhere.
  private appendRecognitionText(previous: string, incoming: string): string {
    const left = previous.trim(), right = incoming.trim();
    if (!left) return right;
    if (!right) return left;
    const a = left.split(/\s+/), b = right.split(/\s+/);
    const normalize = (word: string) => word.toLowerCase().replace(/[’‘]/g, "'")
      .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    let overlap = 0;
    for (let n = Math.min(a.length, b.length); n > 0; n--) {
      if (a.slice(-n).map(normalize).join(' ') === b.slice(0, n).map(normalize).join(' ')) { overlap = n; break; }
    }
    return [left, ...b.slice(overlap)].join(' ').trim();
  }

  private loadPreferences(): void {
    try {
      const raw = localStorage.getItem(VOICE_PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const gender: GenderPresentation =
          parsed.gender === 'feminine' ? 'feminine' : 'masculine';
        const accentStyle = normalizeAccentKey(parsed.accentStyle);
        const profileId =
          parsed.voiceProfileId || getProfileIdForSelection(gender, accentStyle);
        const profile = getVoiceProfile(profileId);

        this.userPrefs = {
          gender: profile.genderPresentation,
          accentStyle: profile.accentStyle,
          voiceProfileId: profile.id,
          voiceName: profile.geminiVoiceName,
          rate: typeof parsed.rate === 'number' ? parsed.rate : profile.speakingRate,
          pitch: typeof parsed.pitch === 'number' ? parsed.pitch : profile.pitch,
          isMuted: Boolean(parsed.isMuted),
        };
      } else {
        const defaultProfile = getVoiceProfile(DEFAULT_VOICE_PROFILE_ID);
        this.userPrefs = {
          gender: defaultProfile.genderPresentation,
          accentStyle: defaultProfile.accentStyle,
          voiceProfileId: defaultProfile.id,
          voiceName: defaultProfile.geminiVoiceName,
          rate: defaultProfile.speakingRate,
          pitch: defaultProfile.pitch,
          isMuted: false,
        };
      }
    } catch {
      // Default
    }
  }

  private savePreferences(): void {
    try {
      localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(this.userPrefs));
      const centralConfig = this.getCentralConfig();
      localStorage.setItem(CENTRAL_VOICE_CONFIG_KEY, JSON.stringify(centralConfig));
    } catch {
      // Non-blocking
    }
  }

  public getPreferences(): VoicePreference {
    return { ...this.userPrefs };
  }

  public getActiveProfile(): VoiceProfile {
    return getVoiceProfile(this.userPrefs.voiceProfileId);
  }

  public getCentralConfig(): CentralVoiceConfig {
    return getCentralVoiceConfig(this.userPrefs.voiceProfileId);
  }

  public setPreferences(prefs: Partial<VoicePreference>): void {
    const updated = { ...this.userPrefs, ...prefs };

    if (prefs.gender || prefs.accentStyle || prefs.voiceProfileId) {
      const gender = (prefs.gender || updated.gender || 'masculine') as GenderPresentation;
      const accentStyle = normalizeAccentKey(prefs.accentStyle || updated.accentStyle);
      const targetProfileId =
        prefs.voiceProfileId || getProfileIdForSelection(gender, accentStyle);
      const profile = getVoiceProfile(targetProfileId);

      updated.voiceProfileId = profile.id;
      updated.gender = profile.genderPresentation;
      updated.accentStyle = profile.accentStyle;
      updated.voiceName = profile.geminiVoiceName;

      if (prefs.rate === undefined) {
        updated.rate = profile.speakingRate;
      }
      if (prefs.pitch === undefined) {
        updated.pitch = profile.pitch;
      }
    }

    this.userPrefs = updated;
    this.savePreferences();

    // Invalidate client audio cache so new voice selections generate fresh audio
    clearClientVoiceCache();
  }

  public setVoiceProfile(profileId: string): void {
    const profile = getVoiceProfile(profileId);
    this.setPreferences({
      gender: profile.genderPresentation,
      accentStyle: profile.accentStyle,
      voiceProfileId: profile.id,
      voiceName: profile.geminiVoiceName,
      rate: profile.speakingRate,
      pitch: profile.pitch,
    });
  }

  public setSelection(gender: GenderPresentation, accentStyle: USAccentStyle): void {
    const profileId = getProfileIdForSelection(gender, accentStyle);
    this.setVoiceProfile(profileId);
  }

  public setVoiceStateListener(cb: ((state: VoiceState) => void) | null): void {
    this.onVoiceStateChange = cb;
  }

  public setSpeakerStateListener(cb: ((state: SpeakerState) => void) | null): void {
    this.onSpeakerStateChange = cb;
  }

  public setErrorNotificationListener(cb: ((message: string, canRetry: boolean) => void) | null): void {
    this.onErrorNotification = cb;
  }

  private setVoiceState(state: VoiceState): void {
    this.voiceState = state;
    if (this.onVoiceStateChange) {
      this.onVoiceStateChange(state);
    }
  }

  private setSpeakerState(state: SpeakerState): void {
    this.speakerState = state;
    if (this.onSpeakerStateChange) {
      this.onSpeakerStateChange(state);
    }
    if (this.activeOptions?.onStateChange) {
      this.activeOptions.onStateChange(state);
    }
  }

  /**
   * Pre-formats raw text into calm, natural human conversational phrasing
   */
  public formatSpokenResponse(rawText: string): string {
    if (!rawText) return '';

    let text = rawText;

    // 1. Remove markdown symbols, headers, code blocks, bullet points, asterisks, URLs
    text = text.replace(/```[\s\S]*?```/g, ''); // code blocks
    text = text.replace(/`([^`]+)`/g, '$1'); // inline code
    text = text.replace(/^#{1,6}\s+/gm, ''); // markdown headers
    text = text.replace(/^\s*[-*+]\s+/gm, ''); // list bullets
    text = text.replace(/^\s*\d+\.\s+/gm, ''); // numbered lists
    text = text.replace(/\*\*(.*?)\*\*/g, '$1'); // bold
    text = text.replace(/\*(.*?)\*/g, '$1'); // italic
    text = text.replace(/~~(.*?)~~/g, '$1'); // strikethrough
    text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'); // links
    text = text.replace(/https?:\/\/\S+/g, ''); // naked URLs
    text = text.replace(/[•●■◆▶►★☆]/g, ''); // special bullet symbols
    text = text.replace(/[\u{1F300}-\u{1F9FF}]/gu, ''); // emojis

    // 2. Expand common written acronyms & abbreviations
    const expansions: [RegExp, string][] = [
      [/\bapprox\.?\b/gi, 'about'],
      [/\be\.g\.?,?\b/gi, 'for example'],
      [/\bi\.e\.?,?\b/gi, 'that is'],
      [/\betc\.?\b/gi, 'and so on'],
      [/\bvs\.?\b/gi, 'versus'],
      [/\bw\/\b/gi, 'with'],
      [/\bw\/o\b/gi, 'without'],
      [/\bmin\b/gi, 'minutes'],
      [/\bmins\b/gi, 'minutes'],
      [/\bhr\b/gi, 'hour'],
      [/\bhrs\b/gi, 'hours'],
      [/\bsec\b/gi, 'seconds'],
      [/\bsecs\b/gi, 'seconds'],
      [/\bdept\.?\b/gi, 'department'],
      [/\bappt\.?\b/gi, 'appointment'],
      [/\bcal\b/gi, 'calendar'],
      [/\bdoc\b/gi, 'document'],
      [/\bdocs\b/gi, 'documents'],
      [/\binfo\b/gi, 'information'],
      [/\bDM\b/g, 'direct message'],
      [/\bDMs\b/g, 'direct messages'],
      [/\b(\d+)k\b/gi, '$1 thousand'],
      [/\$(\d+(?:,\d{3})*(?:\.\d+)?)/g, '$1 dollars'],
    ];

    for (const [regex, replacement] of expansions) {
      text = text.replace(regex, replacement);
    }

    // 3. Relaxed conversational contractions
    const contractions: [RegExp, string][] = [
      [/\bdo not\b/gi, "don't"],
      [/\bcannot\b/gi, "can't"],
      [/\bwill not\b/gi, "won't"],
      [/\bshould not\b/gi, "shouldn't"],
      [/\bcould not\b/gi, "couldn't"],
      [/\bwould not\b/gi, "wouldn't"],
      [/\bhave not\b/gi, "haven't"],
      [/\bhas not\b/gi, "hasn't"],
      [/\byou will\b/gi, "you'll"],
      [/\bwe will\b/gi, "we'll"],
      [/\bthey will\b/gi, "they'll"],
      [/\bi will\b/gi, "I'll"],
      [/\bi am\b/gi, "I'm"],
      [/\byou are\b/gi, "you're"],
      [/\bwe are\b/gi, "we're"],
      [/\bthey are\b/gi, "they're"],
      [/\bit is\b/gi, "it's"],
      [/\bthat is\b/gi, "that's"],
      [/\bwhat is\b/gi, "what's"],
      [/\bthere is\b/gi, "there's"],
      [/\bwhere is\b/gi, "where's"],
      [/\bhow is\b/gi, "how's"],
    ];

    for (const [regex, replacement] of contractions) {
      text = text.replace(regex, replacement);
    }

    // Clean whitespace & punctuation
    text = text.replace(/\s+/g, ' ');
    text = text.replace(/\s+([,.:;?!])/g, '$1');
    text = text.replace(/([.!?])\s*([.!?])+/g, '$1');
    text = text.trim();

    return text;
  }

  /**
   * Primary Production Text-to-Speech Execution:
   * Uses the configured Gemini neural TTS models via server-side endpoint /api/aim/voice/speak.
   * Stops previous audio, never repeats user transcript, handles errors explicitly without silent robotic fallback.
   */
  public async speak(
    text: string,
    options?: SpeakOptions | (() => void)
  ): Promise<void> {
    const normalizedOptions: SpeakOptions | null =
      typeof options === 'function' ? { onEnd: options } : options || null;

    if (this.userPrefs.isMuted) {
      this.setSpeakerState('ready');
      if (normalizedOptions?.onEnd) normalizedOptions.onEnd();
      return;
    }

    // 1. Stop any currently active speech / audio playback cleanly
    speakerOwner?.stopSpeaking(false);
    this.stopSpeaking(false);
    speakerOwner = this;

    const formattedText =
      normalizedOptions?.formatForSpeech !== false
        ? this.formatSpokenResponse(text)
        : text;

    if (!formattedText || !formattedText.trim()) {
      this.setSpeakerState('ready');
      if (normalizedOptions?.onEnd) normalizedOptions.onEnd();
      return;
    }

    this.currentText = text;
    this.currentSpokenText = formattedText;
    this.activeOptions = normalizedOptions;
    this.isPausedInternally = false;

    const profile = normalizedOptions?.profileId
      ? getVoiceProfile(normalizedOptions.profileId)
      : this.getActiveProfile();

    const gender = normalizedOptions?.gender || profile.genderPresentation;
    const accentStyle = normalizedOptions?.accentStyle || profile.accentStyle;
    const emotion = normalizedOptions?.emotion || 'casual';
    const speakingRate = normalizedOptions?.rate ?? (normalizedOptions?.profileId ? profile.speakingRate : this.userPrefs.rate);
    const pitch = normalizedOptions?.pitch ?? (normalizedOptions?.profileId ? profile.pitch : this.userPrefs.pitch);

    // Check client audio cache for instant replay of identical snippet
    const cacheKey = JSON.stringify({ text: formattedText, profileId: profile.id, gender, accentStyle, emotion, speakingRate, pitch });
    const cached = clientAudioCache.get(cacheKey);

    if (cached) {
      this.playAudioUrl(cached.audioUrl, normalizedOptions);
      return;
    }

    // Prepare abort controller for server fetch
    this.activeAbortController = new AbortController();
    const signal = this.activeAbortController.signal;

    try {
      // Cached speech above remains playable even while new generation is throttled.
      if (Date.now() < voiceQuotaRetryAt) throw new NaturalVoiceQuotaError();
      this.setVoiceState('speaking');
      this.setSpeakerState('speaking');
      if (normalizedOptions?.onStart) normalizedOptions.onStart();

      // Gemini TTS can intermittently return a transient server error.
      // Retry once without changing the user's selected natural voice.
      let response: Response | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        response = await authenticatedFetch('/api/aim/voice/speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: formattedText,
            voiceProfileId: profile.id,
            gender,
            accentStyle,
            emotion,
            speakingRate,
            pitch,
            formatForSpeech: false,
          }),
          signal,
        });
        if (signal.aborted) return;
        if (response.ok || response.status < 500 || attempt === 1) break;
        await new Promise<void>((resolve) => setTimeout(resolve, 600));
        if (signal.aborted) return;
      }
      if (!response) throw new Error('No voice response');

      if (signal.aborted) return;
      if (response.status === 429) {
        // Honor the server's bounded model-level cooldown. Do not generate again
        // just because another component or user tap requests fresh speech.
        const retryHeader = response.headers.get('Retry-After');
        const seconds = retryHeader !== null ? Number(retryHeader) : NaN;
        if (Number.isFinite(seconds) && seconds > 0) {
          voiceQuotaRetryAt = Math.max(voiceQuotaRetryAt, Date.now() + Math.min(86_400, Math.ceil(seconds)) * 1000);
        }
        throw new NaturalVoiceQuotaError();
      }
      if (!response.ok) {
        throw new Error('Natural voice is temporarily unavailable. Your written response is still available. Please try again.');
      }

      const data = await response.json();
      if (signal.aborted) return;

      if (data?.provider === 'gemini-tts' && data.audioBase64 && data.mimeType?.startsWith('audio/')) {
        // Convert base64 audio into playable Blob URL
        const byteCharacters = atob(data.audioBase64);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], { type: data.mimeType || 'audio/wav' });
        const audioUrl = URL.createObjectURL(blob);

        // Cache audio snippet for snappy playback
        if (clientAudioCache.size >= MAX_CLIENT_CACHE) {
          const oldestKey = clientAudioCache.keys().next().value;
          if (oldestKey) {
            clearTimeout(clientAudioCache.get(oldestKey)!.expiry);
            URL.revokeObjectURL(clientAudioCache.get(oldestKey)!.audioUrl);
            clientAudioCache.delete(oldestKey);
          }
        }
        const expiry = setTimeout(() => {
          if (clientAudioCache.get(cacheKey)?.audioUrl === audioUrl) {
            URL.revokeObjectURL(audioUrl);
            clientAudioCache.delete(cacheKey);
          }
        }, 5 * 60_000);
        clientAudioCache.set(cacheKey, {
          audioUrl,
          spokenText: formattedText,
          timestamp: Date.now(),
          expiry,
        });

        // Play synthesized natural audio
        this.playAudioUrl(audioUrl, normalizedOptions);
        return;
      }

      throw new Error('Natural voice is temporarily unavailable. Your written response is still available. Please try again.');
    } catch (err: any) {
      if (signal.aborted || err?.name === 'AbortError') return;
      // Never replace the selected warm neural voice with a robotic device voice.
      this.setSpeakerState('error');
      this.setVoiceState('idle');
      this.onErrorNotification?.(err instanceof NaturalVoiceQuotaError ? voiceQuotaMessage : 'My natural voice is temporarily unavailable. You can still read my reply and retry the speaker.', true);
      normalizedOptions?.onError?.(err);
      normalizedOptions?.onEnd?.();
    }
  }

  /**
   * Plays an audio URL using HTML5 Audio with precise lifecycle state callbacks
   */
  private playAudioUrl(audioUrl: string, options: SpeakOptions | null): void {
    if (this.currentAudioElement) {
      this.currentAudioElement.pause();
      this.currentAudioElement.removeAttribute('src');
      this.currentAudioElement = null;
    }
    this.currentBlobUrl = audioUrl;

    const audio = new Audio(audioUrl);
    this.currentAudioElement = audio;

    audio.onplay = () => {
      console.info('[VoiceEngine] Natural audio playback started');
      this.setSpeakerState('playing');
      this.setVoiceState('speaking');
    };

    audio.onpause = () => {
      if (this.isPausedInternally) {
        this.setSpeakerState('paused');
      }
    };

    audio.onended = () => {
      this.setSpeakerState('finished');
      this.setVoiceState('idle');
      this.currentAudioElement = null;
      if (options?.onEnd) options.onEnd();
    };

    audio.onerror = (e) => {
      console.warn('[VoiceEngine] Audio playback notification:', e);
      this.setSpeakerState('ready');
      this.setVoiceState('idle');
      this.currentAudioElement = null;
      this.setSpeakerState('error');
      this.onErrorNotification?.('My natural voice could not play. Please retry the speaker.', true);
      options?.onError?.(new Error('Natural audio playback failed.'));
      options?.onEnd?.();
    };

    audio.play().catch((err) => {
      // Browsers often block autoplay without user gesture (NotAllowedError)
      this.setSpeakerState('ready');
      this.setVoiceState('idle');
      if (err?.name !== 'NotAllowedError') {
        console.warn('[VoiceEngine] Audio play notice:', err?.message || err);
      }
      if (err?.name === 'NotAllowedError') {
        this.onErrorNotification?.('Your browser blocked audio playback. Tap the orb again to allow sound.', true);
        options?.onError?.(err);
      } else {
        this.setSpeakerState('error');
        this.onErrorNotification?.('My natural voice could not play. Please retry the speaker.', true);
        options?.onError?.(err);
        options?.onEnd?.();
      }
    });
  }

  /**
   * Dedicated Live Voice Preview for any Voice Profile using standardized benchmark sentence
   * Uses exact sentence: "Good day. Let’s see where we are today, and choose the next move together."
   */
  public previewVoice(
    profileId: string,
    customSentence?: string,
    callbacks?: { onStart?: () => void; onEnd?: () => void; onError?: (err: any) => void }
  ): void {
    const text = customSentence || PREVIEW_SENTENCE;
    const profile = getVoiceProfile(profileId);

    // Stop and clear previous audio before starting preview
    this.stopSpeaking(true);

    this.speak(text, {
      profileId: profile.id,
      gender: profile.genderPresentation,
      accentStyle: profile.accentStyle,
      rate: profile.speakingRate,
      pitch: profile.pitch,
      emotion: 'casual',
      formatForSpeech: false,
      onStart: callbacks?.onStart,
      onEnd: callbacks?.onEnd,
      onError: callbacks?.onError,
    });
  }

  public pause(): void {
    this.isPausedInternally = true;
    if (this.currentAudioElement && !this.currentAudioElement.paused) {
      this.currentAudioElement.pause();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
    }
    this.setSpeakerState('paused');
    if (this.activeOptions?.onPause) this.activeOptions.onPause();
  }

  public resume(): void {
    this.isPausedInternally = false;
    if (this.currentAudioElement && this.currentAudioElement.paused) {
      this.currentAudioElement.play().catch((e) => console.warn('[VoiceEngine] Resume audio error:', e));
      this.setSpeakerState('playing');
      this.setVoiceState('speaking');
      if (this.activeOptions?.onResume) this.activeOptions.onResume();
    } else if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      this.setSpeakerState('playing');
      this.setVoiceState('speaking');
      if (this.activeOptions?.onResume) this.activeOptions.onResume();
    }
  }

  public clearSession(): void {
    this.stopListening();
    this.stopSpeaking();
    this.currentText = '';
    this.currentSpokenText = '';
    this.activeOptions = null;
    this.recognitionFinalText = '';
    this.currentRecognitionSessionText = '';
    this.onResultCallback = null;
    this.onRecognitionError = null;
    this.recognitionStateCallback = null;
  }

  public replay(overrideText?: string): void {
    const textToPlay = overrideText || this.currentText;
    if (textToPlay) {
      this.speak(textToPlay, this.activeOptions || undefined);
    }
  }

  public stopSpeaking(resetState = true): void {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }

    if (this.currentAudioElement) {
      this.currentAudioElement.pause();
      this.currentAudioElement.currentTime = 0;
      this.currentAudioElement.removeAttribute('src');
      this.currentAudioElement = null;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    this.isPausedInternally = false;

    if (resetState) {
      this.setSpeakerState('ready');
      if (this.voiceState === 'speaking') {
        this.setVoiceState('idle');
      }
    }
  }

  public startListening(
    onResult: (text: string) => void,
    onStateChange?: (listening: boolean) => void,
    onError?: (message: string) => void
  ): boolean {
    if (microphoneBlockedByEmbedding()) {
      onError?.('This embedded window blocks the microphone. Open AIM directly in Chrome or Edge, then tap the mic again.');
      onStateChange?.(false);
      return true; // The setup error has already been shown; don't replace it with a generic error.
    }
    // A reused singleton can still receive events from the prior attempt.
    // Replace it on subsequent taps (and if a native adapter was installed).
    const currentClass = typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : null;
    if (microphoneOwner) microphoneOwner.stopListening();
    if (this.attempt || this.recognitionClass !== currentClass || !this.recognition) {
      this.recognitionClass = currentClass;
      this.recognition = this.createRecognizer(false);
    }
    if (!this.recognition) return false;
    microphoneOwner = this;
    this.onRecognitionError = onError || null;
    this.onResultCallback = onResult;
    this.recognitionStateCallback = onStateChange || null;
    this.recognitionFinalText = '';
    this.currentRecognitionSessionText = '';
    this.keepListening = true;
    this.attempt++;
    this.localTried = false;
    this.recovering = false;
    this.singlePhraseTried = needsSinglePhraseDictation();
    this.emptyEnds = 0;
    this.receivedTranscript = false;
    this.clearRecognitionWatchdog();
    if (this.recognitionRestartTimer) clearTimeout(this.recognitionRestartTimer);

    try {
      this.stopSpeaking(true);
      this.setVoiceState('requesting_permission');
      if (preferLocalDictation && typeof this.recognitionClass?.available === 'function') {
        onStateChange?.(true);
        void this.tryLocalRecognition(true);
      } else {
        // Mark active before invoking a browser which may report an immediate failure.
        onStateChange?.(true);
        this.beginRecognition(this.recognition);
      }
      return true;
    } catch {
      this.finishRecognitionError('The browser could not start your microphone. Check the site microphone permission or try again.');
      return true; // Error already delivered through the microphone callback.
    }
  }

  /** A user tapping Stop requests the final phrase. Unlike cancellation on navigation
   * or typing, keep this recognizer's callbacks alive until end or a bounded timeout.
   * Safari often sends its final transcript only after stop() is requested. */
  public finishListening(): void {
    if (!this.keepListening || microphoneOwner !== this || this.finishingDictation) return;
    if (this.recovering || !this.recognition) { this.stopListening(); return; }
    this.finishingDictation = true;
    this.clearRecognitionWatchdog();
    clearTimeout(this.recognitionRestartTimer ?? undefined);
    this.recognitionRestartTimer = null;
    this.finishTimer = setTimeout(() => {
      if (!this.receivedTranscript) this.onRecognitionError?.(noTranscriptHelp());
      this.stopListening();
    }, 2500);
    try { this.recognition.stop(); }
    catch { this.stopListening(); }
  }

  public stopListening(): void {
    const wasFinishing = this.finishingDictation;
    this.finishingDictation = false;
    clearTimeout(this.finishTimer ?? undefined);
    this.finishTimer = null;
    if (microphoneOwner === this) microphoneOwner = null;
    this.keepListening = false;
    this.attempt++;
    this.recovering = false;
    if (this.recognitionRestartTimer) clearTimeout(this.recognitionRestartTimer);
    this.recognitionRestartTimer = null;
    this.clearRecognitionWatchdog();
    if (this.recognition) {
      try {
        if (wasFinishing) this.recognition.abort?.();
        else this.recognition.stop();
      } catch {
        // Ignore
      }
      this.setVoiceState('idle');
      this.recognitionStateCallback?.(false);
    }
  }

  public getIsListening(): boolean {
    return this.keepListening;
  }

  /**
   * Session-based greeting tracking
   */
  public getGreetingSessionState(): GreetingSessionState {
    try {
      const raw = sessionStorage.getItem(GREETING_SESSION_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // Fallback
    }

    const newState: GreetingSessionState = {
      sessionId:
        'sess-' + Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
      hasSpokenHomeGreeting: false,
    };
    try {
      sessionStorage.setItem(GREETING_SESSION_KEY, JSON.stringify(newState));
    } catch {
      // Non-blocking
    }
    return newState;
  }

  public markGreetingSpoken(spokenText: string): void {
    try {
      const current = this.getGreetingSessionState();
      const updated: GreetingSessionState = {
        ...current,
        hasSpokenHomeGreeting: true,
        spokenAt: new Date().toISOString(),
        lastSpokenText: spokenText,
      };
      sessionStorage.setItem(GREETING_SESSION_KEY, JSON.stringify(updated));
    } catch {
      // Non-blocking
    }
  }
}

export const voiceEngine = new VoiceEngine();
