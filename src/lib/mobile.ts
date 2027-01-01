import { invoke, isTauri } from '@tauri-apps/api/core';
import { t } from './i18n.svelte';

// iPadOS can report a desktop Safari user agent.
const platform = import.meta.env?.TAURI_ENV_PLATFORM;
export const mobileApp = isTauri() && (platform === 'android' || platform === 'ios' ||
  /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1));
export const androidApp = mobileApp && (platform === 'android' || /Android/.test(navigator.userAgent));

export function listMobileProjects() {
  return invoke<string[]>('mobile_projects', { action: { type: 'list' } });
}

export function mobileProject(type: 'create' | 'open' | 'import' | 'export' | 'restore_zip', name: string) {
  return invoke<string | null>('mobile_projects', { action: { type, name }, zipFilter: type === 'import' ? t('ZIP archive') : undefined });
}

export function previewMobileProjectZip() {
  return invoke<{ paths: string[] } | null>('mobile_projects', { action: { type: 'preview_zip' }, zipFilter: t('ZIP archive') });
}

export function closeMobileProjectZipPreview() {
  return invoke<null>('mobile_projects', { action: { type: 'close_zip_preview' } });
}

type MobileExport = { type: 'text'; name: string; text: string }
  | { type: 'attachment'; project: string; path: string }
  | { type: 'archive'; project: string; name: string; files: [string, string][]; attachments: [string, string][] };

export function saveMobileExport(source: MobileExport) {
  return invoke<string | null>('mobile_export', { source });
}

export async function printMobileDocument(name: string, html: string, slides: boolean) {
  try {
    await invoke<void>('mobile_print_document', { name, html, slides });
  } catch (error) {
    if (String(error).includes('16 MiB')) throw new Error(t('The print document exceeds 16 MiB.'));
    throw new Error(t('Could not print the document.'));
  }
}
