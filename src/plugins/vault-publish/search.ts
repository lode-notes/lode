export interface SearchIndexEntry {
  title: string;
  url: string;
  folder: string;
  aliases: string[];
  text: string;
}

declare global {
  var lodeSearchIndex: SearchIndexEntry[] | undefined;
}

(() => {
  const search = document.getElementById('search');
  const input = document.querySelector<HTMLInputElement>('#query');
  const status = document.getElementById('search-status');
  const results = document.getElementById('search-results');
  const directory = document.getElementById('all-notes');
  const entries = globalThis.lodeSearchIndex;
  if (!search || !input || !status || !results || !directory || !Array.isArray(entries)) return;

  const normalize = (value: string) => value.normalize('NFKC').toLowerCase();
  const index = entries.map((note) => ({
    ...note,
    name: normalize([note.title, ...note.aliases].join(' ')),
    location: normalize(note.folder),
    body: normalize(note.text),
  }));
  const limit = 40;

  function excerpt(note: typeof index[number], terms: string[]) {
    const matches = terms.map((term) => note.body.indexOf(term)).filter((offset) => offset >= 0);
    const start = Math.max(0, (matches.length ? Math.min(...matches) : 0) - 45);
    const end = start + 164;
    return (start ? '…' : '') + note.text.slice(start, end).trim() + (end < note.text.length ? '…' : '');
  }

  const refresh = () => {
    const query = normalize(input.value.trim()).slice(0, 512);
    results.replaceChildren();
    results.hidden = !query;
    directory.hidden = Boolean(query);
    if (!query) {
      status.textContent = '';
      return;
    }
    const terms = [...new Set(query.split(/\s+/))];
    const matches = index.flatMap((note) => {
      let score = note.name.includes(query) ? 8 : 0;
      for (const term of terms) {
        if (note.name.includes(term)) score += 5;
        else if (note.location.includes(term)) score += 3;
        else if (note.body.includes(term)) score += 1;
        else return [];
      }
      return [{ note, score }];
    }).sort((a, b) => b.score - a.score);
    const fragment = document.createDocumentFragment();
    for (const { note } of matches.slice(0, limit)) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = './' + note.url;
      link.textContent = note.title;
      item.append(link);
      if (note.folder) {
        const folder = document.createElement('span');
        folder.textContent = note.folder;
        item.append(folder);
      }
      if (note.text) {
        const description = document.createElement('p');
        description.textContent = excerpt(note, terms);
        item.append(description);
      }
      fragment.append(item);
    }
    results.append(fragment);
    status.textContent = matches.length
      ? `${matches.length} ${matches.length === 1 ? 'note' : 'notes'} found${matches.length > limit ? ` · showing ${limit}` : ''}`
      : 'No matching notes.';
  };

  let pending: ReturnType<typeof setTimeout> | undefined;
  input.addEventListener('input', () => {
    clearTimeout(pending);
    pending = setTimeout(refresh, 80);
  });
  search.hidden = false;
  refresh();
})();
