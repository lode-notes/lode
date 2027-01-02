import { t } from './i18n.svelte';

export type AttachmentTransfer = { uploadedBytes: number; totalBytes: number };

export type QueuedAttachment = {
  operationId: string;
  path: string;
  bytes: number;
  progress?: AttachmentTransfer | null;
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
  conflictNotes?: string[];
  renamePaths?: { path: string; kind: 'folder' | 'note' | 'attachment'; originalPath?: string | null }[];
  attachmentReviews: number;
  attachmentTransfer?: QueuedAttachment | null;
  attachmentUploadReview?: QueuedAttachment | null;
};

export type SyncRound = { active: boolean; changed: boolean; more: boolean; activity?: SyncActivity; issue?: string; signInRequired?: boolean };

export type SyncVerification = { checked: number; fetched: number; localOnly: number };

export const syncSignInLabel = 'Sign in again · changes saved on this device';

export type SyncAccess = 'subscription-required' | 'payment-required';

export function syncStatus({
  paused, readOnly, access, issue = '', needsAttention, needsReview, uploads = 0,
  downloads = 0, more, lastSync,
}: {
  paused?: boolean; readOnly?: boolean; access?: SyncAccess; issue?: string;
  needsAttention?: boolean; needsReview?: boolean; uploads?: number; downloads?: number;
  more?: boolean; lastSync?: number | null;
}) {
  if (paused) return { kind: 'paused', label: t('Sync is paused') } as const;
  if (access === 'payment-required') return { kind: 'payment', label: t('Uploads paused until you update payment') } as const;
  if (access === 'subscription-required' || issue.startsWith('Lode Sync needs an active subscription for uploads.')) {
    return { kind: 'subscription', label: t('Saved on this device') } as const;
  }
  if (issue.startsWith('Offline') || issue.startsWith('Could not reach')) {
    return { kind: 'offline', label: t('Saved on this device') } as const;
  }
  if (issue) return { kind: 'attention', label: t('Sync needs attention') } as const;
  if (readOnly) return { kind: 'read-only', label: t('Saved on this device') } as const;
  if (needsAttention) return { kind: 'attention', label: t('Sync needs attention') } as const;
  if (needsReview) return { kind: 'review', label: t('Changes to review') } as const;
  if (uploads) return { kind: 'working', label: uploads === 1 ? t('Uploading 1 file') : t('Uploading {count} files', { count: uploads }) } as const;
  if (downloads) return { kind: 'working', label: downloads === 1 ? t('Downloading 1 file') : t('Downloading {count} files', { count: downloads }) } as const;
  if (more) return { kind: 'working', label: t('Syncing changes…') } as const;
  if (lastSync) return { kind: 'current', label: t('Up to date') } as const;
  return { kind: 'local', label: t('Saved on this device') } as const;
}

export function syncActivityStatus(activity: SyncActivity | undefined, options: {
  more?: boolean; issue?: string; paused?: boolean; readOnly?: boolean; access?: SyncAccess;
} = {}) {
  return syncStatus({
    paused: activity?.paused, readOnly: activity?.downloadOnly, ...options,
    needsAttention: !!(activity?.blocked.length || activity?.localOnly?.length || activity?.failedUploads?.length || activity?.failedDownloads?.length),
    needsReview: !!(activity?.noteReviews.length || activity?.attachmentReviews || activity?.attachmentUploadReview || activity?.renamePaths?.length),
    uploads: activity?.uploads.length, downloads: activity?.downloads.length, lastSync: activity?.lastSuccess,
  });
}
