/// <reference types="vite/client" />

declare module 'virtual:word-lookup-english' {
  const compressed: string;
  export default compressed;
}

declare module '*.ts?classic-script' {
  const source: string;
  export default source;
}

declare module 'turndown-plugin-gfm' {
  import type TurndownService from 'turndown';
  export function gfm(service: TurndownService): void;
}

declare module 'css-tree' {
  export const tokenTypes: Readonly<Record<'BadUrl' | 'BadString' | 'AtKeyword' | 'Function' | 'Url' | 'String'
    | 'LeftParenthesis' | 'RightParenthesis' | 'LeftSquareBracket' | 'RightSquareBracket' | 'LeftCurlyBracket' | 'RightCurlyBracket', number>>;
  export function tokenize(css: string, onToken: (type: number, start: number, end: number) => void): void;
  export const ident: { decode(value: string): string };
  export const string: { decode(value: string): string };
  export const url: { decode(value: string): string };
}
