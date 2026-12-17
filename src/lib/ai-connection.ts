export const aiProviders = [
  { id: 'local', label: 'Local server', host: 'this device', model: '' },
  { id: 'open-ai', label: 'OpenAI', host: 'api.openai.com', model: 'gpt-5-mini' },
  { id: 'claude', label: 'Claude', host: 'api.anthropic.com', model: 'claude-haiku-5-5' },
  { id: 'gemini', label: 'Gemini', host: 'generativelanguage.googleapis.com', model: 'gemini-3.5-flash-lite' },
  { id: 'hugging-face', label: 'Hugging Face', host: 'router.huggingface.co', model: '' },
  { id: 'custom', label: 'Custom API', host: '', model: '' },
] as const;

export type AiProvider = (typeof aiProviders)[number]['id'];
export type AiConnection = { provider: AiProvider; model: string; endpoint: string };
export const ollamaEndpoint = 'http://127.0.0.1:11434/v1';
const preference = 'lode.ai-connection.v1';
type Preferences = { provider?: AiProvider; connections?: Partial<Record<AiProvider, Partial<AiConnection>>> };

export function aiProvider(id: AiProvider) {
  return aiProviders.find((provider) => provider.id === id) ?? aiProviders[0];
}

function preferences(): Preferences {
  try { return JSON.parse(localStorage.getItem(preference) ?? '{}') ?? {}; }
  catch { return {}; }
}

export function loadAiConnection(id?: AiProvider): AiConnection {
  const values = preferences();
  const provider = aiProvider(id ?? values.provider ?? 'local');
  const saved = values.connections?.[provider.id];
  return {
    provider: provider.id,
    model: typeof saved?.model === 'string' ? saved.model : provider.model,
    endpoint: typeof saved?.endpoint === 'string' ? saved.endpoint : provider.id === 'local' ? ollamaEndpoint : '',
  };
}

export function saveAiConnection({ provider, model, endpoint }: AiConnection) {
  const saved = preferences();
  const connections = { ...saved.connections, [provider]: { model: model.trim(), endpoint: endpoint.trim() } };
  localStorage.setItem(preference, JSON.stringify({ provider, connections }));
}

export function aiRequestConnection({ provider, model, endpoint }: AiConnection) {
  return {
    provider, model: model.trim(),
    localEndpoint: provider === 'local' ? endpoint.trim() : null,
    customEndpoint: provider === 'custom' ? endpoint.trim() : null,
  };
}

export function customAiUrl(endpoint: string) {
  try {
    const url = new URL(endpoint.trim());
    if (/^https:\/\//i.test(endpoint.trim()) && !url.username && !url.password && !url.href.includes('?') && !url.href.includes('#')) return url;
  } catch { /* The form displays the required URL format. */ }
}
