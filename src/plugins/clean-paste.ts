import type { PluginModule } from '@lode/plugin-sdk';
import { cleanText } from '../lib/text-cleanup';

export default {
  paste: ({ markdown }) => cleanText(markdown),
} satisfies PluginModule;
