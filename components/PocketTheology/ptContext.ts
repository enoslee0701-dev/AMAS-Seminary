import { createContext, useContext, type Dispatch, type SetStateAction } from 'react';
import type { PTLesson, PTQuizResult, PTRoute, PTUserState } from './types';
import type { xpTierFor } from './helpers';

/** 口袋神学各子页面共享的状态与动作。 */
export interface PTContextValue {
  state: PTUserState;
  setState: Dispatch<SetStateAction<PTUserState>>;
  setRoute: Dispatch<SetStateAction<PTRoute>>;
  onBack: () => void;
  completeLesson: (lessonId: string, result?: PTQuizResult) => void;
  recommendedLesson: PTLesson | null;
  currentTier: ReturnType<typeof xpTierFor>;
  lifeTreeGuideOpen: boolean;
  setLifeTreeGuideOpen: Dispatch<SetStateAction<boolean>>;
}

export const PTContext = createContext<PTContextValue | null>(null);

export const usePT = (): PTContextValue => {
  const value = useContext(PTContext);
  if (!value) throw new Error('usePT 只能在 PocketTheologyView 里使用');
  return value;
};
