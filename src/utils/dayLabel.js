/* As datas num só formato (11.ª crítica): «13 dez», o mês em minúscula. Havia «13/12», «13 Dec» e
   «13/12/2026», conforme o ecrã (o `month: 'short'` do pt-PT dá «13/12»). */
export const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const ISO_DIA = /^(\d{4})-(\d{2})-(\d{2})/;

/** "2026-12-03" (ou um ISO com hora) em «3 dez»; com `year`, «3 dez 2026». O que não é data volta como veio. */
export function dayLabel(iso, { year = false } = {}) {
  const m = ISO_DIA.exec(String(iso ?? ''));
  const mes = m && MESES_CURTOS[Number(m[2]) - 1];
  if (!mes) return typeof iso === 'string' ? iso : '';
  return `${Number(m[3])} ${mes}${year ? ` ${m[1]}` : ''}`;
}

/** Um instante (timestamptz) no dia de Lisboa, no mesmo formato. */
export function instantLabel(ts, opts) {
  const d = new Date(ts);
  if (!ts || Number.isNaN(d.getTime())) return null;
  return dayLabel(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(d), opts);
}
