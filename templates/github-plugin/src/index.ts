import type { CommunityPluginModuleV15 } from '../sdk/index';
import { translator } from './i18n';

export default {
  commands: {
    async hello({ notice, settings }) {
      const greeting = settings?.greeting;
      const t = translator(settings?.language);
      await notice(typeof greeting === 'string' && greeting ? [...greeting].slice(0, 75).join('') : t('Hello from a Lode community plugin!'));
    },
  },
  paste({ markdown, settings }) {
    return settings?.['trim-paste'] === false ? markdown
      : markdown.replace(/[\t ]+(?=\r?$)/gm, (spaces) => spaces.endsWith('  ') ? spaces : '');
  },
} satisfies CommunityPluginModuleV15;
