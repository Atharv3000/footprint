import type { ActivityType } from '@/constants/userProfile';
import { useCallback } from 'react';
import { router } from 'expo-router';
import { useCoach } from '@/constants/coach/CoachContext';
import { nextTask, type Task } from '@/constants/coach/plan';
import type { SessionId } from '@/constants/coach/sessions';
import { useWalkSession } from '@/constants/coach/WalkSession';

/** Ask the tab bar to open the meal sheet from any screen. */
export const OPEN_MEAL_SHEET = 'footprint:open-meal-sheet';

/** Starting things, shared by the action button, Today's cards and the quick sheet. */
export function useLauncher() {
  const { plan } = useCoach();
  const walk = useWalkSession();

  const startWalk = useCallback((minutes?: number, activity: ActivityType = 'walk') => {
    if (walk.status === 'idle' || walk.status === 'finished') {
      const task = plan?.tasks.find(t => t.kind === 'walk' && !t.done);
      // walks add up through the day, so a second walk only needs what's left
      const left = task?.minutes ? Math.max(5, task.minutes - (task.progressMinutes ?? 0)) : undefined;
      walk.reset();
      walk.start(activity === 'walk' ? left ?? minutes ?? 20 : minutes ?? 20, activity);
    }
    router.push('/walk');
  }, [walk, plan]);

  /** `task` ties the session to today's plan; leave it out for an extra session. */
  const startSession = useCallback((session: SessionId, task?: 'strength' | 'stretch') => {
    router.push({ pathname: '/workout', params: { session, ...(task ? { task } : {}) } });
  }, []);

  const startTask = useCallback((t: Task) => {
    if (t.kind === 'walk') startWalk(t.minutes);
    else if (t.session) startSession(t.session.id, t.id === 'strength' ? 'strength' : 'stretch');
  }, [startWalk, startSession]);

  const next = plan ? nextTask(plan) : undefined;
  const walkActive = walk.status === 'running' || walk.status === 'paused';

  return { startWalk, startSession, startTask, next, walkActive };
}
