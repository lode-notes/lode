<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import type { AttachmentTransfer } from '../lib/sync-activity';

  let { progress }: { progress: AttachmentTransfer } = $props();
</script>

<div>
  <progress aria-label={t('Attachment upload progress')} max={progress.totalBytes} value={progress.uploadedBytes}></progress>
  <span class="muted">{t('{uploaded} of {total} bytes uploaded', {
    uploaded: progress.uploadedBytes.toLocaleString(),
    total: progress.totalBytes.toLocaleString(),
  })}</span>
</div>
