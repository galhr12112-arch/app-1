import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RenderQuality } from '@/features/studio/types';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

const PREFS_KEY = 'spin3d.prefs.v1';

export interface Preferences {
  onboardingComplete: boolean;
  hapticsEnabled: boolean;
  autoRotateStage: boolean;
  /** 3D viewport quality: trades resolution, shadow detail and glass refraction for battery/thermal headroom. */
  renderQuality: RenderQuality;
}

const DEFAULTS: Preferences = {
  onboardingComplete: false,
  hapticsEnabled: true,
  autoRotateStage: true,
  renderQuality: 'balanced',
};

interface PreferencesContextValue {
  isLoading: boolean;
  prefs: Preferences;
  update(patch: Partial<Preferences>): Promise<void>;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULTS);
  const [isLoading, setLoading] = useState(true);
  const latest = useRef<Preferences>(DEFAULTS);

  useEffect(() => {
    AsyncStorage.getItem(PREFS_KEY)
      .then((raw) => {
        if (!raw) return;
        latest.current = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Preferences>) };
        setPrefs(latest.current);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const update = useCallback(async (patch: Partial<Preferences>) => {
    latest.current = { ...latest.current, ...patch };
    setPrefs(latest.current);
    await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(latest.current));
  }, []);

  const value = useMemo(() => ({ isLoading, prefs, update }), [isLoading, prefs, update]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used inside <PreferencesProvider>');
  return ctx;
}
