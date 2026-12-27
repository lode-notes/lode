export const captureWindowPrefix = 'capture-';
export const captureWindowRequest = 'capture-window-request';
export const captureWindowReply = 'capture-window-reply';

export type CaptureDestination = { key: string; name: string };
export type CaptureWindowRequest = { id: string; project: string; text: string } | null;
export type CaptureWindowReply =
  | { destination: CaptureDestination | null }
  | { id: string; path: string }
  | { id: string; error: string };
