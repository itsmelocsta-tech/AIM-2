import { expect, it } from 'vitest';
import { defaultRetainedTaskIds, regeneratePriorities, regenerationContext } from '../src/services/finishingWorkflow';
import type {PriorityTask} from '../src/types';
const task = (id:string, title:string, completed=false, timeEstimate='15m'):PriorityTask => ({
  id,task:title,completed,timeEstimate,category:'Personal',impact:'High',
});
it('preserves completed and selected tasks while replacing unwanted suggestions within remaining capacity', () => {
  const previous = [task('done','Finished',true),task('manual','Family obligation'),task('pt-1-1234','Unavailable appointment')];
  const keep = defaultRetainedTaskIds(previous);
  expect(keep).toEqual(['manual']);
  expect(regenerationContext(previous, keep)).toContain('Leave these priorities out today');
  const next = regeneratePriorities(previous,[task('repeat','Unavailable appointment'),task('new','Draft at home'),task('over','Three hour project',false,'3h')],keep,.5);
  expect(next.map(t=>t.task)).toEqual(['Family obligation','Draft at home','Finished']);
  expect(next.at(-1)?.completed).toBe(true);
});
it('does not reinsert rejected or duplicate tasks or assume unknown estimates are free', () => {
  const previous = [task('manual','Old work')];
  const next = regeneratePriorities(previous,[task('repeat',' Old  work '),task('unknown','Unknown',false,'later'),task('a','One new task'),task('b','One new task')],[],.5);
  expect(next.map(t=>t.task)).toEqual(['One new task']);
});
