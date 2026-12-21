import React, { useCallback, useEffect, useState } from 'react';
import { DeviceEventEmitter } from 'react-native';
import { useAuth } from '@/constants/AuthContext';
import { getTodayDateKey, loadMealLogs, loadNutritionTargets, loadSavedQuiz, MEAL_LOGS_CHANGED, DEFAULT_NUTRITION_TARGETS, type MealLog, type DietGoal } from '@/constants/nutritionStorage';
import { NutritionPet } from '@/components/NutritionPet';
import { MacroGoalQuizModal } from '@/components/MacroGoalQuizModal';
import { MealSheet } from './MealSheet';

export function NutritionCompanion() {
  const { user } = useAuth();
  const [meals, setMeals] = useState<MealLog[]>([]);
  const [target, setTarget] = useState(DEFAULT_NUTRITION_TARGETS.dailyCalories);
  const [goal, setGoal] = useState<DietGoal>('maintain');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [logging, setLogging] = useState(false);
  const [quiz, setQuiz] = useState(false);
  const load = useCallback(() => {
    setError('');
    return Promise.all([loadMealLogs(), loadNutritionTargets(), loadSavedQuiz()]).then(([m, t, q]) => { setMeals(m); setTarget(t.dailyCalories); setGoal(q?.goal ?? 'maintain'); setReady(true); })
      .catch(() => { setError('Could not load your diary.'); setReady(true); });
  }, [user?.id]);
  useEffect(() => { load(); const sub = DeviceEventEmitter.addListener(MEAL_LOGS_CHANGED, load); return () => sub.remove(); }, [load]);
  if (!user) return null;
  return <>
    <NutritionPet userId={user.id} meals={meals} target={target} goal={goal} todayKey={getTodayDateKey()} active ready={ready} error={error}
      onLogMeal={() => setLogging(true)} onAdjustGoal={() => setQuiz(true)} onRetry={load} />
    <MealSheet visible={logging} onClose={() => setLogging(false)} onLogged={load} />
    <MacroGoalQuizModal visible={quiz} onClose={() => setQuiz(false)} onSaved={() => { setQuiz(false); load(); }} />
  </>;
}
