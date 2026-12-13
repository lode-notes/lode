import { runNoteJob } from './note-analysis-jobs';
import type { NoteJobRequest, NoteJobResponse } from './note-analysis-jobs';

globalThis.addEventListener('message', ({ data: { id, job } }: MessageEvent<NoteJobRequest>) => {
  try {
    globalThis.postMessage({ id, result: runNoteJob(job) } satisfies NoteJobResponse);
  } catch (error) {
    globalThis.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies NoteJobResponse);
  }
});
