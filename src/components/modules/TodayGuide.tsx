import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, CalendarDays, Check, ChevronDown, Clock3, Focus, ListChecks, Pause, Volume2 } from 'lucide-react';
import { AimBrand } from '../common/AimBrand';
import { VoiceEngine } from '../../services/voiceService';
import type { DailyPlan } from '../../types';
import './today-guide.css';

const chapters = [
  { label: 'Focus', icon: Focus, title: 'Your next move,', accent: 'in focus.' },
  { label: 'Your time', icon: Clock3, title: 'Make some', accent: 'room for it.' },
  { label: 'Priorities', icon: ListChecks, title: 'One thing', accent: 'at a time.' },
] as const;

type Playback = 'quiet' | 'loading' | 'playing' | 'paused' | 'error';

function narrationFor(plan: DailyPlan) {
  const nextTask = plan.priorityTasks.find(task => !task.completed);
  return [
    nextTask
      ? `Okay, let’s focus on your next move. Here’s where I’d start. ${nextTask.task}. Give it a little space. We can figure out the rest from there.`
      : plan.priorityTasks.length
        ? 'Okay, you’ve finished your priorities for today. Take a breath. If there’s something else you want to work on, you can add it when you’re ready.'
        : 'Okay, let’s take a look at your day. Pick one thing you want to move forward. We can figure out the rest from there.',
    plan.timeBlocks.length
      ? 'Now let’s make some room for it. Take a look at what you already have on the schedule and choose a time that actually works for you.'
      : 'Take a second to think about when you could do it. Even a short block of time can be enough to get started.',
    plan.priorityTasks.some(task => !task.completed)
      ? 'Here’s what’s on your list today. You can open any priority for a little more detail. Start with the one you can actually do next.'
      : plan.priorityTasks.length
        ? 'You’ve finished the priorities on your list. Take a second to notice that. You can open the plan if you want to add something else.'
        : 'You can add a priority when you know what you want to do. One concrete step is a good place to start.',
  ];
}

function formatTodayDate(value: string) {
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
  }).format(date);
}

export function TodayGuide({ plan, onOpenPlan }: { key?: string; plan: DailyPlan; onOpenPlan?: () => void }) {
  const [chapter, setChapter] = useState(0);
  const [playback, setPlayback] = useState<Playback>('quiet');
  const [message, setMessage] = useState('');
  const engine = useRef<VoiceEngine | null>(null);
  const request = useRef(0);
  const currentPlan = useRef(plan);
  useEffect(() => { currentPlan.current = plan; }, [plan]);

  useEffect(() => {
    const stopWhenHidden = () => {
      if (!document.hidden) return;
      request.current += 1;
      engine.current?.stopSpeaking();
      setPlayback('quiet');
    };
    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => {
      request.current += 1;
      engine.current?.stopSpeaking();
      document.removeEventListener('visibilitychange', stopWhenHidden);
    };
  }, []);

  function playChapter(index: number) {
    const voice = engine.current ?? new VoiceEngine();
    engine.current = voice;
    const turn = ++request.current;
    if (voice.getPreferences().isMuted) {
      setPlayback('quiet');
      setMessage('Voice is muted in Settings. You can still explore each section.');
      return;
    }

    setPlayback('loading');
    setMessage('');
    void voice.speak(narrationFor(currentPlan.current)[index], {
      emotion: 'casual',
      formatForSpeech: false,
      onStateChange: state => {
        if (turn !== request.current || state !== 'playing') return;
        setChapter(index);
        setPlayback('playing');
      },
      onEnd: () => {
        if (turn !== request.current) return;
        if (index + 1 < chapters.length) playChapter(index + 1);
        else setPlayback('quiet');
      },
      onError: () => {
        if (turn !== request.current) return;
        request.current += 1;
        setPlayback('error');
        setMessage('The voice couldn’t play. Try Listen again, or keep exploring below.');
      },
    });
  }

  function selectChapter(index: number) {
    if (index === chapter && playback !== 'loading') return;
    setChapter(index);
    setMessage('');
    if (playback === 'playing' || playback === 'loading') playChapter(index);
    else {
      request.current += 1;
      engine.current?.stopSpeaking();
      setPlayback('quiet');
    }
  }

  function togglePlayback() {
    if (playback === 'loading') {
      request.current += 1;
      engine.current?.stopSpeaking();
      setPlayback('quiet');
    } else if (playback === 'playing') {
      engine.current?.pause();
      setPlayback('paused');
    } else if (playback === 'paused') {
      engine.current?.resume();
      setPlayback('playing');
    } else {
      playChapter(chapter);
    }
  }

  function openPlan() {
    request.current += 1;
    engine.current?.stopSpeaking();
    setPlayback('quiet');
    onOpenPlan?.();
  }

  const scene = chapters[chapter];
  const date = formatTodayDate(plan.date);
  const firstTask = plan.priorityTasks.find(task => !task.completed);
  const tasksComplete = plan.priorityTasks.filter(task => task.completed).length;
  const soundLabel = playback === 'playing' ? 'Pause guide' : playback === 'paused' ? 'Resume guide'
    : playback === 'loading' ? 'Cancel loading voice' : playback === 'error' ? 'Try Listen again' : 'Listen to guide';

  return (
    <section className="today-guide" aria-label="Today’s plan guide">
      <div className="today-guide-stage">
        <div className="today-guide-topline">
          <span><CalendarDays size={15} aria-hidden="true" /> Today{date && <time dateTime={plan.date}>{date}</time>}</span>
          <AimBrand />
        </div>

        <div className="today-guide-scene" key={chapter} data-opening={chapter === 0}>
          <div className="today-guide-heading">
            <h1><span>{scene.title}</span><em>{scene.accent}</em></h1>
            <p>{chapter === 0 ? 'A clear direction and a space that feels like you.' : chapter === 1
              ? 'Find a spot in the day that fits.' : 'See what’s left and choose where to start.'}</p>
          </div>

          <div className="today-guide-card" aria-label={scene.label}>
            <div className="today-guide-card-label"><scene.icon size={17} aria-hidden="true" />
              {chapter === 0 ? 'First move' : chapter === 1 ? 'Time blocks' : `${tasksComplete} of ${plan.priorityTasks.length} complete`}
            </div>
            {chapter === 0 && <>
              <h2>{firstTask?.task || (tasksComplete ? 'You finished today’s priorities.' : 'Choose a priority for today.')}</h2>
              {firstTask?.timeEstimate && <p className="today-guide-estimate"><Clock3 size={14} aria-hidden="true" />{firstTask.timeEstimate}</p>}
              {firstTask?.description && <details className="today-guide-detail">
                <summary>How to start <ChevronDown size={16} aria-hidden="true" /></summary>
                <p>{firstTask.description}</p>
              </details>}
            </>}
            {chapter === 1 && (plan.timeBlocks.length ? <div className="today-guide-list">
              {plan.timeBlocks.slice(0, 3).map(block => <details className="today-guide-detail" key={block.id}>
                <summary><span>{block.time && <small>{block.time}</small>}{block.title}</span><ChevronDown size={16} aria-hidden="true" /></summary>
                <p>{block.details || (block.completed ? 'Complete' : 'Open the full plan to make changes.')}</p>
              </details>)}
            </div> : <p>No time blocks yet. Open your plan to make time for a priority.</p>)}
            {chapter === 2 && (plan.priorityTasks.length ? <div className="today-guide-list">
              {plan.priorityTasks.slice(0, 3).map(task => <details className="today-guide-detail" key={task.id}>
                <summary><span>{task.completed && <Check size={15} aria-label="Complete" />}{task.task}</span><ChevronDown size={16} aria-hidden="true" /></summary>
                <p>{task.description || (task.completed ? 'Complete' : 'Open the full plan to update this priority.')}</p>
              </details>)}
            </div> : <p>No priorities yet. Open your plan to add one.</p>)}
          </div>
        </div>

        {onOpenPlan ? <><div className="today-guide-actions">
          <button type="button" className="today-guide-listen" onClick={togglePlayback}>
            {playback === 'playing' ? <Pause size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
            {soundLabel}
          </button>
          <button type="button" className="today-guide-open" onClick={openPlan}>Open today’s plan <ArrowRight size={16} aria-hidden="true" /></button>
        </div>
        <p className="today-guide-message" role="status">{message || (playback === 'loading' ? 'Getting the voice ready…' : '')}</p></> :
          <p className="today-guide-message">Sample plan · Voice is available in your signed-in plan.</p>}
      </div>

      <div className="today-guide-navigation">
        <div className="today-guide-chapters" role="group" aria-label="Explore today">
          {chapters.map(({ label, icon: Icon }, index) => <button type="button" key={label} aria-pressed={index === chapter} onClick={() => selectChapter(index)}>
            <Icon size={17} aria-hidden="true" />{label}
          </button>)}
        </div>
        <div className="today-guide-paging">
          {chapter > 0 && <button type="button" onClick={() => selectChapter(chapter - 1)} aria-label="Previous section"><ArrowLeft size={17} aria-hidden="true" /></button>}
          {chapter < chapters.length - 1 && <button type="button" onClick={() => selectChapter(chapter + 1)} aria-label="Next"><span>Next</span> <ArrowDown size={16} aria-hidden="true" /></button>}
        </div>
      </div>
    </section>
  );
}
