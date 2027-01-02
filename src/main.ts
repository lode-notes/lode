import { mount, unmount } from 'svelte';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import App from './App.svelte';
import CrashReportPrompt from './components/CrashReportPrompt.svelte';
import { captureWindowPrefix } from './lib/capture-window';
import { initializeNetworkSettings } from './lib/network-settings.svelte';
import FirstLaunchLanguage from './components/FirstLaunchLanguage.svelte';
import './app.css';
import './settings.css';
import './preset-profiles.css';
import './tokyo.css';
import './catppuccin-mocha.css';
import './rose-pine.css';
import './lib/document-export.css';
import './lib/markdown-math.css';
import mathStylesheet from 'temml/dist/Temml-Local.css?inline';
import { applyTheme, initThemeLayers, loadTheme } from './lib/theme';
import { isLanguagePreference, loadInterfaceLanguage, savedInterfaceLanguage, setInterfaceLanguage, type LanguagePreference } from './lib/i18n.svelte';

initThemeLayers();
const mathStyle = document.createElement('style');
mathStyle.textContent = mathStylesheet;
document.head.append(mathStyle);
applyTheme(loadTheme());
loadInterfaceLanguage();

async function start() {
  const target = document.getElementById('app')!;
  const mountCrashPrompt = () => {
    if (isTauri() && getCurrentWindow().label === 'main') mount(CrashReportPrompt, { target });
  };
  if (isTauri() && getCurrentWindow().label.startsWith(captureWindowPrefix)) {
    const { default: QuickCaptureWindow } = await import('./components/QuickCaptureWindow.svelte');
    mount(QuickCaptureWindow, { target });
    return;
  }
  if (isTauri() && getCurrentWindow().label.startsWith('loose-')) {
    const { default: LooseFileViewer } = await import('./components/LooseFileViewer.svelte');
    mount(LooseFileViewer, { target, props: { standalone: true } });
    return;
  }
  await initializeNetworkSettings().catch(console.error);
  if (!savedInterfaceLanguage() && isTauri() && /Win/.test(navigator.platform) && getCurrentWindow().label === 'main') {
    const initial = await invoke<string | null>('first_launch_language').catch(() => null);
    if (initial === 'portable') {
      const prompt = mount(FirstLaunchLanguage, {
        target,
        props: {
          onchoose: async (preference: LanguagePreference) => {
            setInterfaceLanguage(preference);
            await unmount(prompt);
            mount(App, { target });
            mountCrashPrompt();
          },
        },
      });
      return;
    } else if (isLanguagePreference(initial)) {
      setInterfaceLanguage(initial);
    }
  }
  mount(App, { target });
  mountCrashPrompt();
}

void start();
