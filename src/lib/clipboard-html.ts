function replaceTag(element: Element, tag: string) {
  const replacement = element.ownerDocument.createElement(tag);
  replacement.append(...element.childNodes);
  element.replaceWith(replacement);
  return replacement;
}

function normalizeWordLists(root: HTMLElement) {
  let next: Element | null = null;
  let previousGroup = '';
  const levels: { depth: number; list: HTMLOListElement | HTMLUListElement; last: HTMLLIElement }[] = [];
  for (const paragraph of root.querySelectorAll<HTMLElement>('p[style]')) {
    const match = /(?:^|;)\s*mso-list:\s*(l\d+)\s+level(\d+)\s+(lfo\d+)/i.exec(paragraph.getAttribute('style') ?? '');
    if (!match) continue;
    const marker = [...paragraph.querySelectorAll('[style]')].find((node) => /(?:^|;)\s*mso-list:\s*ignore\b/i.test(node.getAttribute('style') ?? ''));
    const label = marker?.textContent?.trim() ?? '';
    const start = /^(\d{1,9})[.)]$/.exec(label)?.[1];
    if (!marker || (!start && !/^[•◦▪‣●○·o]$/.test(label))) continue;

    const depth = Number(match[2]);
    const group = `${match[1]} ${match[3]}`;
    if (paragraph !== next || previousGroup !== group) levels.length = 0;
    next = paragraph.nextElementSibling;
    previousGroup = group;
    while (levels.length && levels.at(-1)!.depth > depth) levels.pop();
    const tag = start ? 'ol' : 'ul';
    if (levels.at(-1)?.depth === depth && levels.at(-1)?.list.localName !== tag) levels.pop();
    const previous = levels.at(-1);
    const item = paragraph.ownerDocument.createElement('li');
    marker.remove();
    item.append(...paragraph.childNodes);
    if (previous?.depth === depth) {
      previous.list.append(item);
      previous.last = item;
    } else {
      const list = paragraph.ownerDocument.createElement(tag);
      if (list.localName === 'ol' && start) list.setAttribute('start', start);
      list.append(item);
      if (previous) previous.last.append(list);
      else paragraph.before(list);
      levels.push({ depth, list, last: item });
    }
    paragraph.remove();
  }
}

export function simpleClipboardTable(table: HTMLTableElement) {
  const columns = table.rows[0]?.cells.length;
  return !!columns && (table.tHead?.rows.length ?? 0) <= 1 && !table.querySelector('table, caption') &&
    [...table.rows].every((row) => row.cells.length === columns && [...row.cells].every(({ colSpan, rowSpan }) => colSpan === 1 && rowSpan === 1));
}

export function normalizeClipboardHtml(root: HTMLElement) {
  // Google Docs wraps an entire selection in a bold element as a clipboard marker.
  for (const wrapper of root.querySelectorAll('b[id^="docs-internal-guid-"], strong[id^="docs-internal-guid-"]')) {
    wrapper.replaceWith(...wrapper.childNodes);
  }
  normalizeWordLists(root);
  for (const element of root.querySelectorAll<HTMLElement>('p, div[role="heading"], span[role="heading"]')) {
    if (element.matches('[role="heading"]')) {
      const level = Number(element.getAttribute('aria-level')) || 2;
      replaceTag(element, `h${Math.min(6, Math.max(1, Math.trunc(level)))}`);
      continue;
    }
    const name = /\b(?:Mso)?Heading([1-6])\b/i.exec(element.className)?.[1];
    const outline = /(?:^|;)\s*mso-outline-level:\s*([0-5])\b/i.exec(element.getAttribute('style') ?? '')?.[1];
    if (name || outline !== undefined || element.classList.contains('MsoTitle')) {
      replaceTag(element, `h${name ?? (outline === undefined ? 1 : Number(outline) + 1)}`);
    }
  }
  for (const element of root.querySelectorAll<HTMLElement>('span[style], p[style]')) {
    if (element.closest('pre, code') || !element.textContent?.trim()) continue;
    const { fontWeight, fontStyle, textDecoration, textDecorationLine } = element.style;
    const tags = [
      (fontWeight === 'bold' || fontWeight === 'bolder' || Number(fontWeight) >= 600) && !element.closest('b, strong') && 'strong',
      /^(italic|oblique)\b/.test(fontStyle) && !element.closest('i, em') && 'em',
      /\bline-through\b/.test(textDecorationLine || textDecoration) && !element.closest('s, strike, del') && 'del',
    ];
    let parent = element;
    for (const tag of tags) {
      if (!tag) continue;
      const inline = element.ownerDocument.createElement(tag);
      inline.append(...parent.childNodes);
      parent.append(inline);
      parent = inline;
    }
  }
  for (const table of root.querySelectorAll('table')) {
    if (!simpleClipboardTable(table) || table.tHead?.rows.length) continue;
    const first = table.rows[0];
    table.createTHead().append(first);
  }
}
