import React from 'react';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import Perfil from './Perfil';

/* O Perfil no Design v2: secções planas (um painel, sem cartão dentro de cartão), títulos em
   texto simples, nada de rótulos maiúsculos escritos no código, e o «Guardar alterações» neutro
   (o âmbar é só da prova). Com o v2 desligado, a marcação de sempre. */

const mocks = vi.hoisted(() => ({ updates: [], hold: null }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: (payload) => {
        mocks.updates.push(payload);
        return { eq: () => mocks.hold || Promise.resolve({ error: null }) };
      },
      select: () => ({
        eq: () => ({
          order: () => Object.assign(Promise.resolve({ data: [], error: null }), {
            limit: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      }),
    }),
    auth: { signOut: () => Promise.resolve({ error: null }) },
  },
}));
vi.mock('../../lib/push', () => ({
  ensurePushSubscription: () => Promise.resolve({ ok: true, error: null }),
  forgetPushSubscriptionOnThisDevice: () => Promise.resolve(),
}));

const badge = (over) => ({
  key: 'x', name: 'X', rule: 'A regra.', familia: 'desempenho', cor: 'run', glifo: 'heart',
  state: 'empty', tier: null, ring: 0, centro: '0', centroAria: 'X', linha: null,
  count: 0, niveis: null, sessoes: [], indeterminadas: null, ...over,
});
vi.mock('../../utils/useBadges', () => ({
  default: () => ({
    badges: [
      badge({ key: 'z2', name: 'Mestre da Z2', state: 'won', ring: 1, centro: '94', count: 1, linha: '1 vez' }),
      badge({ key: 'esc', name: 'A Escalada', state: 'progress', ring: 0.5, linha: 'faltam 5 000 m para bronze' }),
    ],
    pending: [],
    marcarVistos: () => {},
  }),
}));

const PROFILE = {
  id: 'user-1', display_name: 'Atleta', gender: 'M', height_cm: 180, weight_kg: 81,
  calorie_goal: 2100, protein_goal: 155, protein_goal_set_by_coach: true, carbs_goal: 205, fat_goal: 71,
  water_goal_ml: 2500,
};

const NOTES = [
  { id: 'n1', category: 'limitacao_fisica', note: 'Tenho epicondilite.', source: 'coach' },
  { id: 'n2', category: 'preferencia_alimentar', note: 'Não como marisco.', source: 'athlete' },
];

beforeEach(() => {
  window.localStorage.clear();
  mocks.updates.length = 0;
  useAppStore.setState({
    profile: PROFILE,
    session: { user: { id: 'user-1', email: 'atleta@ironhealth.app' } },
    navGuard: null,
    activeTab: 'perfil',
    shoes: [], raceEvents: [], runs: [], coachPlans: [], coachPlanItems: [],
    coachNotes: NOTES,
  });
});
afterEach(() => { act(() => setDesignV2(false)); });

const ligarV2 = () => act(() => setDesignV2(true));
// O Armário (src/components/Armario) tem o seu próprio dono: fica fora destas verificações.
const paginasDoPerfil = (container) => [...container.querySelectorAll('.tab-swipe-page')]
  .filter((p) => p.querySelector('h2')?.textContent !== 'Armário');
const algumaTem = (container, sel) => paginasDoPerfil(container).some((p) => p.querySelector(sel));

describe('Perfil — Design v2', () => {
  it('as secções são painéis planos com o título em texto simples; nenhum cartão antigo fica', () => {
    ligarV2();
    const { container } = render(<Perfil />);
    expect(algumaTem(container, '.module-card-contrast')).toBe(false);
    const titulos = [...container.querySelectorAll('h3.v2-sec-h')].map((h) => h.textContent);
    expect(titulos).toEqual(expect.arrayContaining([
      'As tuas metas', 'Objetivos corporais', 'Nutrição e água', 'Notificações',
      'Restrições alimentares', 'Memória da Carol', 'Badges de treino',
    ]));
    // Nenhuma secção dentro de outra.
    expect(container.querySelector('.v2-perfil-sec .v2-perfil-sec')).toBeNull();
  });

  /* 5.ª crítica: «Pessoal» aparecia duas vezes (o separador e um h3 à vista). Fica o separador e o
     h2 só para o leitor de ecrã. */
  it('«Pessoal» à vista só no separador; o h2 da página diz «Sobre ti»', () => {
    ligarV2();
    const { container } = render(<Perfil />);
    expect([...container.querySelectorAll('h3')].some((h) => h.textContent === 'Pessoal')).toBe(false);
    const h2s = [...container.querySelectorAll('h2')].map((h) => h.textContent);
    expect(h2s).not.toContain('Pessoal');
    expect(h2s[0]).toBe('Sobre ti');
  });

  it('nada de maiúsculas espaçadas nem gradientes escritos no código', () => {
    ligarV2();
    const { container } = render(<Perfil />);
    expect(paginasDoPerfil(container).length).toBe(4);
    expect(algumaTem(container, '.uppercase')).toBe(false);
    expect(algumaTem(container, '[class*="tracking-"]')).toBe(false);
    // Os números dos anéis (BadgeRing, partilhado) apertam-se com tracking negativo: não é um rótulo.
    const espacadas = paginasDoPerfil(container)
      .flatMap((p) => [...p.querySelectorAll('[style*="letter-spacing"]')])
      .filter((e) => !String(e.style.letterSpacing).startsWith('-'));
    expect(espacadas.map((e) => e.outerHTML.slice(0, 160))).toEqual([]);
    expect(algumaTem(container, '[style*="gradient"]')).toBe(false);
    expect(algumaTem(container, '[style*="box-shadow"]')).toBe(false);
  });

  it('a meta da Carol leva o nome dela em texto, sem pílula', () => {
    ligarV2();
    render(<Perfil />);
    const tag = screen.getByTitle('Meta definida pela Carol');
    expect(tag).toHaveClass('v2-perfil-carol-tag');
    expect(tag).toHaveTextContent('Carol');
  });

  it('o «Guardar alterações» é neutro (o primário .v2-btn, a tinta), não âmbar, e largura toda', () => {
    ligarV2();
    render(<Perfil />);
    const guardar = screen.getByRole('button', { name: /Guardar alterações/ });
    // r32, lote 3: o Button devolve a classe do papel; sem estilo inline nem gradiente.
    expect(guardar).toHaveClass('v2-btn', 'w-full');
    expect(guardar).not.toHaveClass('is-race');
    expect(guardar.getAttribute('style') || '').not.toMatch(/mod-prova|background/);
  });

  it('o «Guardar alterações» desativado: na v1 como era; no v2 o motivo só para o leitor de ecrã', () => {
    const v1 = render(<Perfil />);
    let guardar = screen.getByRole('button', { name: /Guardar alterações/ });
    expect(guardar).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByTestId('perfil-save-hint')).toBeNull();
    expect(screen.getByTestId('action-bar')).toContainElement(guardar);
    v1.unmount();

    ligarV2();
    render(<Perfil />);
    guardar = screen.getByRole('button', { name: /Guardar alterações/ });
    expect(guardar).toHaveAttribute('aria-disabled', 'true');
    const hint = screen.getByTestId('perfil-save-hint');
    expect(hint).toHaveTextContent('Sem alterações para guardar');
    expect(hint).toHaveClass('sr-only');
    expect(guardar).toHaveAttribute('aria-describedby', 'perfil-save-hint');
  });

  it('as entradas da Vitrina e da Carol são a .v2-row solta: sem avatar, sem estilos inline, subtítulo do .v2-row-s (lote 5)', () => {
    ligarV2();
    render(<Perfil />);
    const linhas = [
      screen.getByTestId('perfil-privacidade-tabelas'),
      screen.getByRole('button', { name: /Rever o arranque com a Carol/ }),
      screen.getByRole('button', { name: /Ver tutorial da app/ }),
    ];
    for (const l of linhas) {
      expect(l).toHaveClass('v2-row', 'is-solo');
      expect(l).not.toHaveAttribute('style');
      // Nada de avatares nem quadrados com tinta; o texto sem os 13,5/800 inline.
      expect(l.querySelector('img, div')).toBeNull();
      expect(l.querySelector('[style*="font-size"], [style*="font-weight"]')).toBeNull();
      expect(l.querySelector('.v2-row-t')).not.toBeNull();
      expect(l.querySelector('.v2-row-s')).not.toBeNull();
      expect(l.querySelector('svg.lucide-chevron-right')).not.toBeNull();
    }
  });

  it('as linhas dos badges e as notas da memória não são caixas dentro do painel', () => {
    ligarV2();
    render(<Perfil />);
    const card = screen.getByTestId('badges-card');
    for (const id of ['badges-progresso', 'badges-por-ganhar']) {
      const l = within(card).getByTestId(id);
      expect(l).toHaveClass('v2-row', 'is-line');
      expect(l.querySelector('.v2-row-t')).not.toBeNull();
      expect(l.querySelector('[class*="text-[12px]"]')).toBeNull();
    }
    expect(within(card).getByText('1 de 2')).toHaveClass('v2-perfil-count');

    const nota = screen.getByText('Tenho epicondilite.').closest('.v2-perfil-item');
    expect(nota).toHaveClass('is-carol');
    expect(nota).not.toHaveAttribute('style');
  });

  it('os interruptores das notificações são o .v2-pfs-switch, sem a pílula do Tailwind (lote 4 do r32)', () => {
    ligarV2();
    useAppStore.setState({ profile: { ...PROFILE, water_reminder_enabled: true } });
    render(<Perfil />);
    const agua = screen.getByRole('switch', { name: /Lembretes de água/ });
    expect(agua).toBeChecked();
    expect(agua.closest('label')).toHaveClass('v2-pfs-switch');
    const carol = screen.getByRole('switch', { name: /Notificações da Carol/ });
    expect(carol.closest('label')).toHaveAttribute('data-testid', 'perfil-carol-push');
    const boas = screen.getByRole('switch', { name: /Boas-vindas ao abrir a app/ });
    expect(boas).toBeChecked();
    fireEvent.click(boas);
    expect(screen.getByRole('switch', { name: /Boas-vindas ao abrir a app/ })).not.toBeChecked();
    const notif = screen.getByTestId('perfil-notificacoes');
    expect(notif.querySelector('[class*="rounded-full"]')).toBeNull();
    expect(notif.querySelector('[aria-pressed][class*="w-11"]')).toBeNull();
  });

  it('os separadores do Perfil são o seletor plano (.v2-seg), o escolhido com .is-on (lote 4 do r32)', () => {
    ligarV2();
    render(<Perfil />);
    const seg = screen.getByTestId('subnav');
    expect(seg).toHaveClass('v2-seg');
    expect(seg.getAttribute('style')).toBeNull();
    const pessoal = within(seg).getByRole('tab', { name: 'Pessoal' });
    expect(pessoal).toHaveClass('is-on');
    expect(pessoal).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(within(seg).getByRole('tab', { name: 'Metas' }));
    expect(within(seg).getByRole('tab', { name: 'Metas' })).toHaveClass('is-on');
    expect(within(seg).getByRole('tab', { name: 'Pessoal' })).not.toHaveClass('is-on');
  });

  it('Pessoal separa os dados da pessoa do aspeto e da conta, por títulos (12.ª crítica)', () => {
    ligarV2();
    render(<Perfil />);
    const dados = screen.getByRole('heading', { level: 2, name: 'Sobre ti' });
    const conta = screen.getByRole('heading', { level: 2, name: 'Aspeto e conta' });
    const antes = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(antes(dados, document.getElementById('perfil-nome'))).toBe(true);
    expect(antes(document.getElementById('perfil-onde-treinas') || document.getElementById('perfil-nome'), conta)).toBe(true);
    expect(antes(conta, screen.getByTestId('perfil-aspeto'))).toBe(true);
    expect(antes(conta, screen.getByTestId('perfil-sign-out'))).toBe(true);
  });

  /* 6.ª crítica, P2: as páginas escondidas do carrossel continuavam no Tab (18 controlos fora do ecrã). */
  it('as páginas são tabpanels ligados aos separadores, e só a ativa fica fora de inert', () => {
    ligarV2();
    render(<Perfil />);
    const seg = screen.getByTestId('subnav');
    const tabs = within(seg).getAllByRole('tab');
    const paineis = document.querySelectorAll('.tab-swipe-page');
    expect(paineis.length).toBe(tabs.length);
    for (const tab of tabs) {
      const painel = document.getElementById(tab.getAttribute('aria-controls'));
      expect(painel, tab.textContent).not.toBeNull();
      expect(painel).toHaveAttribute('role', 'tabpanel');
      expect(painel).toHaveAttribute('aria-labelledby', tab.id);
      expect(painel.hasAttribute('inert'), tab.textContent).toBe(tab.getAttribute('aria-selected') !== 'true');
    }
    fireEvent.click(within(seg).getByRole('tab', { name: 'Metas' }));
    const metas = document.getElementById(within(seg).getByRole('tab', { name: 'Metas' }).getAttribute('aria-controls'));
    expect(metas.hasAttribute('inert')).toBe(false);
    const pessoal = document.getElementById(within(seg).getByRole('tab', { name: 'Pessoal' }).getAttribute('aria-controls'));
    expect(pessoal.hasAttribute('inert')).toBe(true);
  });

  it('os rótulos dos formulários são do .v2-pfs-field, sem os 11 px da v1 (lote 4 do r32)', () => {
    ligarV2();
    const { container } = render(<Perfil />);
    for (const id of ['perfil-nome', 'perfil-nascimento', 'perfil-fc-repouso', 'perfil-calorias', 'perfil-goal-weight_kg', 'perfil-goals-target-date']) {
      const label = container.querySelector(`label[for="${id}"]`);
      expect(label, id).not.toBeNull();
      expect(label.parentElement).toHaveClass('v2-pfs-field');
      expect(label.className).not.toMatch(/text-\[11px\]/);
    }
    expect(container.querySelector('[data-screen="perfil"] label[class*="text-[11px]"]')).toBeNull();
    // A ajuda de um campo é a .v2-pfs-field-h.
    expect(screen.getByText(/Mede ao acordar/)).toHaveClass('v2-pfs-field-h');
  });

  // 19.ª crítica, P2: o filete branco a 10% tapava o contorno do campo; nas Metas ficavam sem contorno no Claro.
  it('os campos das Metas têm o contorno dos de Pessoal', () => {
    ligarV2();
    const { container } = render(<Perfil />);
    for (const id of ['perfil-goal-weight_kg', 'perfil-calorias']) {
      const campo = container.querySelector(`#${id}`);
      expect(campo.style.border, id).toBe('');
      expect(campo.className, id).toMatch(/border-\[var\(--border-control\)\]/);
    }
  });

  it('«Guardar alterações» desligado é só o :disabled comum: a .v2-btn sem fundo próprio', () => {
    ligarV2();
    render(<Perfil />);
    const guardar = screen.getByRole('button', { name: /Guardar alterações/ });
    expect(guardar).toHaveAttribute('aria-disabled', 'true');
    expect(guardar).toHaveClass('v2-btn');
    expect(guardar.className).not.toMatch(/bg-|opacity-/);
    expect(guardar.getAttribute('style') || '').not.toMatch(/background|opacity/);
  });

  it('metas que não batem com as calorias: avisa, e o guardar continua livre (13.ª crítica, P3)', () => {
    ligarV2();
    render(<Perfil />);
    fireEvent.click(screen.getByRole('tab', { name: /Metas/ }));
    expect(screen.queryByTestId('perfil-macros-nota')).toBeNull();
    fireEvent.change(screen.getByDisplayValue('2100'), { target: { value: '1500' } });
    expect(screen.getByTestId('perfil-macros-nota')).toHaveTextContent(/mais do que as 1.500 kcal da meta/);
    expect(screen.getByRole('button', { name: /Guardar alterações/ })).toBeEnabled();
  });

  it('guardar continua a funcionar', async () => {
    ligarV2();
    render(<Perfil />);
    fireEvent.click(screen.getByRole('tab', { name: /Metas/ }));
    fireEvent.change(screen.getByDisplayValue('2100'), { target: { value: '2222' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));
    });
    expect(mocks.updates).toEqual([{ calorie_goal: 2222 }]);
  });
});

/* 16.ª crítica, P2: a gravar, o botão desativava-se e o foco caía no body. */
describe('Perfil — o foco a gravar', () => {
  it('o «Guardar alterações» fica com o foco enquanto grava, e um segundo toque não grava outra vez', async () => {
    ligarV2();
    let soltar;
    mocks.hold = new Promise((r) => { soltar = () => r({ error: null }); });
    render(<Perfil />);
    fireEvent.click(screen.getByRole('tab', { name: /Metas/ }));
    fireEvent.change(screen.getByDisplayValue('2100'), { target: { value: '2222' } });
    const guardar = screen.getByRole('button', { name: /Guardar alterações/ });
    guardar.focus();
    await act(async () => { fireEvent.click(guardar); });
    expect(guardar).toHaveFocus();
    expect(guardar).not.toBeDisabled();
    expect(guardar).toHaveAttribute('aria-disabled', 'true');
    await act(async () => { fireEvent.click(guardar); });
    expect(mocks.updates).toHaveLength(1);
    await act(async () => { soltar(); await mocks.hold; });
    mocks.hold = null;
    expect(document.activeElement).not.toBe(document.body);
  });
  // Revisão do 16.º lote, B4: dois toques no mesmo instante, antes de o estado mudar.
  it('dois toques no mesmo instante gravam uma vez só', async () => {
    ligarV2();
    let soltar;
    mocks.updates.length = 0;
    mocks.hold = new Promise((r) => { soltar = () => r({ error: null }); });
    render(<Perfil />);
    fireEvent.click(screen.getByRole('tab', { name: /Metas/ }));
    fireEvent.change(screen.getByDisplayValue('2100'), { target: { value: '2222' } });
    const guardar = screen.getByRole('button', { name: /Guardar alterações/ });
    await act(async () => { fireEvent.click(guardar); fireEvent.click(guardar); });
    expect(mocks.updates).toHaveLength(1);
    await act(async () => { soltar(); await mocks.hold; });
    mocks.hold = null;
  });
});

describe('Perfil — Design v2 desligado', () => {
  it('mantém a marcação de sempre: cartões, pílula da Carol e o Guardar âmbar', () => {
    const { container } = render(<Perfil />);
    expect(container.querySelector('.v2-perfil-sec')).toBeNull();
    expect(container.querySelectorAll('.module-card-contrast').length).toBeGreaterThan(3);
    expect(screen.getByTitle('Meta definida pela Carol')).toHaveClass('uppercase');
    expect(screen.getByRole('button', { name: /Guardar alterações/ }).getAttribute('style')).toContain('var(--mod-prova)');
    expect(screen.getByTestId('perfil-privacidade-tabelas')).toHaveAttribute('style');
  });
});

/* 21.ª crítica, n.º 1 e 12: com o perfil ainda a carregar, os campos apareciam vazios e editáveis; e a Memória da
   Carol dizia «Ainda sem notas» antes de as ler. */
describe('Perfil — a carregar', () => {
  afterEach(() => useAppStore.setState({ dataPending: false, loadedSlices: {}, coachNotesReadFor: null }));

  it('até o perfil chegar: «A carregar…» nas páginas com campos, e nenhum campo à vista', () => {
    ligarV2();
    useAppStore.setState({ dataPending: true, loadedSlices: {} });
    render(<Perfil />);
    for (const k of ['pessoal', 'metas', 'coach']) expect(screen.getByTestId(`perfil-loading-${k}`)).toHaveAttribute('aria-busy', 'true');
    // O Armário (as sapatilhas e os exercícios) não tem campos do perfil.
    const doPerfil = (els) => els.filter((e) => e.closest('.tab-swipe-page')?.querySelector('h2')?.textContent !== 'Armário');
    expect(doPerfil(screen.queryAllByRole('textbox'))).toHaveLength(0);
    expect(doPerfil(screen.queryAllByRole('spinbutton'))).toHaveLength(0);
  });

  /* Revisão de 77a398b4 (bloqueador): com o perfil que não chega, Pessoal, Metas e Carol ficavam em «A carregar…» e
     desapareciam a conta, o tema, a Memória e o acesso da assistente. Um teste por cenário. */
  const contaAVista = () => {
    expect(screen.getByRole('button', { name: /Terminar sessão/ })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Descarregar os meus dados' })).toBeVisible();
    expect(screen.getByRole('button', { name: /Apagar a conta/ })).toBeVisible();
    expect(screen.getByRole('button', { name: /Acrescentar um facto/ })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Gerar acesso' })).toBeVisible();
  };
  const semCamposDoPerfil = () => {
    const doPerfil = (els) => els.filter((e) => e.closest('.tab-swipe-page')?.querySelector('h2')?.textContent !== 'Armário');
    expect(doPerfil(screen.queryAllByRole('textbox'))).toHaveLength(0);
    expect(doPerfil(screen.queryAllByRole('spinbutton'))).toHaveLength(0);
  };
  it('a carregar (pedido preso): a conta, a Memória e a assistente à vista; os campos não', () => {
    ligarV2();
    useAppStore.setState({ dataPending: true, loadedSlices: {}, profile: null });
    render(<Perfil />);
    contaAVista();
    semCamposDoPerfil();
  });
  it('o perfil falhou (500, 401, sem rede): sem «A carregar…», sem campos, e a conta à vista', () => {
    ligarV2();
    useAppStore.setState({ dataPending: true, loadedSlices: {}, failedSlices: { profile: true }, profile: null });
    render(<Perfil />);
    for (const k of ['pessoal', 'metas', 'coach']) expect(screen.queryByTestId(`perfil-loading-${k}`)).toBeNull();
    contaAVista();
    semCamposDoPerfil();
    useAppStore.setState({ failedSlices: {} });
  });
  it('o carregamento acabou sem perfil (sem linha em profiles): sem «A carregar…», sem campos, e a conta à vista', () => {
    ligarV2();
    useAppStore.setState({ dataPending: false, loadedSlices: {}, profile: null });
    render(<Perfil />);
    for (const k of ['pessoal', 'metas', 'coach']) expect(screen.queryByTestId(`perfil-loading-${k}`)).toBeNull();
    contaAVista();
    semCamposDoPerfil();
  });

  // Revisão de 3d4bf6bc: um perfil sem id (juntado em memória) não conta como lido.
  it('um perfil sem id: os campos ficam escondidos, sem «A carregar…», e guardar não grava', async () => {
    ligarV2();
    useAppStore.setState({ profile: { display_name: 'Atleta', coach_intervention_status: 'needed' }, dataPending: false });
    render(<Perfil />);
    expect(screen.getByLabelText('Nome')).not.toBeVisible();
    expect(screen.queryByText('A carregar…')).toBeNull();
    expect(screen.getByRole('button', { name: /Terminar sessão/ })).toBeInTheDocument();
    expect(mocks.updates).toHaveLength(0);
  });

  // Revisão de 77a398b4: sem o perfil, guardar criava um perfil só com os campos mexidos.
  it('com alterações e o perfil perdido entretanto, «Guardar alterações» não grava', async () => {
    ligarV2();
    render(<Perfil />);
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Outro nome' } });
    act(() => useAppStore.setState({ profile: null, failedSlices: { profile: true } }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar alterações/ }));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(mocks.updates).toHaveLength(0);
    expect(useAppStore.getState().profile).toBeNull();
    useAppStore.setState({ failedSlices: {} });
  });

  it('o contrário: com o perfil lido, os campos e sem «A carregar…»', () => {
    ligarV2();
    useAppStore.setState({ dataPending: true, loadedSlices: { profile: true } });
    render(<Perfil />);
    expect(screen.queryByTestId('perfil-loading-pessoal')).toBeNull();
    expect(screen.queryAllByRole('textbox').length).toBeGreaterThan(0);
  });

  it('a Memória: sem as notas lidas, «A carregar…»; lidas e sem nenhuma, «Ainda sem notas»', async () => {
    ligarV2();
    useAppStore.setState({ coachNotes: [], coachNotesReadFor: null, reloadCoachNotes: () => Promise.resolve([]) });
    const r = render(<Perfil />);
    expect(screen.getByTestId('coach-memory-loading')).toBeInTheDocument();
    expect(screen.queryByText(/Ainda sem notas/)).toBeNull();
    act(() => { useAppStore.setState({ coachNotesReadFor: 'user-1' }); });
    expect(screen.queryByTestId('coach-memory-loading')).toBeNull();
    expect(screen.getByText(/Ainda sem notas/)).toBeInTheDocument();
    r.unmount();
  });
});

