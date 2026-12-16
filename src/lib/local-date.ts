export function formatLocalDate(date: Date, pattern: string) {
  const pad = (value: number) => String(value).padStart(2, '0');
  const offset = -date.getTimezoneOffset();
  const minutes = Math.abs(offset);
  const values = {
    YYYY: String(date.getFullYear()).padStart(4, '0'), MM: pad(date.getMonth() + 1), DD: pad(date.getDate()),
    HH: pad(date.getHours()), mm: pad(date.getMinutes()), ss: pad(date.getSeconds()),
    Z: `${offset < 0 ? '-' : '+'}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`,
  };
  return pattern.replace(/\[([^\[\]]*)\]|YYYY|MM|DD|HH|mm|ss|Z/g, (token, literal?: string) => literal ?? values[token as keyof typeof values]);
}
