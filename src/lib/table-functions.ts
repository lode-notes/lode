export type Value = string | number | string[];
export type Argument = () => Value;
export const list = (v: Value) => Array.isArray(v) ? v : [String(v)];
export function scalar(v: Value) {
  if (!Array.isArray(v)) return v;
  if (v.length !== 1) throw Error('#VALUE!');
  return v[0];
}
export function number(v: Value) {
  const x = scalar(v);
  if (!String(x).trim() || !Number.isFinite(Number(x))) throw Error('#VALUE!');
  return Number(x);
}
export function compare(a: Value, op: string, b: Value) {
  const x = String(scalar(a)), y = String(scalar(b));
  const d = x && y && Number.isFinite(+x) && Number.isFinite(+y) ? +x - +y : x.localeCompare(y);
  return Number(op === '=' ? !d : op === '<' ? d < 0 : op === '>' ? d > 0 :
    op === '<=' ? d <= 0 : op === '>=' ? d >= 0 : !!d);
}

function date(text: string) {
  const d = new Date(text + 'T00:00:00Z');
  if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== text) throw Error('#DATE!');
  return d;
}

export const functions = {
  round:[1,2], abs:[1], mod:[2], power:[2], median:[1], stdev:[1], percentile:[2],
  if:[3], ifs:[2,Infinity], sumif:[2,3], countif:[2], lookup:[3], index:[2], match:[2],
  concat:[1,Infinity], left:[1,2], right:[1,2], split:[2], today:[0], days:[2], year:[1], month:[1],
  and:[1,Infinity], or:[1,Infinity], not:[1], pmt:[3], ipmt:[4], interest:[3], ref:[3],
};

export function call(name: string, args: Argument[], external: (path: string, table: number, ref: string) => Value): Value {
  if (!Object.hasOwn(functions, name)) throw Error('#NAME?');
  const [min, max = min] = functions[name as keyof typeof functions];
  if (args.length < min || args.length > max) throw Error('#ARGS!');
  const n = (i: number) => number(args[i]());
  const text = (i: number) => String(scalar(args[i]()));
  const values = (i: number) => list(args[i]());
  switch (name) {
    case 'ref': return external(text(0), n(1), text(2));
    case 'if': return args[n(0) ? 1 : 2]();
    case 'ifs':
      if (args.length % 2) throw Error('#ARGS!');
      for (let i = 0; i < args.length; i += 2) if (n(i)) return args[i+1]();
      throw Error('#N/A');
    case 'and': return Number(args.every(a => number(a())));
    case 'or': return Number(args.some(a => number(a())));
    case 'not': return Number(!n(0));
    case 'abs': return Math.abs(n(0));
    case 'power': return n(0) ** n(1);
    case 'round': {
      const x = n(0), k = 10 ** (args[1] ? Math.trunc(n(1)) : 0);
      return Math.sign(x) * Math.round(Math.abs(x) * k) / k;
    }
    case 'mod': {
      const a = n(0), b = n(1);
      return a - b * Math.floor(a / b);
    }
    case 'median': case 'percentile': case 'stdev': {
      const xs = values(0).filter(x => x.trim()).map(Number).filter(Number.isFinite);
      if (!xs.length) throw Error('#VALUE!');
      if (name === 'stdev') {
        const mean = xs.reduce((a,b) => a+b) / xs.length;
        return Math.sqrt(xs.reduce((s,x) => s + (x-mean)**2, 0) / (xs.length-1));
      }
      xs.sort((a,b) => a-b);
      const p = name === 'median' ? .5 : n(1);
      if (p < 0 || p > 1) throw Error('#NUM!');
      const i = p * (xs.length-1), lo = Math.floor(i);
      return xs[lo] + (xs[Math.ceil(i)] - xs[lo]) * (i-lo);
    }
    case 'sumif': case 'countif': {
      const xs = values(0), ys = args[2] ? values(2) : xs;
      if (xs.length !== ys.length) throw Error('#VALUE!');
      const [,op,criterion] = /^(<=|>=|<>|!=|<|>|=)?(.*)$/.exec(text(1))!;
      return xs.reduce((sum,x,i) => sum + (compare(x,op || '=',criterion) ?
        name === 'countif' ? 1 : Number(ys[i]) || 0 : 0), 0);
    }
    case 'lookup': case 'match': case 'index': {
      const key = name === 'index' ? 0 : scalar(args[0]());
      const i = name === 'index' ? n(1)-1 : values(1).findIndex(v => compare(v,'=',key));
      if (name === 'match' && i >= 0) return i+1;
      if (i >= 0) {
        const result = values(name === 'index' ? 0 : 2)[i];
        if (result !== undefined) return result;
      }
      throw Error('#N/A');
    }
    case 'concat': return args.map((_,i) => values(i).join('')).join('');
    case 'split': return text(0).split(text(1));
    case 'left': case 'right': {
      const chars = [...text(0)], size = args[1] ? n(1) : 1;
      if (size < 0) throw Error('#VALUE!');
      return (name === 'left' ? chars.slice(0,size) : chars.slice(Math.max(0,chars.length-size))).join('');
    }
    case 'today': {
      const now = new Date();
      return new Date(+now - now.getTimezoneOffset()*60000).toISOString().slice(0,10);
    }
    case 'days': return (+date(text(0)) - +date(text(1))) / 86400000;
    case 'year': return date(text(0)).getUTCFullYear();
    case 'month': return date(text(0)).getUTCMonth()+1;
    case 'interest': return n(0)*n(1)*n(2);
    case 'ipmt': case 'pmt': {
      const rate = n(0), periods = n(args.length-2), principal = n(args.length-1);
      const period = name === 'ipmt' ? n(1) : 1;
      if (rate <= -1 || period < 1 || period > periods) throw Error('#NUM!');
      const payment = rate ? principal*rate / Math.expm1(-periods*Math.log1p(rate)) : -principal/periods;
      return name === 'pmt' ? payment : payment * -Math.expm1((period-1-periods)*Math.log1p(rate));
    }
  }
  throw Error('#NAME?');
}
