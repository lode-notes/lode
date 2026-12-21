export type QueuedAttachment = {
  operationId: string;
  path: string;
  bytes: number;
  needsReview: boolean;
  resumeApprovalId: string | null;
};

export type SyncActivity = {
  projectId: string;
  paused: boolean;
  downloadOnly: boolean;
  lastSuccess: number | null;
  uploads: string[];
  downloads: string[];
  blocked: string[];
  localOnly?: { path: string; reason: string }[];
  failedUploads?: { path: string; reason: string }[];
  failedDownloads?: { path: string; reason: string }[];
  noteReviews: string[];
  attachmentReviews: number;
  attachmentUploadReview?: QueuedAttachment | null;
};

export type SyncRound = { active: boolean; changed: boolean; more: boolean; activity?: SyncActivity; issue?: string; signInRequired?: boolean };

export const syncSignInLabel = 'Sign in again · changes saved on this device';

export function syncActivityLabel(activity: SyncActivity | undefined, more: boolean, issue: string, paused = false, readOnly = false) {
  if (paused) return 'Sync is paused';
  if (issue) return issue.startsWith('Could not reach Lode Sync')
    ? 'Waiting for a connection · changes stay on this device' : 'Sync needs attention';
  if (!activity) return 'Checking sync status…';
  if (activity.blocked.length || activity.localOnly?.length || activity.failedUploads?.length || activity.failedDownloads?.length) return 'Some files need attention';
  if (activity.noteReviews.length || activity.attachmentReviews || activity.attachmentUploadReview) return 'Changes to review';
  const waiting = activity.uploads.length + activity.downloads.length;
  if (waiting) return `${waiting} ${waiting === 1 ? 'file' : 'files'} waiting to sync`;
  if (more) return 'Syncing changes…';
  if (readOnly) return 'Download only · edits stay on this device';
  return activity.lastSuccess ? 'Up to date on this device' : 'Waiting for the first sync';
}
