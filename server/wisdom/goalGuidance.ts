const perspectives = {
  hill: {
    name: 'Napoleon Hill',
    named: /\b(?:napoleon\s+hill|think and grow rich)\b/i,
    source: 'Think and Grow Rich (1937), chapters on desire and organized planning',
    url: 'https://www.naphill.org/think-and-grow-rich-programs/',
    application: 'Clarify the definite purpose in the user’s own words. Pick one measurable milestone and a plan within their means. Review the plan when it fails to fit. A trusted collaborator is optional.',
  },
  goddard: {
    name: 'Neville Goddard',
    named: /\b(?:neville(?:\s+goddard)?|law of assumption|power of awareness)\b/i,
    source: 'The Power of Awareness (1952), chapter 3',
    url: 'https://www.thenevilleproject.org/l/the_power_of_awareness_1952_full_book',
    application: 'Offer imagination and the felt sense of a desired identity as an optional reflective exercise. Ask what that person would actually do next and pair the image with one action and a realistic obstacle.',
  },
  jung: {
    name: 'Carl Jung',
    named: /\b(?:(?:carl|karl)\s+jung|jung(?:ian)?|individuation)\b/i,
    source: 'Two Essays in Analytical Psychology, Collected Works, volume 7, individuation',
    url: 'https://www.jstor.org/stable/j.ctt5hhr7s',
    application: 'Use individuation as a lens for noticing a recurring reaction or a tension between values. Invite a tentative reflection in the user’s own words and choose an action that reflects a value they actually named. Avoid interpreting dreams, archetypes, or personality as diagnoses.',
  },
  aurelius: {
    name: 'Marcus Aurelius',
    named: /\b(?:marcus\s+(?:aurelius|aralias)|stoic(?:ism)?|meditations)\b/i,
    source: 'Meditations, book VIII, section 47',
    url: 'https://www.gutenberg.org/ebooks/6920',
    application: 'Separate the event, the interpretation, and the response the user can choose. Acknowledge real losses and barriers. Choose a useful action within the user’s control without demanding emotional suppression.',
  },
} as const;

const research = {
  reactionTime: {
    source: 'Donders (1868), On the speed of mental processes, 1969 English translation',
    urls: ['https://doi.org/10.1016/0001-6918(69)90065-1'],
    application: 'When asked about reaction time or the history of measuring attention, explain how lab tasks with different response requirements took different amounts of time.',
    limit: 'This is historical laboratory evidence about response time. It does not establish effects on productivity, personal goals, or any individual’s ability.',
  },
  learning: {
    source: 'Ebbinghaus (1885), Memory, chapter VIII; Roediger and Karpicke (2006), test-enhanced learning experiments',
    urls: ['https://psychclassics.yorku.ca/Ebbinghaus/memory8.htm', 'https://profiles.wustl.edu/en/publications/test-enhanced-learning-taking-memory-tests-improves-long-term-ret/'],
    application: 'For a learning goal, try recalling a small piece without notes, check it, and revisit it later.',
    limit: 'Ebbinghaus studied his own relearning under narrow conditions. Later controlled studies tested retention of studied material. This does not set a universal schedule or guarantee skill mastery.',
  },
  planning: {
    source: 'Gollwitzer and Brandstätter (1997), implementation-intention experiments; Sheeran, Listrom, and Gollwitzer (2025), meta-analysis of 642 tests',
    urls: ['https://doi.org/10.1037/0022-3514.73.1.186', 'https://doi.org/10.1080/10463283.2024.2334563'],
    application: 'For a chosen goal, attach one doable action to a specific time, place, or obstacle: if this happens, then I will do this.',
    limit: 'Average effects vary across tasks and settings. A cue-linked plan supports follow-through without securing the outcome or removing external constraints.',
  },
  review: {
    source: 'Harkin and colleagues (2016), meta-analysis of experimental progress monitoring',
    urls: ['https://pubmed.ncbi.nlm.nih.gov/26479070/'],
    application: 'Compare the next milestone with progress the user actually recorded. Keep what worked and change one part of the plan if needed.',
    limit: 'The studies covered different goals and monitoring methods. A missed check-in is not evidence that a task failed.',
  },
  support: {
    source: 'Peetz, Buehler, and Wells (2026), Goals Out Loud, four longitudinal studies including randomized disclosure conditions',
    urls: ['https://pubmed.ncbi.nlm.nih.gov/41143471/'],
    application: 'If someone wants accountability, offer a private check-in with a trusted person and one specific kind of support to ask for.',
    limit: 'The support findings differed by study. Who hears the goal and how it is shared matter. Never require disclosure or contact anyone automatically.',
  },
} as const;

type Perspective = keyof typeof perspectives;
type Study = keyof typeof research;

const reflectionRules: [RegExp, Perspective][] = [
  [/\b(?:visualiz\w*|imagining|imagine|self.concept|manifest\w*)\b/i, 'goddard'],
  [/\b(?:rejection|rejected|setback|outside my control|can.t control|uncertain\w*|waiting on)\b/i, 'aurelius'],
  [/\b(?:pattern|keep doing|always do|values?|inner conflict|people.pleas\w*|conflicting|why do i keep)\b/i, 'jung'],
  [/\b(?:identity|who i (?:am|want to be)|become)\b/i, 'goddard'],
];

const researchRules: [RegExp, Study][] = [
  [/\b(?:donders|reaction time|mental chronometry)\b/i, 'reactionTime'],
  [/\b(?:accountability|accountable|trusted (?:friend|person)|mentor|support partner)\b/i, 'support'],
  [/\b(?:study|studying|memor\w*|learn(?:ing)?|exam|flashcards?|recall|revision)\b/i, 'learning'],
  [/\b(?:monitor(?:ing)?|track(?:ing)? progress|review|what worked|adjust|check.in)\b/i, 'review'],
  [/\b(?:when|routine|schedule|habit|distraction|procrastinat\w*|putting off|start(?:ed|ing)?)\b/i, 'planning'],
];

function firstMatch<Key>(texts: string[], rules: [RegExp, Key][]): Key | undefined {
  for (const text of texts) {
    const match = rules.find(([pattern]) => pattern.test(text));
    if (match) return match[1];
  }
}

const contextText = (value: unknown) => typeof value === 'string' ? value.slice(0, 4000).trim() : '';

/** Use confirmed context to select guidance. Only curated source notes enter the instruction. */
export function goalGuidanceInstruction(context: {
  situation?: unknown;
  goal?: unknown;
  obstacle?: unknown;
  desiredIdentity?: unknown;
  reviewingProgress?: boolean;
}): string {
  const situation = contextText(context.situation);
  const goal = contextText(context.goal);
  const obstacle = contextText(context.obstacle);
  const identity = contextText(context.desiredIdentity);
  const requested = Object.values(perspectives).filter(perspective => perspective.named.test(situation));
  const researchOnly = /\b(?:(?:only|just)\s+(?:use\s+)?(?:science|scientific (?:evidence|research|studies)|research|studies|evidence)|(?:science|research|evidence)\s+only|(?:no|skip)\s+(?:the\s+)?(?:philosoph\w*|spiritual\w*|manifestation))\b/i.test(situation);
  const relevant = [situation, obstacle, goal];
  const selectedPerspective = perspectives[firstMatch([...relevant, identity], reflectionRules) ?? 'hill'];
  const selectedStudy = research[context.reviewingProgress ? 'review' : firstMatch(relevant, researchRules) ?? 'planning'];
  const selectedPerspectives = researchOnly ? [] : requested.length ? requested : [selectedPerspective];

  return [
    'AIM GOAL GUIDANCE',
    'Ground any next step in the person’s own goal or desired identity, their current barrier, and the time, energy, resources, or support they actually report. Current corrections take precedence over older notes, including a changed or paused goal. If there is no clear goal, ask one simple question or help with the immediate request.',
    'Use only the guidance that fits this request. Usually offer one manageable next action with a clear finish line. When the user checks in, preserve confirmed wins and adapt one thing based on what the user said helped or got in the way. Treat proposed explanations, incomplete records and earlier AI advice as tentative. Do not infer belief, mental state, task completion or progress from silence.',
    'If a belief-based framing would help and the person is receptive, make it optional and paraphrase it in everyday words. Allow the user to decline any lens. Respect safety and constraints. Never promise wealth, recovery or an external outcome through belief, or suggest someone caused illness, abuse or hardship through their thoughts.',
    researchOnly ? 'The current user prefers research without philosophical or spiritual framing.' : '',
    ...selectedPerspectives.map(p => `Optional philosophical lens: ${p.name}, ${p.source} (${p.url}). ${p.application}`),
    `Research for this context: ${selectedStudy.source} (${selectedStudy.urls.join(', ')}). ${selectedStudy.application} Scope: ${selectedStudy.limit}`,
    'The study supports only its described finding. Philosophy, spirituality, historical analogies and earlier model suggestions are not scientific evidence. If a source is useful to the user or requested, cite only a source you can identify accurately and keep its limits clear. Do not invent a quotation, study, result or citation. For distress or a practical problem needing attention now, address that need directly before any optional reflection.',
  ].filter(Boolean).join('\n');
}
