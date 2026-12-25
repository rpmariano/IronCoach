import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { ToastProvider, useToast } from './ToastProvider';
import RunRegistration from '../Run/RunRegistration';
import BodyRegistration from '../Body/BodyRegistration';
import GymRegistration from '../Gym/GymRegistration';
import RunAgenda from '../Run/RunAgenda';
import MealRegistration from '../Nutrition/MealRegistration';
import { FieldInput } from './registration/Field';

/* 19.ª crítica: os P2 de dados e os temas transversais (mesmos mocks da 17.ª).
   formulários, e uma só forma de dizer que a gravação falhou. */
vi.mock('./ReportIssueButton', () => ({ default: () => null }));
vi.mock('./BugNotificationsHandler', () => ({ default: () => null }));
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), write: vi.fn() }));
vi.mock('../../lib/supabase', () => {
  const falha = { data: null, error: { message: 'Failed to fetch' } };
  const q = (escrita = false) => {
    const o = {};
    for (const m of ['select', 'eq', 'order', 'limit', 'gte', 'lte', 'in', 'is', 'not', 'neq']) o[m] = () => o;
    for (const m of ['single', 'maybeSingle']) o[m] = async () => (escrita ? falha : { data: null, error: null });
    for (const m of ['update', 'insert', 'upsert', 'delete']) o[m] = (...a) => { mocks.write(m, ...a); return q(true); };
    o.then = (r, j) => Promise.resolve(escrita ? falha : { data: [], error: null }).then(r, j);
    return o;
  };
  return {
    supabase: { from: () => q(), rpc: async () => ({ data: [], error: null }), auth: { getSession: async () => ({ data: { session: null } }) }, storage: { from: () => ({ list: async () => ({ data: [] }) }) } },
    invokeEdgeFunctionWithTimeout: (...a) => mocks.invoke(...a),
  };
});

beforeEach(() => {
  window.localStorage.clear();
  mocks.invoke.mockReset().mockResolvedValue({ data: null, error: 'Falhou.' });
  mocks.write.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  useAppStore.setState({
    profile: { id: 'u1', display_name: 'Atleta', gender: 'M', height_cm: 180, weight_kg: 81 }, session: { user: { id: 'u1', email: 'a@b.pt' } },
    runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], coachPlans: [], coachPlanItems: [], shoes: [], coachNotes: [], pantryFoods: [],
    activeTab: 'home', openCreationMode: null, navGuard: null, editingRaceId: null, editingRunId: null, planItemPrefill: null, runRacePrefill: null,
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); act(() => setDesignV2(false)); vi.restoreAllMocks(); vi.useRealTimers(); });

const monta = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
const el = (id) => document.getElementById(id);
const escreve = (e, value) => fireEvent.change(e, { target: { value } });
const css = (p) => readFileSync(resolve(process.cwd(), p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');


describe('A3-2 · a hora de hoje que ainda não chegou, na corrida e no treino', () => {
  it.each([
    ['corrida', () => { monta(<RunRegistration onClose={() => {}} />); fireEvent.click(screen.getByTestId('v2-reg-manual')); return el('rr-hora-da-corrida'); }],
    ['treino', () => { monta(<GymRegistration onClose={() => {}} />); const m = screen.queryByTestId('gym-reg-manual'); if (m) fireEvent.click(m); return screen.getByLabelText('Hora do treino'); }],
  ])('%s: 23:50 com o relógio nas 12:07 diz-se no campo', (_, abrir) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const d = new Date(); d.setHours(12, 7, 0, 0); vi.setSystemTime(d);
    const hora = abrir();
    fireEvent.change(hora, { target: { value: '23:50' } });
    fireEvent.blur(hora);
    expect(hora).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Esta hora ainda não chegou. Escolhe uma hora até agora.')).toBeInTheDocument();
  });
});

describe('A3-3 · as zonas de FC dizem-se na linha', () => {
  const abre = () => {
    monta(<RunRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    escreve(el('rr-duracao'), '50:00');
    fireEvent.click(screen.getByTestId('v2-reg-step5').querySelector('summary'));
    fireEvent.click(screen.getByRole('button', { name: /Adicionar zona/ }));
    fireEvent.click(screen.getByRole('button', { name: /Adicionar zona/ }));
  };
  it('minutos sem zona: pede a zona (antes desapareciam ao guardar)', () => {
    abre();
    escreve(el('rr-zona-min-0'), '12');
    fireEvent.blur(el('rr-zona-min-0'));
    expect(screen.getByText('Escolhe a zona destes minutos.')).toBeInTheDocument();
  });
  it('a mesma zona duas vezes e a soma acima da corrida', () => {
    abre();
    escreve(screen.getByLabelText('Zona de FC na linha 1'), '2');
    escreve(screen.getByLabelText('Zona de FC na linha 2'), '2');
    escreve(el('rr-zona-min-0'), '40');
    escreve(el('rr-zona-min-1'), '300');
    fireEvent.blur(el('rr-zona-min-1'));
    expect(screen.getByText('A Z2 já está noutra linha.')).toBeInTheDocument();
    escreve(screen.getByLabelText('Zona de FC na linha 2'), '3');
    fireEvent.blur(el('rr-zona-min-1'));
    expect(screen.getByText('As zonas somam 340 min, mais do que a corrida (50 min).')).toBeInTheDocument();
  });
  // Revisão da 19.ª, médio 19: à mão, até à duração mais a folga (5 min aqui) só se avisa, sem travar.
  it('a soma um pouco acima da duração só avisa; bem acima trava', () => {
    abre();
    escreve(screen.getByLabelText('Zona de FC na linha 1'), '2');
    escreve(screen.getByLabelText('Zona de FC na linha 2'), '3');
    escreve(el('rr-zona-min-0'), '40');
    escreve(el('rr-zona-min-1'), '14');
    fireEvent.blur(el('rr-zona-min-1'));
    expect(screen.getByTestId('rr-zonas-aviso')).toHaveTextContent('As zonas somam 54 min, mais do que a corrida (50 min).');
    expect(el('rr-zona-min-1')).not.toHaveAttribute('aria-invalid', 'true');
    escreve(el('rr-zona-min-1'), '20');
    fireEvent.blur(el('rr-zona-min-1'));
    expect(screen.queryByTestId('rr-zonas-aviso')).toBeNull();
    expect(el('rr-zona-min-1')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('A4-4 · uma medida que não se lê, com as «Outras medidas» fechadas', () => {
  it('não se guarda sem ela: diz-se, abre a secção e leva o foco ao campo', async () => {
    monta(<BodyRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('body-reg-manual'));
    escreve(el('br-weight_kg'), '80');
    fireEvent.click(screen.getByTestId('body-reg-others'));
    escreve(el('br-body_fat_pct'), '14.2.1');
    fireEvent.click(screen.getByTestId('body-reg-others'));
    expect(el('br-body_fat_pct')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Guardar avaliação/ }));
    await waitFor(() => expect(el('br-body_fat_pct')).not.toBeNull());
    expect(screen.getAllByText(/Gordura corporal:/).length).toBeGreaterThan(0);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});

describe('A6-9 · a prova do arranque recusada pelo servidor', () => {
  it('o formulário diz porquê e traz o nível já dito', async () => {
    useAppStore.setState({ racePrefill: {
      new_id: 'p-1', name: 'Meia de Lisboa', date: '2027-03-08', distance_km: '21.1', race_type: 'estrada', location: 'Lisboa',
      target_time: '1:45:00', experience_level: 'medio', notice: 'Não consegui guardar a prova. Confirma os dados e guarda outra vez.',
    } });
    monta(<RunAgenda onClose={() => {}} />);
    expect(await screen.findByTestId('race-prefill-notice')).toHaveTextContent('Não consegui guardar a prova. Confirma os dados e guarda outra vez.');
    expect(el('ra-nivel-para-esta-prova')).toHaveValue('medio');
    expect(el('ra-nome-da-prova')).toHaveValue('Meia de Lisboa');
  });
});

describe('A6-5 · voltar ao topo do conteúdo não fecha a folha', () => {
  it('a distância do arrasto conta desde que o conteúdo chega ao topo', async () => {
    const { Sheet } = await import('./Sheet');
    const onClose = vi.fn();
    monta(<Sheet title="Calculadora" onClose={onClose} testId="folha"><div style={{ height: 2000 }}>conteúdo</div></Sheet>);
    const painel = screen.getByTestId('folha');
    const corpo = painel.querySelector('.overflow-y-auto') || [...painel.querySelectorAll('div')].find((d) => d.scrollHeight >= 0 && d !== painel);
    const toque = (type, y) => fireEvent[type](painel, { touches: [{ clientY: y }] });
    corpo.scrollTop = 190;
    toque('touchStart', 300);
    toque('touchMove', 400); // o conteúdo ainda a descer até ao topo: não é arrasto
    corpo.scrollTop = 10;
    toque('touchMove', 480); // o último passo do conteúdo (o scroll aplica-se depois do toque)
    corpo.scrollTop = 0;
    toque('touchMove', 510); // 30 px desde o topo; 210 desde o início do toque
    toque('touchEnd', 510);
    await new Promise((r) => setTimeout(r, 400));
    expect(onClose).not.toHaveBeenCalled();
  });
});

/* Revisão da análise ao guardar (bloqueava): no Sheet, o toque que começa a meio do texto nunca arrasta, mesmo que um
   só gesto passe o topo 200 px. A pega e o cabeçalho continuam a arrastar. */
describe('Sheet · o toque que começa a meio do texto', () => {
  const montaFolha = async (onClose) => {
    const { Sheet } = await import('./Sheet');
    monta(<Sheet title="Calculadora" onClose={onClose} testId="folha"><div data-testid="dentro" style={{ height: 2000 }}>conteúdo</div></Sheet>);
    const painel = screen.getByTestId('folha');
    return { painel, corpo: painel.querySelector('.v2-sh-body'), dentro: screen.getByTestId('dentro') };
  };
  it('um só gesto que passa o topo 200 px não fecha', async () => {
    const onClose = vi.fn();
    const { corpo, dentro } = await montaFolha(onClose);
    const toque = (type, y) => fireEvent[type](dentro, { touches: [{ clientY: y }] });
    corpo.scrollTop = 300;
    toque('touchStart', 100);
    toque('touchMove', 150);
    corpo.scrollTop = 0;
    toque('touchMove', 250);
    toque('touchMove', 450);
    toque('touchEnd', 450);
    await new Promise((r) => setTimeout(r, 400));
    expect(onClose).not.toHaveBeenCalled();
  });
  it('o contrário: com o texto no topo, o toque dentro dele arrasta e fecha', async () => {
    const onClose = vi.fn();
    const { corpo, dentro } = await montaFolha(onClose);
    corpo.scrollTop = 0;
    const toque = (type, y) => fireEvent[type](dentro, { touches: [{ clientY: y }] });
    toque('touchStart', 100);
    toque('touchMove', 200);
    toque('touchEnd', 200);
    await waitFor(() => expect(onClose).toHaveBeenCalled(), { timeout: 1500 });
  });
});

/* Revisão de 9f4d4b8b, 5 e 6, no Sheet e no PremiumModal: a pega e o cabeçalho arrastam sempre, mesmo com o texto
   rolado; uma zona que rola por dentro e não está no topo não deixa arrastar; um segundo dedo não volta a armar. */
describe.each([
  ['Sheet', async (onClose) => {
    const { Sheet } = await import('./Sheet');
    monta(<Sheet title="Calculadora" onClose={onClose} testId="folha"><div data-testid="zona" style={{ overflowY: 'auto', height: 100 }}><div data-testid="dentro" style={{ height: 2000 }}>conteúdo</div></div></Sheet>);
    const painel = screen.getByTestId('folha');
    return { corpo: painel.querySelector('.v2-sh-body'), cabeca: screen.getByText('Calculadora') };
  }],
  ['PremiumModal', async (onClose) => {
    const { default: PremiumModal } = await import('./PremiumModal');
    monta(<PremiumModal isOpen onClose={onClose} title="Análise"><div data-testid="zona" style={{ overflowY: 'auto', height: 100 }}><div data-testid="dentro" style={{ height: 2000 }}>conteúdo</div></div></PremiumModal>);
    const dialogo = screen.getByRole('dialog');
    return { corpo: dialogo.querySelector('.data-form'), cabeca: screen.getByRole('heading', { name: 'Análise' }) };
  }],
])('%s · a pega, as zonas por dentro e o segundo dedo', (_n, monte) => {
  const toque = (alvo, type, ys) => fireEvent[type](alvo, { touches: ys.map((clientY) => ({ clientY })) });
  const fechou = async (onClose, sim) => {
    if (sim) await waitFor(() => expect(onClose).toHaveBeenCalled(), { timeout: 1500 });
    else { await new Promise((r) => setTimeout(r, 450)); expect(onClose).not.toHaveBeenCalled(); }
  };
  it('com o texto rolado, um toque que nasce no cabeçalho arrasta e fecha', async () => {
    const onClose = vi.fn();
    const { corpo, cabeca } = await monte(onClose);
    corpo.scrollTop = 300;
    toque(cabeca, 'touchStart', [100]);
    toque(cabeca, 'touchMove', [180]);
    toque(cabeca, 'touchMove', [260]);
    toque(cabeca, 'touchEnd', [260]);
    await fechou(onClose, true);
  });
  it('com o texto no topo, uma zona por dentro que não está no topo não deixa arrastar', async () => {
    const onClose = vi.fn();
    await monte(onClose);
    screen.getByTestId('zona').scrollTop = 50;
    const dentro = screen.getByTestId('dentro');
    toque(dentro, 'touchStart', [100]);
    toque(dentro, 'touchMove', [180]);
    toque(dentro, 'touchMove', [260]);
    toque(dentro, 'touchEnd', [260]);
    await fechou(onClose, false);
  });
  it('um segundo dedo não arma o arrasto de um toque que começou a meio do texto', async () => {
    const onClose = vi.fn();
    const { corpo } = await monte(onClose);
    const dentro = screen.getByTestId('dentro');
    corpo.scrollTop = 300;
    toque(dentro, 'touchStart', [100]);
    corpo.scrollTop = 0;
    toque(dentro, 'touchStart', [100, 300]);
    toque(dentro, 'touchMove', [180, 380]);
    toque(dentro, 'touchMove', [260, 460]);
    toque(dentro, 'touchEnd', [260]);
    await fechou(onClose, false);
  });
});

/* Revisão de e0525e9c, 6: no Sheet, a faixa por cima da pega (o próprio painel) conta como pega, pela posição do toque. */
describe('Sheet · a faixa por cima da pega', () => {
  const toque = (alvo, type, ys) => fireEvent[type](alvo, { touches: ys.map((clientY) => ({ clientY })) });
  const monteRolado = async (onClose) => {
    const { Sheet } = await import('./Sheet');
    monta(<Sheet title="Calculadora" onClose={onClose} testId="folha"><div style={{ height: 2000 }}>conteúdo</div></Sheet>);
    const painel = screen.getByTestId('folha');
    const corpo = painel.querySelector('.v2-sh-body');
    corpo.getBoundingClientRect = () => ({ top: 120, bottom: 600, left: 0, right: 300, width: 300, height: 480 });
    corpo.scrollTop = 300;
    return painel;
  };
  const arrasta = (painel, y0) => {
    toque(painel, 'touchStart', [y0]);
    toque(painel, 'touchMove', [y0 + 80]);
    toque(painel, 'touchMove', [y0 + 160]);
    toque(painel, 'touchEnd', [y0 + 160]);
  };
  it('com o texto rolado, um toque no painel por cima do corpo arrasta e fecha', async () => {
    const onClose = vi.fn();
    arrasta(await monteRolado(onClose), 10);
    await waitFor(() => expect(onClose).toHaveBeenCalled(), { timeout: 1500 });
  });
  it('o contrário: com o texto rolado, um toque no painel à altura do corpo não fecha', async () => {
    const onClose = vi.fn();
    arrasta(await monteRolado(onClose), 200);
    await new Promise((r) => setTimeout(r, 450));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('A2-7 · A3-5 · o cabeçalho do PremiumModal', () => {
  it('o título quebra em linhas e o grupo dele encolhe; o ✕ fica', async () => {
    const { default: PremiumModal } = await import('./PremiumModal');
    monta(<PremiumModal isOpen onClose={() => {}} title="Eliminar «Longo de domingo» de 17 de dezembro?">texto</PremiumModal>);
    const titulo = screen.getByRole('heading', { name: /Longo de domingo/ });
    expect(titulo.className).not.toMatch(/\btruncate\b/);
    expect(screen.getByTestId('premium-modal-head').className).toMatch(/\bmin-w-0\b/);
    expect(screen.getByTestId('premium-modal-head').className).toMatch(/\bflex-1\b/);
    expect(screen.getByRole('button', { name: 'Fechar' }).className).toMatch(/\bshrink-0\b/);
  });
});

describe('Foco perdido · a rede transversal', () => {
  const Ecra = () => {
    const [aberto, setAberto] = React.useState(true);
    return (
      <main>
        <h1>Calendário</h1>
        {aberto && <button type="button" onClick={() => setAberto(false)}>Tirar o filtro</button>}
        <p>sem foco</p>
      </main>
    );
  };
  it('um botão que sai ao ser tocado leva o foco ao título, não ao body', async () => {
    await import('../../utils/usefulFocus');
    monta(<Ecra />);
    const b = screen.getByRole('button', { name: 'Tirar o filtro' });
    b.focus();
    fireEvent.click(b);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Calendário' })));
  });
  it('tocar numa zona vazia deixa o foco onde o browser o põe', async () => {
    await import('../../utils/usefulFocus');
    // Os resgates atrasados dos testes de antes (folhas e diálogos fechados) acabam primeiro.
    await new Promise((r) => setTimeout(r, 600));
    monta(<Ecra />);
    const b = screen.getByRole('button', { name: 'Tirar o filtro' });
    b.focus();
    b.blur();
    fireEvent.click(screen.getByText('sem foco'));
    await new Promise((r) => setTimeout(r, 150));
    expect(document.activeElement).toBe(document.body);
  });
  it('o «voltar» que fecha o ecrã também', async () => {
    await import('../../utils/usefulFocus');
    const { rerender } = monta(<main><h1>Início</h1><section><button type="button">Guardar</button></section></main>);
    screen.getByRole('button', { name: 'Guardar' }).focus();
    rerender(<ToastProvider><main><h1>Início</h1></main></ToastProvider>);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Início' })));
  });
});

describe('A1-2 · voltar ao ecrã de antes mostra o botão que o abriu', () => {
  it('o botão de volta, fora da vista, é mostrado (scrollIntoView ao centro)', async () => {
    const { useReturnFocusToOpener } = await import('../../utils/usefulFocus');
    function Ecra() {
      const [aberto, setAberto] = React.useState(false);
      useReturnFocusToOpener(aberto);
      return aberto
        ? <div><h1 tabIndex={-1}>O plano</h1><button type="button" onClick={() => setAberto(false)}>Fechar</button></div>
        : <div><h1 tabIndex={-1}>Início</h1><button type="button" onClick={() => setAberto(true)}>O plano</button></div>;
    }
    const vista = vi.fn();
    const orig = Element.prototype.scrollIntoView;
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.scrollIntoView = vista;
    Element.prototype.getBoundingClientRect = function () { return this.tagName === 'BUTTON' ? { top: 1037, bottom: 1081 } : { top: 0, bottom: 10 }; };
    try {
      monta(<Ecra />);
      fireEvent.click(screen.getByRole('button', { name: 'O plano' }));
      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'O plano' })).toHaveFocus());
      expect(vista).toHaveBeenCalledWith({ block: 'center', behavior: 'instant' });
    } finally {
      Element.prototype.scrollIntoView = orig;
      Element.prototype.getBoundingClientRect = rect;
    }
  });
});

describe('A3-7 · os botões de ação são neutros', () => {
  it('«Da biblioteca» sem a tinta do ginásio; «Juntar outro print» sem a cor da área', async () => {
    const regra = css('src/styles/v2-armario.css').match(/\.v2-arm-lib \{[^}]*\}/)[0];
    expect(regra).not.toMatch(/tint-gym/);
    expect(css('src/styles/v2-armario.css')).not.toMatch(/\.v2-arm-lib\[aria-expanded="true"\] \{[^}]*--gym/);
    const { default: PhotoReadSection } = await import('./registration/PhotoReadSection');
    monta(<PhotoReadSection photos={[{ dataUrl: 'data:x' }]} maxPhotos={6} onSelect={() => {}} onRemove={() => {}} accent="gym" />);
    const juntar = screen.getByTestId('photo-read-add');
    expect(juntar.className).not.toMatch(/pr-accent/);
    expect(juntar.querySelector('span').style.color).toBe('var(--v2-ink)');
  });
});

describe('A5-9 · as macros nas cores das macros', () => {
  it('proteína, hidratos e gordura deixam as cores do Corpo, da prova e do Ginásio', async () => {
    const { NUTRI_COLOR } = await import('../Nutrition/NutritionChartCard');
    expect(NUTRI_COLOR).toMatchObject({ protein: 'var(--neon-proteina)', carbs: 'var(--neon-hidratos)', fat: 'var(--neon-gordura)' });
    expect(Object.values(NUTRI_COLOR)).not.toContain('var(--body)');
    expect(Object.values(NUTRI_COLOR)).not.toContain('var(--gym)');
  });
});

describe('A5-8 · Memória: editar uma nota não perde o foco', () => {
  it('«Editar» foca o campo; «Cancelar» devolve-o ao «Editar» da nota', async () => {
    const { default: CoachMemoryCard } = await import('../Perfil/CoachMemoryCard');
    useAppStore.setState({ coachNotes: [{ id: 'n1', category: 'outro', note: 'Gosto de correr cedo', source: 'atleta' }], reloadCoachNotes: vi.fn() });
    monta(<CoachMemoryCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar nota' }));
    expect(screen.getByRole('textbox', { name: 'Nota da memória' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Editar nota' })).toHaveFocus());
  });
});
