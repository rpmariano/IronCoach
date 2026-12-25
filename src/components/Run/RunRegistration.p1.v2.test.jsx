import React from 'react';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import RunRegistration from './RunRegistration';
import { setDesignV2 } from '../../utils/designV2';
import { todayISO } from '../../lib/utils';

/* «Registar a prova» no Design v2 (P1): secções lisas com títulos em texto simples, a prova num
   bloco liso (sem pílulas nem a caixa do objetivo), o «Registar a prova» âmbar na ActionBar e,
   depois de gravar, o que acontece a seguir. Mocks de RunRegistration.test.jsx. */
vi.setConfig({ testTimeout: 15000 });

vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
vi.mock('@formulas/runRecord.ts', () => ({ runRecordMoment: () => null }));

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), updates: [] }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => ({
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }),
      update: (payload) => ({
        eq: (col, val) => { mocks.updates.push({ table, payload, id: val }); return Promise.resolve({ error: null }); },
      }),
    }),
    storage: {
      from: () => ({
        upload: (path) => Promise.resolve({ data: { path }, error: null }),
        createSignedUrl: (path) => Promise.resolve({ data: { signedUrl: `https://signed/${path}` }, error: null }),
        createSignedUrls: (paths) => Promise.resolve({ data: paths.map((p) => ({ signedUrl: `https://signed/${p}` })), error: null }),
        remove: () => Promise.resolve({ data: null, error: null }),
      }),
    },
  },
  invokeEdgeFunctionWithTimeout: (...args) => mocks.invoke(...args),
}));
vi.mock('../../lib/image', () => ({
  compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }),
}));

const PROFILE = { id: 'user-1' };
const PROVA = {
  id: 'race-1', name: 'Meia de Lisboa', date: todayISO(), location: 'Lisboa', distance_km: 21.0975,
  race_type: 'estrada', status: 'agendada', target_time: '1:52:00', target_pace_seconds_per_km: 318,
};
const entrarPeloPrefill = () => useAppStore.setState({
  profile: PROFILE, runs: [], raceEvents: [PROVA], shoes: [], coachPlans: [], coachPlanItems: [],
  runRacePrefill: { raceId: 'race-1' },
});

describe('Registar a prova · Design v2 (P1)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.invoke.mockReset().mockResolvedValue({ data: { run: { id: 'run-race-1' } }, error: null });
    mocks.updates.length = 0;
    act(() => setDesignV2(true));
  });
  afterEach(() => {
    act(() => setDesignV2(false));
  });

  it('a prova é um bloco liso: nome, data · local e os números em texto, sem pílulas nem caixa do objetivo', () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={vi.fn()} />);
    const bloco = screen.getByTestId('race-mode-header');
    expect(bloco.tagName).toBe('SECTION');
    expect(within(bloco).getByRole('heading', { name: 'A prova' })).toHaveClass('v2-label');
    expect(within(bloco).getByText('Meia de Lisboa')).toBeInTheDocument();
    expect(bloco).toHaveTextContent('Lisboa');
    expect(within(bloco).getByText('Distância').nextElementSibling).toHaveTextContent('Meia maratona');
    expect(within(screen.getByTestId('v2-runreg-objetivo')).getByText('Objetivo').nextElementSibling).toHaveTextContent('1:52:00');
    // Sem o cartão de vidro com brilho, sem pílulas com estilo inline.
    expect(bloco.querySelector('[style*="border-radius"]')).toBeNull();
    expect(bloco).not.toHaveTextContent('—');
  });

  it('os títulos das secções são texto simples (sem a etiqueta em maiúsculas), pela ordem de sempre', () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual')); // P2a: o manual abre por «Preencher à mão»
    const titulos = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
      .filter((t) => /^(A prova|O resultado|Como correu|Memórias|Diploma)$/.test(t));
    expect(titulos).toEqual(['A prova', 'O resultado', 'Como correu', 'Memórias']);
    const raiz = screen.getByTestId('run-race-mode');
    expect(raiz.querySelectorAll('.uppercase')).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'Do diploma (opcional)' })).toBeInTheDocument();
  });

  /* 20.ª crítica (área 3, P3 10): o modo prova era o único registo sem número nem ✓ nas secções. */
  it('as secções são passos numerados, e o resultado ganha o ✓ com o tempo oficial', () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    const passo = (titulo) => screen.getByRole('heading', { level: 2, name: titulo }).closest('section').querySelector('.v2-regsh-step');
    expect(passo('O resultado')).toHaveTextContent('1');
    expect(passo('Como correu')).toHaveTextContent('2');
    expect(passo('Memórias')).toHaveTextContent('3');
    // «Como correu» e «Memórias» dizem «opcional» na secção; o esforço não o repete.
    expect(screen.getByRole('heading', { level: 2, name: 'Como correu' }).closest('section')).toHaveTextContent('opcional');
    expect(screen.getByText('Esforço (1 a 10)')).toBeInTheDocument();
    expect(passo('O resultado')).not.toHaveAttribute('aria-label');
    fireEvent.change(screen.getByLabelText('Tempo oficial'), { target: { value: '1:50:00' } });
    expect(passo('O resultado')).toHaveAttribute('aria-label', 'Passo 1, preenchido');
  });

  it('o contrário: com um tempo oficial impossível, o resultado fica sem ✓', () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.change(screen.getByLabelText('Tempo oficial'), { target: { value: '0:10:00' } });
    const passo = screen.getByRole('heading', { level: 2, name: 'O resultado' }).closest('section').querySelector('.v2-regsh-step');
    expect(passo).not.toHaveAttribute('aria-label');
    expect(passo).toHaveTextContent('1');
  });

  /* Bloco C, revisão: o ✓ d'«O resultado» só com o passo todo sem erros, como no guardar (raceTimeBlock): o tempo
     pessoal e as posições também. */
  it.each([
    ['o tempo pessoal impossível', () => fireEvent.change(document.getElementById('rr-duracao'), { target: { value: '0:10:00' } })],
    ['a posição no escalão acima dos participantes', () => {
      fireEvent.change(document.getElementById('rr-participantes'), { target: { value: '100' } });
      fireEvent.change(document.getElementById('rr-pos-escalao'), { target: { value: '500' } });
    }],
  ])('com o tempo oficial certo e %s, o resultado fica sem ✓', (_n, erra) => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.change(screen.getByLabelText('Tempo oficial'), { target: { value: '1:50:00' } });
    const passo = () => screen.getByRole('heading', { level: 2, name: 'O resultado' }).closest('section').querySelector('.v2-regsh-step');
    expect(passo()).toHaveAttribute('aria-label', 'Passo 1, preenchido');
    erra();
    expect(passo()).not.toHaveAttribute('aria-label');
  });

  /* Geral, curtos, 2: o ✓ usa os mesmos erros que travam o «Guardar resultado», e não uma lista à parte: com a
     cadência 9999, a FC média 999 ou o ritmo máximo 99:99 dava ✓. */
  it.each([
    ['a cadência 9999', 'rr-cadencia-media-spm', '9999'],
    ['a FC média 999', 'rr-fc-media-bpm', '999'],
    ['o ritmo máximo 99:99', 'rr-pace-max-min-km', '99:99'],
  ])('com o tempo oficial certo e %s: sem ✓, como o campo que trava o «Guardar resultado»', async (_n, id, valor) => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.change(screen.getByLabelText('Tempo oficial'), { target: { value: '1:50:00' } });
    const passo = () => screen.getByRole('heading', { level: 2, name: 'O resultado' }).closest('section').querySelector('.v2-regsh-step');
    expect(passo()).toHaveAttribute('aria-label', 'Passo 1, preenchido');
    fireEvent.change(document.getElementById(id), { target: { value: valor } });
    expect(passo()).not.toHaveAttribute('aria-label');
    expect(document.getElementById(id)).toHaveAttribute('data-problem');
  });
  it('o contrário: com a cadência, a FC e o ritmo possíveis, o ✓ fica', () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    fireEvent.change(screen.getByLabelText('Tempo oficial'), { target: { value: '1:50:00' } });
    fireEvent.change(document.getElementById('rr-cadencia-media-spm'), { target: { value: '172' } });
    fireEvent.change(document.getElementById('rr-fc-media-bpm'), { target: { value: '158' } });
    fireEvent.change(document.getElementById('rr-pace-max-min-km'), { target: { value: '4:10' } });
    const passo = screen.getByRole('heading', { level: 2, name: 'O resultado' }).closest('section').querySelector('.v2-regsh-step');
    expect(passo).toHaveAttribute('aria-label', 'Passo 1, preenchido');
  });

  /* Bloco C, revisão, extra: no passo 3, «opcional» uma só vez (a etiqueta da secção); o texto começava por «Opcional.». */
  it('«Memórias» diz «opcional» uma só vez', () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    const sec = screen.getByRole('heading', { level: 2, name: /Memórias|Diploma/ }).closest('section');
    expect(sec.textContent.match(/opcional/gi)).toHaveLength(1);
    // O contrário: o resto do texto fica.
    expect(sec).toHaveTextContent(/juntas (tudo )?depois, no hub da prova/);
  });

  it('o resultado não tem caixas dentro: os grupos do relógio só com o título', () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual')); // P2a: o manual abre por «Preencher à mão»
    expect(screen.getByText('Fisiologia e relógio')).toBeInTheDocument();
    expect(screen.queryByText('Fisiologia & Relógio')).not.toBeInTheDocument();
    const zonas = screen.getByRole('group', { name: /Zonas de frequência cardíaca/ });
    expect(zonas.className).toBe('');
    const parciais = screen.getByRole('group', { name: /Parciais/ });
    expect(parciais.className).toBe('');
  });

  it('o «Registar a prova» vai embrulhado para ficar âmbar na ActionBar', () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={vi.fn()} />);
    const go = screen.getByTestId('v2-runreg-go');
    expect(within(go).getByRole('button', { name: /Guardar resultado/ })).toBeInTheDocument();
  });

  it('depois de gravar, diz o que acontece a seguir', async () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual')); // P2a: o manual abre por «Preencher à mão»
    fireEvent.change(screen.getByLabelText(/Tempo oficial/), { target: { value: '1:53:42' } });
    fireEvent.change(screen.getByPlaceholderText('00:00'), { target: { value: '1:53:50' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar resultado/ }));
    const confirmacao = await screen.findByTestId('record-confirmation');
    expect(confirmacao).toHaveAttribute('data-tone', 'race');
    expect(confirmacao).toHaveTextContent('Meia de Lisboa concluída · 1:53:42. A seguir analiso a prova e escrevo o balanço.');
  });

  it('na corrida normal, o v2 não leva o invólucro âmbar', () => {
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], runRacePrefill: null });
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual')); // P2a: o manual abre por «Preencher à mão»
    expect(screen.queryByTestId('v2-runreg-go')).not.toBeInTheDocument();
    // «Adicionar parcial» e «Adicionar zona» em texto normal (o AddButton punha-os em maiúsculas).
    for (const nome of [/Adicionar parcial/, /Adicionar zona/]) {
      expect(screen.getByRole('button', { name: nome })).not.toHaveClass('uppercase');
    }
  });

  // 19.ª crítica: juntar uma zona leva o foco a ela; remover leva-o à vizinha e, sem nenhuma, a «Adicionar zona».
  it('o foco nas zonas e nas parciais, ao juntar e ao remover', async () => {
    useAppStore.setState({ profile: PROFILE, runs: [], raceEvents: [], shoes: [], runRacePrefill: null });
    render(<RunRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    const espera = () => act(() => new Promise((r) => setTimeout(r, 5)));
    fireEvent.click(screen.getByRole('button', { name: /Adicionar zona/ }));
    fireEvent.click(screen.getByRole('button', { name: /Adicionar zona/ }));
    await espera();
    expect(screen.getByLabelText('Zona de FC na linha 2')).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Remover zona 1' }));
    await espera();
    expect(screen.getByRole('button', { name: 'Remover zona 1' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Remover zona 1' }));
    await espera();
    expect(screen.getByRole('button', { name: /Adicionar zona/ })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: /Adicionar parcial/ }));
    await espera();
    fireEvent.click(screen.getByRole('button', { name: 'Remover parcial 1' }));
    await espera();
    expect(screen.getByRole('button', { name: /Adicionar parcial/ })).toHaveFocus();
  });
});

describe('Registar a prova · v2 desligado', () => {
  beforeEach(() => {
    window.localStorage.clear();
    act(() => setDesignV2(false));
  });

  it('fica o desenho de sempre: etiquetas, o cartão da prova com pílulas e a caixa do objetivo', () => {
    entrarPeloPrefill();
    render(<RunRegistration onClose={vi.fn()} />);
    const cabecalho = screen.getByTestId('race-mode-header');
    expect(cabecalho.tagName).not.toBe('SECTION');
    expect(cabecalho).toHaveTextContent('Estes dados vêm da agenda. É lá que se mudam.');
    expect(within(cabecalho).getByText('Objetivo')).toBeInTheDocument();
    expect(screen.getByText('Do diploma (opcional)')).toHaveClass('uppercase');
    expect(screen.getByText('Fisiologia & Relógio')).toBeInTheDocument();
    expect(screen.queryByTestId('v2-runreg-go')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Adicionar parcial/ })).toHaveClass('uppercase');
  });
});
