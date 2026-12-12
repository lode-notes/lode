export const maxThemeBytes: number;
export const maxSnippetBytes: number;
export function validateThemeCss(css: unknown, limit?: number, protectedTokens?: ReadonlySet<string>): string;
