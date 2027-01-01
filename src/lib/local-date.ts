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

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const mention = /^@(today|tomorrow|yesterday|next +([a-z]+)|(\d{1,2})(st|nd|rd|th)? +([a-z]+)(?: +(\d{4}))?)(?![\p{L}\p{N}_@-]|\.\w)/iu;

export function dateMention(source: string, previous = '', now = new Date()) {
  if (previous && !/[\s([{>"'“‘]/u.test(previous)) return;
  const match = mention.exec(source);
  if (!match) return;
  const [raw, phrase, weekday, digits, suffix, month, year] = match;
  const date = new Date(now);
  date.setHours(12, 0, 0, 0);
  if (weekday) {
    const day = weekdays.indexOf(weekday.toLowerCase());
    if (day < 0) return;
    date.setDate(date.getDate() + ((day - date.getDay() + 7) % 7 || 7));
  } else if (month) {
    const index = months.indexOf(month.toLowerCase());
    const day = Number(digits);
    const ordinal = (day < 11 || day > 13) && ['th', 'st', 'nd', 'rd'][day % 10] || 'th';
    if (index < 0 || !day || (suffix && suffix.toLowerCase() !== ordinal)) return;
    date.setFullYear(year ? Number(year) : now.getFullYear(), index, day);
    if (date.getMonth() !== index) return;
  } else {
    date.setDate(date.getDate() + ['yesterday', 'today', 'tomorrow'].indexOf(phrase.toLowerCase()) - 1);
  }
  return { raw, date };
}
