import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import './settings.css';
import './preset-profiles.css';
import './lib/document-export.css';
import './lib/markdown-math.css';
import mathStylesheet from 'temml/dist/Temml-Local.css?inline';
import { applyTheme, initThemeLayers, loadTheme } from './lib/theme';

initThemeLayers();
const mathStyle = document.createElement('style');
mathStyle.textContent = mathStylesheet;
document.head.append(mathStyle);
applyTheme(loadTheme());
mount(App, { target: document.getElementById('app')! });
