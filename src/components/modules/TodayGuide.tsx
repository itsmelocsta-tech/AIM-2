import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, CalendarDays, Check, ChevronDown, Clock3, Focus, ListChecks, Pause, Volume2 } from 'lucide-react';
import { AimBrand } from '../common/AimBrand';
import { nextFinisherTask } from '../../services/finishingWorkflow';
import type { DailyPlan } from '../../types';
import './today-guide.css';

// Match the start of each spoken section in aim-today-guide.wav.
const chapters = [
  { label: 'Focus', icon: Focus, title: 'Your next move,', accent: 'in focus.', startsAt: 0 },
  { label: 'Your time', icon: Clock3, title: 'Make some', accent: 'room for it.', startsAt: 5.58 },
  { label: 'Priorities', icon: ListChecks, title: 'One thing', accent: 'at a time.', startsAt: 11.285 },
] as const;

type Playback = 'quiet' | 'loading' | 'playing' | 'paused' | 'finished' | 'error';

function formatTodayDate(value: string) {
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
  }).format(date);
}

export function TodayGuide({ plan, onOpenPlan }: { key?: string; plan: DailyPlan; onOpenPlan?: (taskId?: string) => void }) {
  const [chapter, setChapter] = useState<number | null>(null);
  const [playback, setPlayback] = useState<Playback>('quiet');
  const audio = useRef<HTMLAudioElement | null>(null);
  const playRequest = useRef(0);
  const followAudio = useRef(false);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const focusSelectedHeading = useRef(false);

  useEffect(() => {
    if (chapter === null || !focusSelectedHeading.current) return;
    focusSelectedHeading.current = false;
    heading.current?.focus();
  }, [chapter]);

  useEffect(() => {
    const track = audio.current;
    const stopWhenHidden = () => {
      if (!document.hidden || !followAudio.current) return;
      playRequest.current += 1;
      followAudio.current = false;
      track?.pause();
      setPlayback('paused');
    };
    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => {
      playRequest.current += 1;
      followAudio.current = false;
      track?.pause();
      document.removeEventListener('visibilitychange', stopWhenHidden);
    };
  }, []);

  useEffect(() => {
    if (playback === 'loading') {
      const timer = window.setTimeout(narrationFailed, 12000);
      return () => window.clearTimeout(timer);
    }
    if (playback !== 'playing') return;
    let frame: number;
    const tick = () => {
      syncChapter();
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [playback]);

  function playFrom(start?: number) {
    const track = audio.current;
    if (!track) return;
    const turn = ++playRequest.current;
    followAudio.current = true;
    setPlayback('loading');
    if (track.error) track.load();
    if (start !== undefined) track.currentTime = start;
    void track.play().catch(() => {
      if (turn === playRequest.current) narrationFailed();
    });
  }

  function syncChapter() {
    const track = audio.current;
    if (!track || !followAudio.current || track.paused || track.seeking || track.readyState < 3) return;
    const time = track.currentTime;
    const index = chapters.reduce((active, scene, i) => time >= scene.startsAt ? i : active, 0);
    setChapter(index);
    setPlayback('playing');
  }

  function stopFollowingVoice(next: Playback) {
    playRequest.current += 1;
    followAudio.current = false;
    audio.current?.pause();
    setPlayback(next);
  }

  function narrationFailed() {
    if (followAudio.current) stopFollowingVoice('error');
  }

  function selectChapter(index: number, keepNarration = followAudio.current) {
    if (keepNarration) {
      playFrom(chapters[index].startsAt);
      return;
    }
    stopFollowingVoice('quiet');
    if (index !== chapter) focusSelectedHeading.current = true;
    setChapter(index);
  }

  function togglePlayback() {
    if (playback === 'playing' || playback === 'loading') {
      stopFollowingVoice('paused');
    } else {
      if (playback === 'finished') setChapter(null);
      playFrom(playback === 'paused' ? undefined : chapters[playback === 'finished' ? 0 : chapter ?? 0].startsAt);
    }
  }

  function openPlan(taskId?: string) {
    stopFollowingVoice('quiet');
    onOpenPlan?.(taskId);
  }

  const scene = chapter === null ? null : chapters[chapter];
  const date = formatTodayDate(plan.date);
  const firstTask = nextFinisherTask(plan);
  const tasksComplete = plan.priorityTasks.filter(task => task.completed).length;
  const soundLabel = playback === 'playing' || playback === 'loading' ? 'Pause guide' : playback === 'paused' ? 'Resume guide'
    : playback === 'finished' ? 'Replay guide' : playback === 'error' ? 'Try voice again' : scene ? 'Listen to guide' : 'Start narrated plan';

  return (
    <section className="today-guide" aria-label="Today’s plan guide">
      <audio ref={audio} src="/brand/aim-today-guide.wav" preload="none" playsInline
        onPlaying={syncChapter} onSeeked={syncChapter} onError={narrationFailed}
        onWaiting={() => { if (followAudio.current) setPlayback('loading'); }}
        onPause={() => { if (followAudio.current && !audio.current?.ended) stopFollowingVoice('paused'); }}
        onEnded={() => stopFollowingVoice('finished')} />
      <div className="today-guide-stage" data-intro={!scene} data-paused={playback === 'paused' || playback === 'loading'}>
        <div className="today-guide-topline">
          <span><CalendarDays size={15} aria-hidden="true" /> Today{date && <time dateTime={plan.date}>{date}</time>}</span>
          <AimBrand />
        </div>

        {!scene && <article className="today-guide-first-move" aria-labelledby="today-first-move-title">
          <div className="today-guide-card-label"><Focus size={17} aria-hidden="true" />
            {firstTask ? 'Next move' : tasksComplete ? 'Priorities complete' : 'Start here'}
          </div>
          <h2 id="today-first-move-title">{firstTask?.task || (tasksComplete
            ? 'You finished today’s priorities.'
            : 'Choose one priority for today.')}</h2>
          {firstTask?.timeEstimate && <p className="today-guide-estimate"><Clock3 size={14} aria-hidden="true" />{firstTask.timeEstimate}</p>}
          {!firstTask && <p>{tasksComplete ? 'Review your progress or make room for what’s next.' : 'Start with one thing that would make today better.'}</p>}
          {firstTask?.description && <details className="today-guide-detail">
            <summary>How to start <ChevronDown size={16} aria-hidden="true" /></summary>
            <p>{firstTask.description}</p>
          </details>}
          {onOpenPlan && <button type="button" className="today-guide-primary" onClick={() => openPlan(firstTask?.id)}>
            {firstTask ? 'Open this task' : tasksComplete ? 'Review my plan' : 'Open my plan'} <ArrowRight size={16} aria-hidden="true" />
          </button>}
        </article>}

        {scene && <div className="today-guide-scene" key={chapter} data-opening={chapter === 0}>
          <div className="today-guide-heading">
            <h1 ref={heading} tabIndex={-1}><span>{scene.title}</span><em>{scene.accent}</em></h1>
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
              {onOpenPlan && firstTask && <button type="button" className="today-guide-task-link" onClick={() => openPlan(firstTask.id)}>
                Open this task <ArrowRight size={16} aria-hidden="true" />
              </button>}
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
        </div>}

        <div className="today-guide-actions">
          <button type="button" className="today-guide-listen" onClick={togglePlayback}>
            {playback === 'playing' || playback === 'loading' ? <Pause size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
            {soundLabel}
          </button>
          {!scene && <button type="button" className="today-guide-open" onClick={() => selectChapter(0, false)}>Read guide <ArrowRight size={16} aria-hidden="true" /></button>}
          {onOpenPlan && (scene || firstTask) && <button type="button" className="today-guide-open" onClick={() => openPlan()}>Open today’s plan <ArrowRight size={16} aria-hidden="true" /></button>}
        </div>
        <p className="today-guide-message" role="status">{playback === 'loading' ? 'Getting the voice ready…'
          : playback === 'error' ? 'The audio couldn’t play. Try again, or read the guide.' : onOpenPlan ? '' : 'Sample plan'}</p>
      </div>

      {chapter !== null && <div className="today-guide-navigation">
        <div className="today-guide-chapters" role="group" aria-label="Explore today">
          {chapters.map(({ label, icon: Icon }, index) => <button type="button" key={label} aria-pressed={index === chapter} onClick={() => selectChapter(index)}>
            <Icon size={17} aria-hidden="true" />{label}
          </button>)}
        </div>
        <div className="today-guide-paging">
          {chapter > 0 && <button type="button" onClick={() => selectChapter(chapter - 1)} aria-label="Previous section"><ArrowLeft size={17} aria-hidden="true" /></button>}
          {chapter < chapters.length - 1 && <button type="button" onClick={() => selectChapter(chapter + 1)} aria-label="Next"><span>Next</span> <ArrowDown size={16} aria-hidden="true" /></button>}
        </div>
      </div>}
    </section>
  );
}
