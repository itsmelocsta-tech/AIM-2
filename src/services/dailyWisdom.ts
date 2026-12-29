import type { DailyPlan, Goal } from '../types';

type WisdomTheme = 'purpose' | 'persistence' | 'identity' | 'presence' | 'adaptation' | 'relationships' | 'rest';
export type DailyWisdom = {
  author: 'Napoleon Hill' | 'Neville Goddard' | 'Alan Watts' | 'Marcus Aurelius';
  work: string;
  sourceUrl: string;
  reflection: string;
  application: string;
  themes: readonly WisdomTheme[];
};

const hill = {author:'Napoleon Hill', work:'Think and Grow Rich', sourceUrl:'https://www.simonandschuster.com/books/Think-and-Grow-Rich/Napoleon-Hill/9798880923236'} as const;
const goddard = {author:'Neville Goddard', work:'Feeling Is the Secret', sourceUrl:'https://www.thenevilleproject.org/l/feeling_is_the_secret_1944_full_book'} as const;
const watts = {author:'Alan Watts', work:'The Wisdom of Insecurity', sourceUrl:'https://www.penguinrandomhouse.com/books/205321/the-wisdom-of-insecurity-by-alan-watts/'} as const;
const aurelius = {author:'Marcus Aurelius', work:'Meditations, Book VIII', sourceUrl:'https://classics.mit.edu/Antoninus/meditations.8.eight.html'} as const;

// Original AIM paraphrases and practical reflections, not purported verbatim quotations.
// These are philosophical perspectives, not claims that beliefs guarantee external outcomes.
export const DAILY_WISDOM: readonly DailyWisdom[] = [
  {...hill, themes:['purpose'], reflection:'A definite purpose becomes useful when it is translated into a plan you can actually carry out.', application:'Choose one priority that moves your real goal forward, and finish its smallest useful part.'},
  {...hill, themes:['persistence','adaptation','rest'], reflection:'Persistence grows through repeated effort and thoughtful revision, not through repeating an ineffective plan.', application:'If an attempt stalls or your capacity is low, keep the purpose and choose a smaller, feasible next step.'},
  {...hill, themes:['relationships','identity'], reflection:'Knowledge and cooperation can strengthen a plan more than trying to solve everything alone.', application:'Identify one skill, resource or trusted person that could help your current priority.'},
  {...goddard, themes:['identity','purpose'], reflection:'Goddard taught that imagining a desired state with feeling can reshape how a person sees themselves.', application:'Picture the person you want to become, then take one realistic action consistent with that identity.'},
  {...goddard, themes:['persistence','adaptation'], reflection:'A setback does not have to define the way you imagine your future self.', application:'Notice an old assumption, consider a more constructive one, and choose a small effort you can verify.'},
  {...goddard, themes:['rest','relationships'], reflection:'In Goddard’s spiritual practice, the inner attitude matters more than forcing a particular outcome.', application:'Take a quiet moment to clarify the attitude you want to bring to your next task or conversation.'},
  {...watts, themes:['presence','rest'], reflection:'Trying to secure the entire future can make us miss the life being lived right now.', application:'Return your attention to what you can do comfortably in this moment.'},
  {...watts, themes:['adaptation','persistence'], reflection:'Uncertainty is part of living; a meaningful life does not require knowing how every plan will turn out.', application:'Work on the next manageable part of your plan without demanding a guarantee.'},
  {...watts, themes:['purpose','identity','relationships'], reflection:'A goal can guide your life without turning every present experience into a means to an end.', application:'Give the task or person in front of you your full attention, rather than rushing past it.'},
  {...aurelius, themes:['purpose','persistence'], reflection:'Good character is expressed through the quality of each action, not through the size of a reputation.', application:'Do the next priority carefully and honestly, even if nobody else sees it.'},
  {...aurelius, themes:['adaptation','rest'], reflection:'When circumstances block one effort, composure and judgment can reveal a different worthwhile action.', application:'Separate the obstacle from your response. Choose a feasible next step within your control.'},
  {...aurelius, themes:['relationships','presence','identity'], reflection:'The present act is an opportunity to practice fairness, moderation and courage.', application:'Ask whether your next action reflects the values you want to live by.'},
];

const AUTHORS = [hill.author, goddard.author, watts.author, aurelius.author] as const;
function dayNumber(date: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return 0;
  const millis = Date.UTC(Number(match[1]), Number(match[2])-1, Number(match[3]));
  return Number.isFinite(millis) ? Math.floor(millis/86400000) : 0;
}
const mod = (n: number, d: number) => ((n % d) + d) % d;

function themesFor(plan: DailyPlan, goals: readonly Goal[]): WisdomTheme[] {
  const next = plan.priorityTasks.find(task => !task.completed);
  const context = [next?.task, next?.category, plan.theme, ...goals.filter(g=>g.status === 'active').map(g=>g.title)].filter(Boolean).join(' ').toLowerCase();
  const themes: WisdomTheme[] = [];
  if (plan.energyLevel <= 3 || plan.availableHours <= 0) themes.push('rest');
  if (/block|setback|change|obstacle|retry|adjust|delay|uncertain/.test(context)) themes.push('adaptation');
  if (/family|relationship|team|connect|conversation|partner|friend/.test(context)) themes.push('relationships');
  if (/identity|confidence|become|personal/.test(context)) themes.push('identity');
  if (/finish|complete|practice|follow.up|draft|review|study/.test(context)) themes.push('persistence');
  if (/focus|peace|mindful|calm|reflect/.test(context)) themes.push('presence');
  themes.push('purpose');
  return themes;
}

/** All four approved thinkers rotate by the account's plan date, with a relevant teaching for that day. */
export function getDailyWisdom(plan: DailyPlan, goals: readonly Goal[] = []): DailyWisdom {
  const day = dayNumber(plan.date);
  const author = AUTHORS[mod(day, AUTHORS.length)];
  const options = DAILY_WISDOM.filter(entry=>entry.author === author);
  const themes = themesFor(plan, goals);
  const scored = options.map(entry=>({entry, score:themes.reduce((sum,theme,index)=>sum+(entry.themes.includes(theme) ? themes.length-index : 0),0)}));
  const bestScore = Math.max(...scored.map(item=>item.score));
  const best = scored.filter(item=>item.score === bestScore);
  return best[mod(Math.floor(day/AUTHORS.length),best.length)].entry;
}
