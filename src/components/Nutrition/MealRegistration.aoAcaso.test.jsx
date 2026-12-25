/* A refeição ao acaso (revisão de 4f6a946d, 15): sementes fixas, cada uma uma sequência de toques (juntar, tirar e
   trocar fotos, «Remover todas», ler e reler, juntar, tirar e corrigir alimentos escritos e lidos, «Anular» num aviso
   qualquer à vista) e no fim guardar (relendo se o guardar o pedir). O pedido enviado nunca leva um alimento a dobrar
   nem uma leitura de fotos que já não estão lá.
   Cada leitura k devolve «Tosta k» e «Sumo k», e cada foto tem o seu base64: um pedido com alimentos lidos tem de os ter
   todos da mesma leitura, e as fotos dessa leitura têm de ser as do pedido. Para correr muitas: FZ_N=500 (FZ_DE). */
import React from 'react';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';

vi.setConfig({ testTimeout: 600000 });
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), preview: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
    }),
  },
  invokeEdgeFunctionWithTimeout: (...a) => (a[1]?.body?.mode === 'preview' ? mocks.preview(...a) : mocks.invoke(...a)),
}));
// Cada foto com o seu base64 (o nome do ficheiro), para saber de que fotos é cada leitura.
vi.mock('../../lib/image', () => ({ compressImage: (f) => Promise.resolve({ dataUrl: `data:image/jpeg;base64,${f.name}`, base64: f.name }) }));
import MealRegistration from './MealRegistration';

const T = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));
const ITEM = (name, grams) => ({ name, quantity_grams: grams, calories_per_100g: 100, protein_per_100g: 10, carbs_per_100g: 20, fat_per_100g: 5, fiber_per_100g: 1, sugar_per_100g: 1, sodium_per_100g: 100, iron_mg_per_100g: null, calcium_mg_per_100g: null, vitamin_c_mg_per_100g: null, potassium_mg_per_100g: null, from_label: false });
const ESCRITOS = ['Arroz', 'Feijão', 'Pão', 'Queijo', 'Ovo', 'Maçã'];
const rnd = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

let leituras; // k -> imagens enviadas
const prepara = () => {
  leituras = [];
  mocks.invoke.mockReset(); mocks.preview.mockReset();
  mocks.invoke.mockImplementation(() => new Promise(() => {}));
  mocks.preview.mockImplementation((_f, o) => {
    leituras.push([...(o?.body?.images || [])]);
    const k = leituras.length;
    return Promise.resolve({ data: { items: [ITEM(`Tosta ${k}`, 120), ITEM(`Sumo ${k}`, 200)], questions: [], facts: [], readable: true }, error: null });
  });
  localStorage.clear();
  useAppStore.setState({ profile: { id: 'user-1' }, meals: [], loadInitialData: vi.fn().mockResolvedValue() });
};

const botoes = (re) => screen.queryAllByRole('button').filter((b) => re.test(b.getAttribute('aria-label') || b.textContent) && !b.disabled);
const umDe = (r, xs) => xs[Math.floor(r() * xs.length)];

// Um toque ao acaso; devolve o que fez (para a semente ser lida quando falha).
// `usados`: cada nome escreve-se uma vez por sequência (depois de ler, os escritos antes ficam escondidos, e escrever
// outra vez o mesmo seria um alimento a dobrar pedido pela pessoa).
const toque = async (r, n, usados) => {
  const fotos = document.querySelectorAll('[data-testid="meal-photos"] img').length;
  // Com um «Anular» à vista, muitas vezes toca-se nele: é aí que dois avisos de tipos diferentes se cruzam.
  const comAviso = screen.queryAllByTestId('toast-action').length > 0;
  const op = comAviso && r() < 0.4 ? 'anular' : umDe(r, ['foto', 'foto', 'tirarFoto', 'tirarFoto', 'todas', 'ler', 'ler', 'escrever', 'escrever', 'tirarEscrito', 'tirarLido', 'tirarLido', 'gramas', 'gramas', 'anular', 'anular', 'anular']);
  if (op === 'foto' && fotos < 3) {
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['x'], `F${n}`, { type: 'image/jpeg' })] } });
    await T(30); return 'foto';
  }
  if (op === 'tirarFoto') { const b = umDe(r, botoes(/^Remover foto \d+$/)); if (b) { const l = b.getAttribute('aria-label'); fireEvent.click(b); await T(15); return l; } }
  if (op === 'todas') { const b = botoes(/Remover todas as fotos/)[0]; if (b) { fireEvent.click(b); await T(15); return 'todas'; } }
  if (op === 'ler') { const b = botoes(/^(Ler e preencher|Ler outra vez)$/)[0]; if (b) { fireEvent.click(b); await T(40); return 'ler'; } }
  if (op === 'escrever') {
    const nome = ESCRITOS.find((x) => !usados.has(x));
    if (nome) {
      usados.add(nome);
      fireEvent.change(screen.getByPlaceholderText(/peito de frango grelhado/), { target: { value: nome } });
      fireEvent.change(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), { target: { value: '100' } });
      fireEvent.click(screen.getByRole('button', { name: /Adicionar alimento/i })); await T(15); return `escrever ${nome}`;
    }
  }
  if (op === 'tirarEscrito') { const b = umDe(r, botoes(new RegExp(`^Remover (${ESCRITOS.join('|')})$`))); if (b) { const l = b.getAttribute('aria-label'); fireEvent.click(b); await T(15); return l; } }
  if (op === 'tirarLido') { const b = umDe(r, botoes(/^Tirar /)); if (b) { const l = b.getAttribute('aria-label'); fireEvent.click(b); await T(15); return l; } }
  if (op === 'gramas') {
    const campos = screen.queryAllByLabelText(/^Gramas de /);
    const c = umDe(r, campos);
    if (c) { const g = String(50 + Math.floor(r() * 300)); fireEvent.change(c, { target: { value: g } }); await T(15); return `${c.getAttribute('aria-label')} ${g}`; }
  }
  if (op === 'anular') {
    const b = umDe(r, screen.queryAllByTestId('toast').map((t) => t.querySelector('.toast-action')).filter(Boolean));
    if (b) { const m = b.closest('[data-testid="toast"]').textContent.replace(/Anular.*$/, '').trim(); fireEvent.click(b); await T(20); return `anular «${m}»`; }
  }
  return null;
};

// O que se confere no pedido enviado; null quando está certo.
const confere = (corpo) => {
  const lidos = corpo.reviewed ? (corpo.items || []).map((i) => i.name) : [];
  const escritos = corpo.reviewed ? [...(corpo.items_written || []), ...(corpo.items_new || [])].map((i) => i.name) : (corpo.items || []).map((i) => i.name);
  const base = [...lidos.map((x) => x.replace(/ \d+$/, '')), ...escritos].map((x) => x.toLowerCase());
  if (new Set(base).size !== base.length) return `alimento a dobrar: ${JSON.stringify([...lidos, ...escritos])}`;
  const ks = new Set(lidos.map((x) => Number(x.match(/ (\d+)$/)?.[1])));
  if (ks.size > 1) return `alimentos de leituras diferentes: ${JSON.stringify(lidos)}`;
  if (ks.size === 1) {
    const k = [...ks][0];
    if (JSON.stringify(leituras[k - 1]) !== JSON.stringify(corpo.images || [])) return `a leitura ${k} era das fotos ${JSON.stringify(leituras[k - 1])}, e o pedido leva ${JSON.stringify(corpo.images)}`;
  }
  return null;
};

const corre = async (seed) => {
  prepara();
  const r = rnd(seed * 7919);
  render(<ToastProvider><MealRegistration onClose={vi.fn()} /></ToastProvider>);
  const manual = screen.queryByTestId('meal-reg-manual');
  if (manual) fireEvent.click(manual);
  const feito = [];
  const passos = 8 + (seed % 22);
  try {
    const usados = new Set();
    for (let n = 0; n < passos; n++) { const f = await toque(r, n, usados); if (f) feito.push(f); }
    // Guardar, relendo se o guardar o pedir.
    const ler = botoes(/^Ler e preencher$/)[0];
    if (ler) { fireEvent.click(ler); await T(40); feito.push('ler (para guardar)'); }
    const g = botoes(/^Guardar refeição$/)[0];
    if (g) { fireEvent.click(g); await T(40); feito.push('guardar'); }
    const corpo = mocks.invoke.mock.calls[0]?.[1]?.body;
    const falha = corpo ? confere(corpo) : null;
    return falha ? `#${seed}: ${falha}\n   ${feito.join('\n   ')}` : null;
  } finally { cleanup(); }
};

let calar;
beforeAll(() => { calar = [vi.spyOn(console, 'error').mockImplementation(() => {}), vi.spyOn(console, 'warn').mockImplementation(() => {})]; });
afterAll(() => calar.forEach((s) => s.mockRestore()));

describe('refeição ao acaso: o pedido nunca leva um alimento a dobrar nem uma leitura de fotos que já não estão lá', () => {
  it('sementes fixas', async () => {
    const de = +(process.env.FZ_DE || 1); const n = +(process.env.FZ_N || 40);
    // A 97 apanha, sem a regra de 15, o «Anular» de um alimento a repor a leitura antiga por cima da nova.
    const sementes = process.env.FZ_N ? [] : [97];
    for (let s = de; s < de + n; s++) sementes.push(s);
    const falhas = [];
    for (const s of sementes) falhas.push(await corre(s));
    expect(falhas.filter(Boolean)).toEqual([]);
  });
});
