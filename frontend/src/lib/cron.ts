// Turns common cron expressions into plain English ("Weekdays at 9:00 AM").
// Returns null for anything it can't describe exactly, so callers can fall back to the raw text.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const isNum = (s: string) => /^\d+$/.test(s);

function clock(h: number, m: number) {
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function days(dow: string): string | null {
  if (dow === '1-5') return 'Weekdays';
  if (dow === '0,6' || dow === '6,0' || dow === '6,7') return 'Weekends';
  const parts = dow.split(',');
  if (!parts.every(isNum)) return null;
  const names = parts.map((p) => DAYS[Number(p) % 7]);
  if (names.some((n) => !n)) return null;
  return `Every ${names.join(', ')}`;
}

export function cronText(expr: string | null | undefined): string | null {
  if (!expr) return null;
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) return null;
  const [m, h, dom, mon, dow] = f;
  if (mon !== '*') return null;
  if (m === '*' && h === '*' && dom === '*' && dow === '*') return 'Every minute';
  const everyMin = m.match(/^\*\/(\d+)$/);
  if (everyMin && h === '*' && dom === '*' && dow === '*') return `Every ${everyMin[1]} minutes`;
  if (!isNum(m) || Number(m) > 59) return null;
  const mm = String(m).padStart(2, '0');
  if (h === '*' && dom === '*' && dow === '*') return Number(m) === 0 ? 'Every hour, on the hour' : `Every hour at :${mm}`;
  const everyHour = h.match(/^\*\/(\d+)$/);
  if (everyHour && dom === '*' && dow === '*') return `Every ${everyHour[1]} hours at :${mm}`;
  if (!isNum(h) || Number(h) > 23) return null;
  const at = clock(Number(h), Number(m));
  if (dom === '*' && dow === '*') return `Every day at ${at}`;
  if (dom === '*') { const d = days(dow); return d ? `${d} at ${at}` : null; }
  if (isNum(dom) && dow === '*') return `Monthly on the ${ordinal(Number(dom))} at ${at}`;
  return null;
}

export const CRON_PRESETS: { label: string; cron: string }[] = [
  { label: 'Weekdays 9 AM', cron: '0 9 * * 1-5' },
  { label: 'Every day 8 AM', cron: '0 8 * * *' },
  { label: 'Every hour', cron: '0 * * * *' },
  { label: 'Mondays 9 AM', cron: '0 9 * * 1' },
  { label: '1st of the month', cron: '0 9 1 * *' },
];
