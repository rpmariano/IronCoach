import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeTopOverlay } from '../Sheet';
import { useAppStore } from '../../../store';
import { usePersistedFormDraft } from '../../../utils/formDraftPersistence';
import { readTechniqueAdvice, saveTechniqueAdvice } from '../../../utils/techniqueAdvice';
import { reasonText } from '../../../utils/technique/texts';
import ComoSeFaz, { HowToSheet } from './ComoSeFaz';
import { cropAround } from './TechniquePicture';

/* Avaliar a técnica, o ecrã (specs/avaliar-tecnica.md). A medição em si testa-se em lib/poseVideo.test.js e em
   utils/technique: aqui ela é uma promessa que se resolve à mão. */
const runs = [];
vi.mock('../../../lib/techniqueVideo', () => ({
  evaluateTechnique: vi.fn((file, exerciseId, { signal, onProgress }) => new Promise((resolve, reject) => { runs.push({ file, exerciseId, signal, onProgress, resolve, reject }); })),
}));

/* A rede do foco perdido (utils/usefulFocus) age 80 e 500 ms depois de cada toque, também dos do teste anterior: se calha
   no instante em que a folha fecha, leva o foco para a persiana. Aqui testa-se quem o devolve, que é a folha. */
vi.mock('../../../utils/usefulFocus', () => ({ rescueFocusSoon: () => {} }));

const seg = [{ from: { x: 0.4, y: 0.3 }, to: { x: 0.4, y: 0.5 }, kind: 'body' }, { from: { x: 0.4, y: 0.5 }, to: { x: 0.6, y: 0.5 }, kind: 'body' }];
const ponto = (id, status, title, detail = null, image = `data:image/jpeg;base64,${id}`) => ({ id, status, title, detail, image, segments: seg, time: 1, value: 1 });
const BOM = {
  ok: true, reps: 4, side: 'direito', width: 405, height: 720, points: [
    ponto('tempo', 'afinar', 'Desce mais devagar', 'Desceste em 0,9 s. Conta até 2 na descida.'),
    ponto('curl_cima', 'bem', 'Sobes até ao fim', null, null),
    { id: 'press_tronco', status: 'nao_vi', title: 'Tronco', detail: null, time: null, segments: [], image: null, value: null },
  ],
};
const video = () => new File(['v'], 'v.mp4', { type: 'video/mp4' });
const tester = { isAdmin: false, profile: { id: 'u1', bug_reviewer: true }, session: { user: { id: 'u1' } } };

const passo = () => document.querySelector('.v2-tec')?.dataset.step ?? null;
const voz = () => within(screen.getByTestId('tecnica-sheet')).getByRole('status').textContent;
const botao = (name) => screen.getByRole('button', { name });
async function entrar(name = 'Curl de bíceps') {
  const r = render(<ComoSeFaz name={name} />);
  fireEvent.click(botao(`Como se faz: ${name}`));
  fireEvent.click(screen.getByTestId('tecnica-entrar'));
  await screen.findByTestId('tecnica-sheet');
  return r;
}
const escolher = (onde = 'galeria') => fireEvent.change(screen.getByTestId(`tecnica-${onde}`), { target: { files: [video()] } });
const acabar = (result, run = runs.at(-1)) => act(async () => { run.resolve(result); });

beforeEach(() => { runs.length = 0; localStorage.clear(); useAppStore.setState(tester); });
afterEach(() => { vi.restoreAllMocks(); useAppStore.setState({ isAdmin: false, profile: null, session: null }); });

describe('A entrada, na persiana «Como se faz»', () => {
  it('um tester vê-a nos exercícios que se medem, e não nos outros', () => {
    const { unmount } = render(<ComoSeFaz name="Curl de bíceps" />);
    expect(screen.queryByText('Avaliar a minha técnica')).toBeNull(); // nada fora da persiana
    fireEvent.click(botao('Como se faz: Curl de bíceps'));
    expect(botao('Avaliar a minha técnica')).toBeInTheDocument();
    unmount();
    render(<ComoSeFaz name="Prancha" />);
    fireEvent.click(botao('Como se faz: Prancha'));
    expect(screen.queryByTestId('tecnica-entrar')).toBeNull();
  });

  it('quem não é tester não vê nada, nem o que ficou guardado', () => {
    saveTechniqueAdvice('u1', 'curl-biceps', { point: 'tempo', date: '2026-12-26' });
    useAppStore.setState({ profile: { id: 'u1' } });
    render(<ComoSeFaz name="Curl de bíceps" />);
    fireEvent.click(botao('Como se faz: Curl de bíceps'));
    expect(screen.queryByTestId('tecnica-entrar')).toBeNull();
    expect(screen.queryByText('Da última avaliação')).toBeNull();
  });
});

describe('O percurso', () => {
  it('as regras: filmar de lado é a primeira; filmar abre a câmara, escolher abre a galeria', async () => {
    await entrar();
    const f = screen.getByTestId('tecnica-sheet');
    const texto = f.textContent;
    const frases = ['Filma de lado, com o corpo inteiro.', 'Pousa o telemóvel, para não mexer.', 'Faz 3 a 5 repetições, até 15 segundos.', 'O vídeo não sai do teu telemóvel nem fica guardado.', 'Da primeira vez, descarrega cerca de 24\u00a0MB.'];
    expect(frases.map((x) => texto.indexOf(x))).toEqual(frases.map((x) => texto.indexOf(x)).sort((a, b) => a - b));
    frases.forEach((x) => expect(texto).toContain(x));
    const clicks = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(botao('Filmar'));
    expect(clicks.mock.contexts[0]).toBe(screen.getByTestId('tecnica-camara'));
    expect(clicks.mock.contexts[0]).toHaveAttribute('capture', 'environment');
    fireEvent.click(botao('Escolher um vídeo'));
    expect(clicks.mock.contexts[1]).toBe(screen.getByTestId('tecnica-galeria'));
    expect(clicks.mock.contexts[1]).not.toHaveAttribute('capture');
  });

  it('sem escolher nada, fica nas regras', async () => {
    await entrar();
    fireEvent.change(screen.getByTestId('tecnica-galeria'), { target: { files: [] } });
    expect(passo()).toBe('regras');
    expect(runs).toHaveLength(0);
  });

  it('a medir: a barra anda, e diz-se em voz alta que começou', async () => {
    await entrar();
    escolher();
    expect(passo()).toBe('medir');
    expect(voz()).toBe('A medir o movimento…');
    expect(runs[0].exerciseId).toBe('curl-biceps');
    const barra = screen.getByRole('progressbar');
    expect(barra).not.toHaveAttribute('aria-valuenow'); // a descarregar não se sabe quanto falta
    act(() => runs[0].onProgress(0.4));
    expect(barra).toHaveAttribute('aria-valuenow', '40');
    await waitFor(() => expect(document.activeElement).toHaveTextContent('A medir o movimento…'));
  });

  it('o resultado: os pontos com nome, a imagem do que se toca, sem repetições nem lado nem nota', async () => {
    await entrar();
    escolher();
    await acabar(BOM);
    expect(passo()).toBe('resultado');
    expect(voz()).toBe('A tua técnica');
    const f = screen.getByTestId('tecnica-sheet');
    expect(within(f).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['A afinar', 'Está bem', 'Não deu para ver']);
    expect(f.textContent).not.toMatch(/direito|repetiç|\d+ ?%/);
    expect(within(f).getByText('Tronco')).toBeInTheDocument();
    expect(within(f).queryByRole('button', { name: 'Tronco' })).toBeNull(); // sem imagem para mostrar, não se toca
    const imagem = () => screen.getByTestId('tecnica-imagem');
    expect(imagem().querySelector('image')).toHaveAttribute('href', 'data:image/jpeg;base64,tempo');
    expect(imagem()).toHaveAccessibleName('Desce mais devagar. Desceste em 0,9 s. Conta até 2 na descida.');
    fireEvent.click(botao('Sobes até ao fim'));
    expect(botao('Sobes até ao fim')).toHaveAttribute('aria-pressed', 'true');
    expect(imagem()).toHaveAccessibleName('Sobes até ao fim');
    expect(imagem().querySelector('image')).toBeNull(); // sem imagem, ficam as linhas
    expect(imagem().querySelectorAll('line.is-body')).toHaveLength(2);
  });

  it.each(['corpo', 'longe', 'camara', 'de_lado', 'sem_repeticoes', 'uma_repeticao', 'video', 'longo', 'motor', 'rede'])('a falha «%s» diz porquê e dá as duas saídas', async (reason) => {
    await entrar();
    escolher();
    await acabar({ ok: false, reason, text: reasonText(reason) });
    expect(screen.getByTestId('tecnica-sheet').querySelector('.v2-tec-why')).toHaveTextContent(reasonText(reason));
    expect(voz()).toBe(`Não consegui avaliar. ${reasonText(reason)}`);
    expect(botao('Filmar outra vez')).toBeInTheDocument();
    escolher();
    expect(passo()).toBe('medir');
  });

  it.each([
    ['nada a dizer', { ...BOM, points: [] }],
    ['só o que não se viu', { ...BOM, points: BOM.points.slice(2) }],
  ])('nada ficou claro (%s): diz-se, e dá as saídas', async (_, result) => {
    await entrar();
    escolher();
    await acabar(result);
    expect(passo()).toBe('falha');
    expect(voz()).toBe('Não consegui avaliar. Medi o movimento, mas nada ficou claro. Filma outra vez, de lado.');
    expect(botao('Filmar outra vez')).toBeInTheDocument();
    expect(botao('Escolher um vídeo')).toBeInTheDocument();
  });
});

describe('Parar a meio', () => {
  it('«Cancelar» responde logo, e a resposta que chega tarde deita-se fora', async () => {
    await entrar();
    escolher();
    fireEvent.click(botao('Cancelar'));
    expect(passo()).toBe('regras');
    expect(voz()).toBe('');
    expect(runs[0].signal.aborted).toBe(true);
    escolher();
    await acabar(BOM, runs[0]);
    expect(passo()).toBe('medir');
    await acabar(BOM, runs[1]);
    expect(passo()).toBe('resultado');
  });

  it('a app sai do ecrã: volta às regras, sem erro', async () => {
    await entrar();
    escolher();
    await act(async () => { runs[0].reject(Object.assign(new Error('cancelado'), { code: 'cancelado' })); });
    expect(passo()).toBe('regras');
    expect(voz()).toBe('');
  });

  it('desmontar a meio cancela a medição', async () => {
    const { unmount } = await entrar();
    escolher();
    unmount();
    expect(runs[0].signal.aborted).toBe(true);
    await acabar(BOM);
  });

  it('o «Voltar» recua um passo de cada vez: resultado, regras, persiana, exercício', async () => {
    await entrar();
    escolher();
    await acabar(BOM);
    const corpo = document.querySelector('.v2-tec').parentElement;
    corpo.scrollTop = 120;
    act(() => { closeTopOverlay(); });
    expect(passo()).toBe('regras');
    expect(corpo.scrollTop).toBe(0); // as regras começam pela primeira
    act(() => { closeTopOverlay(); });
    await waitFor(() => expect(screen.queryByTestId('tecnica-sheet')).toBeNull());
    expect(screen.getByTestId('howto-sheet')).toBeInTheDocument();
    // Sai do ecrã um instante antes de sair da pilha do «voltar»: com o foco de volta, já saiu das duas.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('tecnica-entrar')));
    act(() => { closeTopOverlay(); });
    await waitFor(() => expect(screen.queryByTestId('howto-sheet')).toBeNull());
    await waitFor(() => expect(closeTopOverlay()).toBe(false));
  });

  it('o «Voltar» a medir cancela', async () => {
    await entrar();
    escolher();
    act(() => { closeTopOverlay(); });
    expect(passo()).toBe('regras');
    expect(runs[0].signal.aborted).toBe(true);
  });
});

describe('O que se guarda', () => {
  it('«Guardar para a próxima vez»: só o ponto e o dia; aparece na persiana, sem o número daquele dia', async () => {
    await entrar();
    escolher();
    await acabar(BOM);
    fireEvent.click(botao('Guardar para a próxima vez'));
    await waitFor(() => expect(screen.queryByTestId('tecnica-sheet')).toBeNull());
    const [[chave, valor]] = Object.entries(localStorage).filter(([k]) => k.includes('tecnica'));
    expect(chave).toContain('u1');
    expect(JSON.parse(valor)).toEqual({ 'curl-biceps': { point: 'tempo', date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) } });
    const ultima = await screen.findByTestId('tecnica-ultima');
    expect(ultima).toHaveTextContent('Da última avaliaçãoDesce mais devagarConta até 2 na descida.');
    expect(ultima.textContent).not.toMatch(/Desceste|\{s\}/);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('tecnica-entrar')));
  });

  it('com a persiana aberta, segue a conta, o exercício e quem é tester', async () => {
    saveTechniqueAdvice('u1', 'curl-biceps', { point: 'tempo', date: '2026-12-20' });
    saveTechniqueAdvice('u1', 'agachamento', { point: 'agachamento_fundo', date: '2026-12-20' });
    const { rerender } = render(<HowToSheet name="Curl de bíceps" onClose={() => {}} />);
    expect(await screen.findByText('Desce mais devagar')).toBeInTheDocument();
    rerender(<HowToSheet name="Agachamento" onClose={() => {}} />);
    expect(await screen.findByText('Desce um pouco mais')).toBeInTheDocument();
    act(() => useAppStore.setState({ session: { user: { id: 'u2' } } }));
    expect(screen.queryByTestId('tecnica-ultima')).toBeNull();
    act(() => useAppStore.setState({ session: tester.session, profile: { id: 'u1' } }));
    expect(screen.queryByTestId('tecnica-ultima')).toBeNull();
    act(() => useAppStore.setState({ profile: tester.profile }));
    expect(await screen.findByText('Desce um pouco mais')).toBeInTheDocument();
  });

  it('sem nada a afinar não há o que guardar; e o conselho antigo sai quando esse ponto passa a estar bem', async () => {
    saveTechniqueAdvice('u1', 'curl-biceps', { point: 'curl_cima', date: '2026-12-20' });
    await entrar();
    escolher();
    await acabar({ ...BOM, points: BOM.points.slice(1) });
    expect(screen.queryByText('Guardar para a próxima vez')).toBeNull();
    expect(readTechniqueAdvice('u1', 'curl-biceps')).toBeNull();
  });
});

it('antes de abrir a câmara, o rascunho do treino já está gravado', async () => {
  const Registo = ({ series }) => { usePersistedFormDraft('ironcoach:ginasio-rascunho:nova', { series }); return null; };
  const { rerender } = render(<Registo series={2} />);
  await entrar();
  rerender(<Registo series={3} />); // a última série, há menos tempo do que a gravação espera
  let guardado;
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => { guardado = localStorage.getItem('ironcoach:ginasio-rascunho:nova'); });
  fireEvent.click(botao('Filmar'));
  expect(JSON.parse(guardado)).toMatchObject({ series: 3 });
});

describe('A parte da imagem que se mostra', () => {
  const dentro = (c, w, h) => { expect(c.x).toBeGreaterThanOrEqual(0); expect(c.y).toBeGreaterThanOrEqual(0); expect(c.x + c.w).toBeLessThanOrEqual(w + 1e-6); expect(c.y + c.h).toBeLessThanOrEqual(h + 1e-6); };
  it('ao alto: a largura toda, à altura das linhas, sem sair da imagem', () => {
    const c = cropAround(seg, 405, 720);
    expect(c.w).toBeCloseTo(405);
    dentro(c, 405, 720);
    expect(c.y).toBeLessThan(0.3 * 720);
    expect(c.y + c.h).toBeGreaterThan(0.5 * 720);
    dentro(cropAround([{ from: { x: 0.9, y: 0.9 }, to: { x: 1, y: 1 } }], 405, 720), 405, 720);
  });
  it('um corpo inteiro cabe, mesmo que sobre espaço aos lados; ao baixo, a altura toda', () => {
    const c = cropAround([{ from: { x: 0.5, y: 0.1 }, to: { x: 0.5, y: 0.95 } }], 405, 720);
    expect(c.y).toBeLessThanOrEqual(72);
    expect(c.y + c.h).toBeGreaterThanOrEqual(0.95 * 720);
    expect(cropAround(seg, 720, 405).h).toBeCloseTo(405);
    expect(Object.values(cropAround([], 405, 720)).every(Number.isFinite)).toBe(true);
  });
});
