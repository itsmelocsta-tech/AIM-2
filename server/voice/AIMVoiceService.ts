import { createHash } from 'node:crypto';
import { userVoiceCache } from './userVoiceCache';
import { DEFAULT_VOICE_PROFILE_ID, getVoiceProfile, getProfileIdForSelection, normalizeAccentKey } from '../../src/services/voiceProfiles';

export interface SpokenFormatOptions {
  emotion?: 'casual' | 'motivational' | 'planning' | 'reflective' | 'excited' | 'serious';
  accentStyle?: string;
  gender?: 'masculine' | 'feminine';
  speed?: number;
}

export interface VoiceSynthesisRequest {
  text: string;
  voiceProfileId?: string;
  gender?: 'masculine' | 'feminine';
  accentStyle?: string;
  emotion?: 'casual' | 'motivational' | 'planning' | 'reflective' | 'excited' | 'serious';
  speakingRate?: number;
  pitch?: number;
  formatForSpeech?: boolean;
}

export interface VoiceSynthesisResponse {
  audioBase64: string;
  mimeType: string;
  spokenText: string;
  emotionDetected: string;
  voiceNameUsed: string;
  provider: 'gemini-tts';
  cached?: boolean;
  modelUsed?: string;
}

const VOICE_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'] as const;
type TtsModel = typeof TTS_MODELS[number];

// Bound requests to the two existing Gemini speech models. Respect each model's
// Retry-After without cycling keys, projects, or repeatedly calling a quota-limited model.
const DEFAULT_QUOTA_RETRY_SECONDS = 60;
const MAX_QUOTA_RETRY_SECONDS = 86_400;
function providerRetrySeconds(header: string | null): number {
  if (!header) return DEFAULT_QUOTA_RETRY_SECONDS;
  const seconds = /^\d+(?:\.\d+)?$/.test(header.trim())
    ? Number(header)
    : (Date.parse(header) - Date.now()) / 1000;
  return Number.isFinite(seconds)
    ? Math.max(1, Math.min(MAX_QUOTA_RETRY_SECONDS, Math.ceil(seconds)))
    : DEFAULT_QUOTA_RETRY_SECONDS;
}

class SpeechProviderError extends Error {
  constructor(readonly status: number, readonly retryAfterSeconds?: number) {
    super('Natural speech request was rejected');
  }
}

type SpeechInteraction = {
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; data?: string; mime_type?: string }>;
  }>;
};

async function requestSpeech(apiKey: string, model: TtsModel, text: string, style: string, voice: string) {
  const response = await fetch(VOICE_INTERACTIONS_URL, {
    method: 'POST',
    redirect: 'error',
    headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      model,
      store: false,
      input: [{
        type: 'user_input',
        content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }],
      }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice }] },
    }),
  });
  if (!response.ok) {
    // Do not consume/log the provider error body; it can contain user text.
    const retryAfter = response.status === 429 ? providerRetrySeconds(response.headers.get('Retry-After')) : undefined;
    await response.body?.cancel().catch(() => undefined);
    throw new SpeechProviderError(response.status, retryAfter);
  }
  const payload = (await response.json()) as SpeechInteraction | null;
  const steps = Array.isArray(payload?.steps) ? payload.steps : [];
  for (const step of [...steps].reverse()) {
    if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
    const audio = [...step.content].reverse().find(part => part?.type === 'audio' && typeof part.data === 'string' && part.data);
    if (audio?.data) return audio;
  }
  return undefined;
}

export class AIMVoiceService {
  private static instance: AIMVoiceService;
  // Warm-process hint, not a persistent quota counter. There are only two entries.
  private readonly modelCooldowns = new Map<TtsModel, number>();

  private constructor() {}

  public static getInstance(): AIMVoiceService {
    if (!AIMVoiceService.instance) {
      AIMVoiceService.instance = new AIMVoiceService();
    }
    return AIMVoiceService.instance;
  }

  /**
   * Convert written AI text into warm, natural, human conversational speech
   */
  public formatSpokenResponse(rawText: string, emotion?: string): string {
    if (!rawText) return '';

    let text = rawText;

    // 1. Remove markdown symbols, headers, bullet points, code tags, URLs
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

    // 2. Expand common written acronyms & shorthand into natural conversational words
    const contractionsAndExpansions: [RegExp, string][] = [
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
      [/\bFAQ\b/g, 'frequently asked questions'],
      [/\bKPIs?\b/gi, 'key performance targets'],
      [/\bROI\b/gi, 'return on investment'],
      [/\b(\d+)k\b/gi, '$1 thousand'],
      [/\$(\d+(?:,\d{3})*(?:\.\d+)?)/g, '$1 dollars'],
    ];

    for (const [regex, replacement] of contractionsAndExpansions) {
      text = text.replace(regex, replacement);
    }

    // 3. Conversational phrasing transformations (converting stiff written phrases to relaxed speech)
    const naturalSpeechReplacements: [RegExp, string][] = [
      [/\bYour first priority today is\b/gi, "First thing?"],
      [/\bAfterward, you should dedicate approximately\b/gi, "Then give"],
      [/\bIt is recommended that you\b/gi, "Let's"],
      [/\bIt is important to remember that\b/gi, "Remember,"],
      [/\bIn conclusion,\b/gi, "All in all,"],
      [/\bFurthermore,\b/gi, "Also,"],
      [/\bAdditionally,\b/gi, "Plus,"],
      [/\bHowever,\b/gi, "Though,"],
      [/\bNevertheless,\b/gi, "Still,"],
      [/\bPlease ensure that you\b/gi, "Make sure you"],
      [/\bDo not hesitate to\b/gi, "Feel free to"],
      [/\bI would suggest\b/gi, "I'd suggest"],
      [/\bYou are capable of\b/gi, "You've got what it takes to"],
      [/\bLet us\b/gi, "Let's"],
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

    for (const [regex, replacement] of naturalSpeechReplacements) {
      text = text.replace(regex, replacement);
    }

    // 4. Rhythm & pause formatting
    // Clean up duplicate spaces & weird punctuation
    text = text.replace(/\s+/g, ' ');
    text = text.replace(/\s+([,.:;?!])/g, '$1');
    text = text.replace(/([.!?])\s*([.!?])+/g, '$1'); // deduplicate punctuation
    text = text.trim();

    return text;
  }

  /**
   * Detect emotional tone from content if not explicitly specified
   */
  public detectEmotion(text: string): 'casual' | 'motivational' | 'planning' | 'reflective' | 'excited' | 'serious' {
    const lower = text.toLowerCase();

    if (/congrat|boom|let's go|awesome|knocked out|crushed it|celebrat|great job|amazing|killing it|okayyy/i.test(lower)) {
      return 'excited';
    }
    if (/yesterday got away|start over|push through|you got this|momentum|keep going|never give up|belief|overcome|warrior|grit|stand up/i.test(lower)) {
      return 'motivational';
    }
    if (/schedule|appointment|time block|priorit|next step|hour|minutes|calendar|roadmap|first 30|agenda|action plan/i.test(lower)) {
      return 'planning';
    }
    if (/reflect|feeling|heavy|lately|what matters|tired|mindful|breathe|inner peace|soul|values|grateful|gratitude|slow down/i.test(lower)) {
      return 'reflective';
    }
    if (/urgent|critical|hospital|injury|loss|grief|serious|crisis|warning/i.test(lower)) {
      return 'serious';
    }

    return 'casual';
  }

  /**
   * Map Voice Profile & Regional Accent to Gemini TTS Prebuilt Voice and Style Instructions
   */
  public getGeminiVoiceMapping(
    gender: 'masculine' | 'feminine' = getVoiceProfile(DEFAULT_VOICE_PROFILE_ID).genderPresentation,
    accentStyle: string = 'general_american',
    emotion: string = 'casual'
  ): { voiceName: string; stylePrompt: string; locale: string } {
    let emotionalInstruction = '';
    switch (emotion) {
      case 'motivational':
        emotionalInstruction = 'Deliver with high confidence, warm energy, and empowering encouragement.';
        break;
      case 'reflective':
        emotionalInstruction = 'Deliver in a calm, slower, deeply grounded, and thoughtful tone.';
        break;
      case 'planning':
        emotionalInstruction = 'Deliver with crisp clarity, practical focus, and steady pacing.';
        break;
      case 'excited':
        emotionalInstruction = 'Deliver with genuine upbeat enthusiasm, cheerful momentum, and lively inflection.';
        break;
      case 'serious':
        emotionalInstruction = 'Deliver in a steady, empathetic, respectful, and reassuring tone.';
        break;
      case 'casual':
      default:
        emotionalInstruction = 'Deliver in a relaxed, friendly, completely natural conversational voice like a calm, intelligent human teammate.';
        break;
    }

    // Use the same identity as the settings preview, rather than a separate server mapping.
    const profile = getVoiceProfile(getProfileIdForSelection(gender, normalizeAccentKey(accentStyle)));
    const voiceName = profile.geminiVoiceName;
    const calm = profile.accentStyle === 'general_american';
    const delivery = calm
      ? `${profile.styleInstructions} Keep this gentle delivery even when offering encouragement or celebrating progress; express those moments with a warm smile in the voice and steady volume.`
      : `Keep the regional accent subtle: ${profile.accentTitle}. ${emotionalInstruction}`;
    const stylePrompt = `Speak conversationally to one person, like a relaxed, supportive teammate. Use a comfortable everyday pace, varied intonation, and short pauses at sentence boundaries. ${delivery} Avoid an announcer voice, exaggerated accents, sing-song delivery, and mechanical emphasis.`;

    return { voiceName, stylePrompt, locale: profile.locale };
  }

  /**
   * Wrap raw 16-bit PCM audio in standard RIFF WAVE header so browsers can play it natively
   */
  public pcmToWav(pcmBuffer: Buffer, sampleRate = 24000, numChannels = 1, bitDepth = 16): Buffer {
    // If it already has a RIFF header, return as-is
    if (pcmBuffer.length > 4 && pcmBuffer.toString('ascii', 0, 4) === 'RIFF') {
      return pcmBuffer;
    }

    const byteRate = (sampleRate * numChannels * bitDepth) / 8;
    const blockAlign = (numChannels * bitDepth) / 8;
    const dataSize = pcmBuffer.length;
    const header = Buffer.alloc(44);

    // RIFF chunk descriptor
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + dataSize, 4);
    header.write('WAVE', 8);

    // fmt sub-chunk
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16); // Subchunk1Size for PCM
    header.writeUInt16LE(1, 20); // AudioFormat: 1 = PCM
    header.writeUInt16LE(numChannels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitDepth, 34);

    // data sub-chunk
    header.write('data', 36);
    header.writeUInt32LE(dataSize, 40);

    return Buffer.concat([header, pcmBuffer]);
  }

  /**
   * Synthesize natural conversational speech using the stateless Gemini Interactions API
   */
  public async synthesizeSpeech(
    apiKey: string,
    req: VoiceSynthesisRequest,
    authenticatedUid?: string
  ): Promise<VoiceSynthesisResponse> {
    const rawText = req.text.trim();
    if (!rawText) {
      throw new Error('Empty text provided for speech synthesis');
    }

    // 1. Spoken language formatting
    const spokenText = req.formatForSpeech !== false
      ? this.formatSpokenResponse(rawText, req.emotion)
      : rawText;
    if (!spokenText) throw new Error('No speakable text provided');

    const emotion = req.emotion || this.detectEmotion(spokenText);
    const selectedProfile = getVoiceProfile(req.voiceProfileId || DEFAULT_VOICE_PROFILE_ID);
    const gender = req.gender || selectedProfile.genderPresentation;
    const accentStyle = normalizeAccentKey(req.accentStyle || selectedProfile.accentStyle);
    const speakingRate = Number.isFinite(req.speakingRate) ? Math.min(1.3, Math.max(0.7, req.speakingRate!)) : selectedProfile.speakingRate;
    const pitch = Number.isFinite(req.pitch) ? Math.min(1.3, Math.max(0.7, req.pitch!)) : selectedProfile.pitch;
    const { voiceName, stylePrompt } = this.getGeminiVoiceMapping(gender, accentStyle, emotion);

    // 2. Check in-memory audio cache for instantaneous replay/preview
    const cacheKey = createHash('sha256').update(JSON.stringify({ spokenText, voiceName, stylePrompt, accentStyle, emotion, speakingRate, pitch, models: TTS_MODELS })).digest('hex');
    const cache = userVoiceCache.acquire(authenticatedUid, cacheKey);
    const cached = cache.cached;
    if (cached) {
      return {
        ...cached,
        cached: true,
      };
    }

    // Keep the transcript verbatim and put delivery instructions in metadata.
    const pace = speakingRate < 0.98 ? 'gently unhurried, without stretching words' : speakingRate > 1.1 ? 'slightly quicker' : 'comfortable, conversational';
    const tone = pitch < 0.9 ? 'slightly lower' : pitch > 1.1 ? 'slightly lighter' : 'your natural';
    const deliveryStyle = `${stylePrompt} Use ${pace} pacing and ${tone} vocal register.`;

    let lastError: unknown;
    let quotaLimitedModels = 0;
    let nextAvailableAt = Infinity;
    for (const model of TTS_MODELS) {
      const now = Date.now();
      const resumeAt = this.modelCooldowns.get(model) || 0;
      if (resumeAt > now) {
        quotaLimitedModels++;
        nextAvailableAt = Math.min(nextAvailableAt, resumeAt);
        continue;
      }
      this.modelCooldowns.delete(model);
      try {
        const audio = await requestSpeech(apiKey, model, spokenText, deliveryStyle, voiceName);
        const raw = audio?.data ? Buffer.from(audio.data, 'base64') : Buffer.alloc(0);
        const mimeType = (audio?.mime_type || '').toLowerCase();
        let wav: Buffer | undefined;
        // Unary interactions normally return a complete WAV. Keep it intact.
        if (raw.length > 44 && raw.toString('ascii', 0, 4) === 'RIFF' && raw.toString('ascii', 8, 12) === 'WAVE') {
          wav = raw;
        } else if (raw.length >= 2 && raw.length % 2 === 0 && /^audio\/(l16|pcm)(;|$)/.test(mimeType)) {
          const sampleRate = Number(mimeType.match(/(?:^|;)\s*rate=(\d+)/)?.[1] || 24000);
          if (sampleRate >= 8000 && sampleRate <= 48000) wav = this.pcmToWav(raw, sampleRate);
        }
        if (!wav) {
          lastError = new Error('Natural voice returned no audio in a supported format');
          continue;
        }

        const result: VoiceSynthesisResponse = {
          audioBase64: wav.toString('base64'),
          mimeType: 'audio/wav',
          spokenText,
          emotionDetected: emotion,
          voiceNameUsed: voiceName,
          provider: 'gemini-tts',
          modelUsed: model,
        };
        cache.save(result);
        return result;
      } catch (error) {
        lastError = error;
        if (error instanceof SpeechProviderError) {
          if (error.status === 429) {
            // Gemini has model-specific quotas. Try the other configured model once,
            // using the same API key, transcript, and selected prebuilt voice.
            const availableAt = Date.now() + (error.retryAfterSeconds || DEFAULT_QUOTA_RETRY_SECONDS) * 1000;
            // Concurrent requests must not shorten an already established cooldown.
            const cooldown = Math.max(this.modelCooldowns.get(model) || 0, availableAt);
            this.modelCooldowns.set(model, cooldown);
            quotaLimitedModels++;
            nextAvailableAt = Math.min(nextAvailableAt, cooldown);
            continue;
          }
          if (error.status >= 400 && error.status < 500 && error.status !== 404 && error.status !== 408) break;
        }
        // Only try another already-configured neural model, never a device voice.
      }
    }
    if (quotaLimitedModels === TTS_MODELS.length) {
      throw new SpeechProviderError(429, Math.max(1, Math.min(MAX_QUOTA_RETRY_SECONDS, Math.ceil((nextAvailableAt - Date.now()) / 1000))));
    }
    throw lastError || new Error('Natural voice is temporarily unavailable');
  }
}
