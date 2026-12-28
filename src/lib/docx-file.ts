export const docxByteLimit = 25 * 1024 * 1024;

export function isDocx(path: string) {
  return /\.docx$/i.test(path);
}
