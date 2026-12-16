/// <reference types="vite/client" />

declare module 'virtual:word-lookup-english' {
  const compressed: string;
  export default compressed;
}

declare module 'turndown-plugin-gfm' {
  import type TurndownService from 'turndown';
  export function gfm(service: TurndownService): void;
}
