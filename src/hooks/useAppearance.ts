import { useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';
export type SurfaceMode = 'solid' | 'glass';
export type DensityMode = 'comfortable' | 'compact';

export interface AppearanceState {
  v: 1;
  theme: ThemeMode;
  surface: SurfaceMode;
  density: DensityMode;
}

const STORAGE_KEY = 'g3m_foundra_appearance';

const DEFAULT_STATE: AppearanceState = {
  v: 1,
  theme: 'light',
  surface: 'solid',
  density: 'comfortable',
};

function readInitialAppearance(): AppearanceState {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (parsed && parsed.v === 1) {
      return {
        v: 1,
        theme: ['light', 'dark', 'system'].includes(parsed.theme) ? parsed.theme : 'light',
        surface: parsed.surface === 'glass' ? 'glass' : 'solid',
        density: parsed.density === 'compact' ? 'compact' : 'comfortable',
      };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_STATE;
}

function applyToDocument(state: AppearanceState) {
  const root = document.documentElement;
  const resolvedTheme =
    state.theme === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : state.theme;

  root.dataset.theme = resolvedTheme;
  if (state.surface === 'glass') {
    root.dataset.surface = 'glass';
  } else {
    delete root.dataset.surface;
  }

  if (state.density === 'compact') {
    root.dataset.density = 'compact';
  } else {
    delete root.dataset.density;
  }

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', resolvedTheme === 'dark' ? '#0b0d0f' : '#edf4f9');
  }
}

export function useAppearance() {
  const [appearance, setAppearance] = useState<AppearanceState>(readInitialAppearance);

  useEffect(() => {
    applyToDocument(appearance);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance));
    } catch {
      // ignore storage errors
    }
  }, [appearance]);

  useEffect(() => {
    if (appearance.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyToDocument(appearance);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [appearance]);

  return {
    appearance,
    setTheme: (theme: ThemeMode) => setAppearance((prev) => ({ ...prev, theme })),
    setSurface: (surface: SurfaceMode) => setAppearance((prev) => ({ ...prev, surface })),
    setDensity: (density: DensityMode) => setAppearance((prev) => ({ ...prev, density })),
  };
}
