export interface PerformanceSettings {
  animations: boolean;
  popupBlur: boolean;
  hoverPreviews: boolean;
}

export type PerformanceSetting = keyof PerformanceSettings;

export const performanceStorageKeys: Record<PerformanceSetting, string> = {
  animations: 'lode.animations.v1',
  popupBlur: 'lode.popup-blur.v1',
  hoverPreviews: 'lode.hover-previews.v1',
};

export function normalizePerformanceSettings(settings: Partial<Record<PerformanceSetting, unknown>>): PerformanceSettings {
  return {
    animations: settings.animations !== false,
    popupBlur: settings.popupBlur !== false,
    hoverPreviews: settings.hoverPreviews === true,
  };
}

export function loadPerformanceSettings(): PerformanceSettings {
  function read(setting: PerformanceSetting) {
    const value = localStorage.getItem(performanceStorageKeys[setting]);
    return value === 'true' ? true : value === 'false' ? false : undefined;
  }
  try {
    return normalizePerformanceSettings({ animations: read('animations'), popupBlur: read('popupBlur'), hoverPreviews: read('hoverPreviews') });
  } catch { return normalizePerformanceSettings({}); }
}

export function savePerformanceSetting(setting: PerformanceSetting, enabled: boolean) {
  try { localStorage.setItem(performanceStorageKeys[setting], String(enabled)); }
  catch { /* The setting still applies for this session. */ }
}
