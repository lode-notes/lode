import type { CommunityPluginModuleV15 } from '../sdk/index';

export default {
  commands: {
    async hello({ notice, settings }) {
      const greeting = settings?.greeting;
      await notice(typeof greeting === 'string' ? [...greeting].slice(0, 75).join('') : 'Hello from a Lode community plugin!');
    },
  },
  paste({ markdown, settings }) {
    return settings?.['trim-paste'] === false ? markdown
      : markdown.replace(/[\t ]+(?=\r?$)/gm, (spaces) => spaces.endsWith('  ') ? spaces : '');
  },
} satisfies CommunityPluginModuleV15;
