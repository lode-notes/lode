globalThis.LodePlugin = {
  default: {
    commands: {
      ask: ({ ai }) => ai.open('auto'),
      'ask-selection': ({ ai }) => ai.open('selection'),
      'ask-note': ({ ai }) => ai.open('note'),
      'ask-project': ({ ai }) => ai.open('project-search'),
    },
  },
};
