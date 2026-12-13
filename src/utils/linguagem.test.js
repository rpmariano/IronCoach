import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { parseAst } from 'rolldown/parseAst';
import { describeDuration, formatHoursMinutes, formatTargetTimeLabel } from './run';

/* Uma só linguagem (9.ª crítica, 2026-12-13): lê os textos do código (strings, templates e JSX, nunca
   os comentários nem o que vai para a consola) e procura as palavras que saíram. */
const SRC = resolve(__dirname, '..');
const FORA = /DesignSystem|biEngine|\.test\.|\.spec\./; // o biEngine é do Backend
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((f) => {
  const p = resolve(dir, f.name);
  return f.isDirectory() ? files(p) : /\.jsx?$/.test(p) ? [p] : [];
}).filter((p) => !FORA.test(p));

function texts(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => texts(n, out)); return out; }
  if (node.type === 'CallExpression' && (node.callee.object?.name === 'console' || node.callee.name === 'warnOnce')) return out;
  if (node.type === 'JSXText') out.push(node.value);
  else if (node.type === 'TemplateElement') out.push(node.value.cooked || '');
  else if (node.type === 'Literal' && typeof node.value === 'string') out.push(node.value);
  else for (const k in node) if (k !== 'loc') texts(node[k], out);
  return out;
}

const PROIBIDO = [
  [/\bgrav(ar|a|o|am|ou|ei|aram|ado|ada|ados|adas|aste|ando)\b/i, '«guardar», nunca «gravar»'],
  [/Tem a certeza/, '«Tens a certeza»'],
  [/(dias?|semanas?) fechad[oa]s?\b/i, '«dias completos», «semanas completas»'],
  [/volume-carga/i, '«peso levantado»'],
  [/Os [45] pilares/i, '«As tuas áreas»'],
];

describe('uma só linguagem', () => {
  it('nenhum texto da app usa as palavras que saíram', () => {
    const found = [];
    for (const f of files(SRC)) {
      const src = readFileSync(f, 'utf8');
      if (!PROIBIDO.some(([re]) => re.test(src))) continue;
      for (const t of texts(parseAst(src, { lang: 'jsx' }))) {
        for (const [re, use] of PROIBIDO) if (re.test(t)) found.push(`${relative(SRC, f)}: «${t.trim().slice(0, 80)}» → ${use}`);
      }
    }
    expect(found).toEqual([]);
  }, 60000);

  it('uma duração em texto tem um só formato', () => {
    expect(describeDuration(5400)).toBe('1 h 30 min');
    expect(formatHoursMinutes(12000)).toBe('3 h 20 min');
    expect(formatHoursMinutes(10800)).toBe('3 h');
    expect(formatTargetTimeLabel('50')).toBe('50 min');
  });
});
