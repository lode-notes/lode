export type StyleManifest = { id: string; name: string; author: string; description: string; version: string; modes: ('dark' | 'light')[]; layout?: string };
export function isStyleId(value: unknown): value is string;
export function styleRecord(value: unknown): Record<string, unknown>;
export function styleLabel(value: unknown, max: number): string;
export function parseManifest(value: unknown): StyleManifest;
