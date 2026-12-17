import { escape } from './markdown-obsidian';

export interface TextAttributes {
  color?: string;
  backgroundColor?: string;
  underline?: boolean;
  bold?: boolean;
  italic?: boolean;
  fontSize?: number;
  smallCaps?: boolean;
  script?: 'sup' | 'sub';
}

const namedColors = new Set(`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod
darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen
darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue
firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink
indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow
lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue
lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen
mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite
navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff
peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell
sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato transparent turquoise
violet wheat white whitesmoke yellow yellowgreen`.split(/\s+/u));

export function textAttributeColor(value: string) {
  return namedColors.has(value) || /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/iu.test(value);
}

export const maxTextAttributeSize = 512;

export function parseTextAttributes(source: string): TextAttributes | undefined {
  const attributes: TextAttributes = {};
  for (const part of source.toLowerCase().split(',')) {
    const attribute = part.trim();
    if (textAttributeColor(attribute)) attributes.color = attribute;
    else if (attribute === 'u') attributes.underline = true;
    else if (attribute === 'bold') attributes.bold = true;
    else if (attribute === 'italic') attributes.italic = true;
    else if (attribute === 'sup' || attribute === 'sub') attributes.script = attribute;
    else if (attribute === 'sc' || attribute === 'smallcaps') attributes.smallCaps = true;
    else {
      const value = /^(bg|size):\s*(\S+)$/u.exec(attribute);
      if (value?.[1] === 'bg' && textAttributeColor(value[2])) attributes.backgroundColor = value[2];
      else if (value?.[1] === 'size' && /^\d+$/u.test(value[2]) && Number(value[2]) >= 1 && Number(value[2]) <= maxTextAttributeSize) {
        attributes.fontSize = Number(value[2]);
      } else return;
    }
  }
  return attributes;
}

export function textAttributeSuffixAt(source: string, from: number) {
  if (source[from] !== '{') return;
  const match = /^\{([^}\r\n]*)\}/u.exec(source.slice(from));
  if (match) return { to: from + match[0].length, attributes: parseTextAttributes(match[1]) };
}

// Keep escapes and code spans opaque when locating the label's closing bracket.
function inlineBracketEnd(source: string, from: number) {
  let depth = 1;
  for (let index = from; index < source.length; index++) {
    const char = source[index];
    if (char === '\r' || char === '\n') break;
    if (char === '\\' && /[\\\[\]`]/u.test(source[index + 1] ?? '')) {
      index++;
      continue;
    }
    if (char === '`') {
      let after = index + 1;
      while (source[after] === '`') after++;
      const ticks = after - index;
      for (let next = after; next < source.length && source[next] !== '\r' && source[next] !== '\n'; next++) {
        if (source[next] !== '`') continue;
        const start = next;
        while (source[next] === '`') next++;
        if (next - start === ticks) {
          after = next;
          break;
        }
        next--;
      }
      index = after - 1;
    }
    if (char === '[') depth++;
    if (char === ']' && --depth === 0) return index;
  }
  return -1;
}

export function textAttributeLabelEnd(source: string) {
  if (source[0] !== '[' || /^\[\^[^\]\s]+\]/u.test(source)) return -1;
  return inlineBracketEnd(source, 1);
}

export function textAttributeAppearance(attributes: TextAttributes) {
  const css: string[] = [];
  const values: string[] = [];
  if (attributes.color) {
    css.push(`color: ${attributes.color}`);
    values.push(attributes.color);
  }
  if (attributes.backgroundColor) {
    css.push(`background-color: ${attributes.backgroundColor}`);
    values.push(`bg:${attributes.backgroundColor}`);
  }
  if (attributes.fontSize !== undefined) {
    css.push(`font-size: ${attributes.fontSize}px`);
    values.push(`size:${attributes.fontSize}`);
  }
  return { style: css.join('; '), values };
}

export function textAttributeSource(attributes: TextAttributes) {
  const { values } = textAttributeAppearance(attributes);
  if (attributes.underline) values.push('u');
  if (attributes.bold) values.push('bold');
  if (attributes.italic) values.push('italic');
  if (attributes.smallCaps) values.push('sc');
  if (attributes.script) values.push(attributes.script);
  return values.join(',');
}

export function renderTextAttributes(body: string, attributes: TextAttributes) {
  if (attributes.script) body = `<${attributes.script}>${body}</${attributes.script}>`;
  if (attributes.smallCaps) body = `<span class="smallcaps" style="font-variant: small-caps">${body}</span>`;
  if (attributes.underline) body = `<u>${body}</u>`;
  if (attributes.italic) body = `<em>${body}</em>`;
  if (attributes.bold) body = `<strong>${body}</strong>`;
  const { style, values } = textAttributeAppearance(attributes);
  return style ? `<span data-lode-text-style="${escape(values.join(','))}" style="${escape(style)}">${body}</span>` : body;
}
