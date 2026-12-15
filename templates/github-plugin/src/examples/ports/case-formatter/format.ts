/*! @license
MIT License

Copyright (c) 2026 Dario Castellano

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

export type CaseMode = 'upper' | 'lower' | 'sentence' | 'words';

const firstLetter = /\p{L}/u;
const word = /\p{L}[\p{L}\p{M}\p{N}]*(?:['’][\p{L}\p{M}\p{N}]+)*/gu;

function capitalizeAt(text: string, index: number): string {
  const codePoint = text.codePointAt(index);
  if (codePoint === undefined) return text;
  const letter = String.fromCodePoint(codePoint);
  return text.slice(0, index) + letter.toUpperCase() + text.slice(index + letter.length);
}

function sentenceCase(text: string) {
  // The sandbox uses explicit line and punctuation boundaries for sentence case.
  return text.split(/(\r?\n|[.!?]+[\s»”"')\]]+)/u).map((part, index) => {
    if (index % 2) return part;
    return capitalizeAt(part, part.search(firstLetter));
  }).join('');
}

/** Literal text conversion; formatting rules never inspect the surrounding note. */
export function formatText(text: string, mode: CaseMode): string {
  switch (mode) {
    case 'upper': return text.toUpperCase();
    case 'lower': return text.toLowerCase();
    case 'words': return text.toLowerCase().replace(word, (match) => capitalizeAt(match, 0));
    case 'sentence': return sentenceCase(text.toLowerCase());
  }
}
