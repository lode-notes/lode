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
  if (paused) return { kind: 'paused', label: 'Sync is paused' } as const;
  if (access === 'payment-required') return { kind: 'payment', label: 'Uploads paused until you update payment' } as const;
  if (access === 'subscription-required' || issue.startsWith('Lode Sync needs an active subscription for uploads.')) {
    return { kind: 'subscription', label: 'Saved on this device' } as const;
  }
  if (issue.startsWith('Offline') || issue.startsWith('Could not reach')) {
    return { kind: 'offline', label: 'Saved on this device' } as const;
  }
  if (issue) return { kind: 'attention', label: 'Sync needs attention' } as const;
  if (readOnly) return { kind: 'read-only', label: 'Saved on this device' } as const;
  if (needsAttention) return { kind: 'attention', label: 'Sync needs attention' } as const;
  if (needsReview) return { kind: 'review', label: 'Changes to review' } as const;
  if (uploads) return { kind: 'working', label: `Uploading ${uploads} ${uploads === 1 ? 'file' : 'files'}` } as const;
  if (downloads) return { kind: 'working', label: `Downloading ${downloads} ${downloads === 1 ? 'file' : 'files'}` } as const;
  if (more) return { kind: 'working', label: 'Syncing changes…' } as const;
  if (lastSync) return { kind: 'current', label: 'Up to date' } as const;
  return { kind: 'local', label: 'Saved on this device' } as const;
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
