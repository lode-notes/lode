import { version } from '../../package.json';
import { androidApp, mobileApp } from './mobile';
import type { SyncActivity } from './sync-activity';

export function syncErrorCategory(message: string, fallback: string) {
  if (message.startsWith('Offline') || message.startsWith('Could not reach')) return 'Network';
  if (message.startsWith('Too many attempts')) return 'Rate limit';
  if (message.startsWith('That code is invalid or expired')) return 'Invalid or expired code';
  if (message.startsWith('Enter a valid email address')) return 'Email address';
  if (/\b(keyring|keychain|credential store|credential manager)\b/i.test(message)) return 'Device credentials';
  if (message.startsWith('The Lode Sync account is at or near its cloud storage limit')) return 'Storage limit';
  if (message.startsWith('Lode Sync needs an active subscription')) return 'Subscription';
  return fallback;
}

function platform() {
  if (mobileApp) return androidApp ? 'Android' : 'iOS';
  const agent = navigator.userAgent;
  if (/Windows/.test(agent)) return 'Windows';
  if (/Macintosh|Mac OS X/.test(agent)) return 'macOS';
  if (/Linux/.test(agent)) return 'Linux';
  return 'Unknown';
}

export function syncSupportReport(activity: SyncActivity | undefined, errors: ReadonlySet<string>) {
  const queues = activity ? [
    `Queued uploads: ${activity.uploads.length}`,
    `Queued downloads: ${activity.downloads.length}`,
    `Blocked files: ${activity.blocked.length}`,
    `Local-only files: ${activity.localOnly?.length ?? 0}`,
    `Failed uploads: ${activity.failedUploads?.length ?? 0}`,
    `Failed downloads: ${activity.failedDownloads?.length ?? 0}`,
    `Note reviews: ${activity.noteReviews.length}`,
    `Attachment reviews: ${activity.attachmentReviews}`,
    `Attachment uploads awaiting approval: ${Number(!!activity.attachmentUploadReview)}`,
  ] : ['Queue counts: Unavailable for the current project'];
  const categories = new Set(errors);
  if (activity?.failedUploads?.length) categories.add('Upload');
  if (activity?.failedDownloads?.length) categories.add('Download');
  if (activity?.blocked.length) categories.add('Blocked files');
  return [
    'Lode Sync support report',
    `App version: ${version}`,
    `Platform: ${platform()}`,
    ...queues,
    `Error categories: ${[...categories].sort().join(', ') || 'None observed'}`,
  ].join('\n');
}
