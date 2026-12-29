export interface PerformanceSettings {
  animations: boolean | 'system';
  popupBlur: boolean;
  hoverPreviews: boolean;
  smoothScrolling: boolean;
  graphAcceleration: boolean;
  canvasAcceleration: boolean;
}

export type PerformanceSetting = keyof PerformanceSettings;

export const performanceStorageKeys: Record<PerformanceSetting, string> = {
  animations: 'lode.animations.v1',
  popupBlur: 'lode.popup-blur.v1',
  hoverPreviews: 'lode.hover-previews.v1',
  smoothScrolling: 'lode.smooth-navigation-scrolling.v1',
  graphAcceleration: 'lode.graph-acceleration.v1',
  canvasAcceleration: 'lode.canvas-acceleration.v1',
};

export function normalizePerformanceSettings(settings: Partial<Record<PerformanceSetting, unknown>>): PerformanceSettings {
  return {
    animations: settings.animations === 'system' ? 'system' : settings.animations !== false,
    popupBlur: settings.popupBlur !== false,
    hoverPreviews: settings.hoverPreviews !== false,
    smoothScrolling: settings.smoothScrolling !== false,
    graphAcceleration: settings.graphAcceleration !== false,
    canvasAcceleration: settings.canvasAcceleration !== false,
  };
}

export function loadPerformanceSettings(): PerformanceSettings {
  function read(setting: PerformanceSetting) {
    const value = localStorage.getItem(performanceStorageKeys[setting]);
    if (setting === 'animations' && value === 'system') return value;
    return value === 'true' ? true : value === 'false' ? false : undefined;
  }
  try {
    const settings = Object.keys(performanceStorageKeys) as PerformanceSetting[];
    return normalizePerformanceSettings(Object.fromEntries(settings.map((setting) => [setting, read(setting)])));
  } catch { return normalizePerformanceSettings({}); }
}

export function savePerformanceSetting<K extends PerformanceSetting>(setting: K, value: PerformanceSettings[K]) {
  try { localStorage.setItem(performanceStorageKeys[setting], String(value)); }
  catch { /* The setting still applies for this session. */ }
}
