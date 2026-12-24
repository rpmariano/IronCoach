import React from 'react';
import { render as rtlRender, screen, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import RecordConfirmation from './RecordConfirmation';
import { AnalysisSkeleton, AnalysisFailure, classifyAnalysisFailure, analysisLacksReference } from './AnalysisState';
import { useAppStore } from '../../store';

/* A região role=status preenche-se 150 ms depois de montada (VoiceOver no iOS): este render
   avança esse tempo, para os testes verem o conteúdo logo a seguir. */
const render = (ui, opts) => {
  if (!vi.isFakeTimers()) vi.useFakeTimers();
  const r = rtlRender(ui, opts);
  act(() => { vi.advanceTimersByTime(150); });
  return r;
};
import { todayISO, addDaysISO } from '../../lib/utils';

/* A espera com a Carol a dizer o que está a ler, e a falha a dizer a causa. */

const originalMatchMedia = window.matchMedia;
afterEach(() => {
  vi.useRealTimers();
  window.matchMedia = originalMatchMedia;
  useAppStore.setState({ coachPlans: [], coachPlanItems: [], bodyAssessments: [] });
});

describe('AnalysisSkeleton — o que ela está a ler', () => {
  it('os passos sucedem-se e param no último, sem voltar ao início', () => {
    window.matchMedia = () => ({ matches: false });
    vi.useFakeTimers();
    render(<AnalysisSkeleton kind="meal" />);
    expect(screen.getByTestId('analysis-step')).toHaveTextContent('A olhar para o prato…');
    act(() => { vi.advanceTimersByTime(2400); });
    expect(screen.getByTestId('analysis-step')).toHaveTextContent('A separar os alimentos…');
    act(() => { vi.advanceTimersByTime(2400 * 3); });
    expect(screen.getByTestId('analysis-step')).toHaveTextContent('A fazer as contas às calorias e às macros…');
    act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.getByTestId('analysis-step')).toHaveTextContent('A fazer as contas');
  });

  it('passados 12 s, diz que está a demorar — que é verdade', () => {
    window.matchMedia = () => ({ matches: false });
    vi.useFakeTimers();
    render(<AnalysisSkeleton kind="run" />);
    act(() => { vi.advanceTimersByTime(12000); });
    expect(screen.getByTestId('analysis-step')).toHaveTextContent('Está a demorar mais do que o costume. Continuo.');
  });

  it('sem tipo, o esqueleto de sempre', () => {
    render(<AnalysisSkeleton />);
    expect(screen.getByTestId('analysis-skeleton')).toBeInTheDocument();
    expect(screen.queryByTestId('analysis-step')).not.toBeInTheDocument();
  });

  /* Bug #49: «durante a análise aparecer o logotipo». */
  it('mostra o logotipo, decorativo — quem anuncia a espera é a região', () => {
    render(<AnalysisSkeleton kind="gym" />);
    const logo = screen.getByTestId('logo-loader');
    expect(logo).toHaveAttribute('aria-hidden', 'true');
    expect(logo).not.toHaveAttribute('role');
    expect(screen.getByTestId('analysis-skeleton')).toHaveAttribute('role', 'status');
  });

  it('o logotipo aparece mesmo sem tipo', () => {
    render(<AnalysisSkeleton />);
    expect(screen.getByTestId('logo-loader')).toBeInTheDocument();
  });

  it('escrito à mão não diz que lê o print nem o prato', () => {
    window.matchMedia = () => ({ matches: false });
    render(<AnalysisSkeleton kind="run" manual />);
    expect(screen.getByTestId('analysis-step')).toHaveTextContent('A ler os teus números…');
    const { unmount } = render(<AnalysisSkeleton kind="meal" manual />);
    expect(screen.getAllByTestId('analysis-step')[1]).toHaveTextContent('A ler os alimentos…');
    unmount();
  });

  it('manual sem referência: corrida sem plano e primeira avaliação não comparam', () => {
    window.matchMedia = () => ({ matches: true });
    render(<AnalysisSkeleton kind="body" manual />);
    expect(screen.getByTestId('analysis-step')).toHaveTextContent('A guardar como ponto de partida…');
  });
});

describe('AnalysisFailure — a causa, dita por ela', () => {
  it('classifica as mensagens técnicas', () => {
    expect(classifyAnalysisFailure('TypeError: Failed to fetch')).toBe('offline');
    expect(classifyAnalysisFailure('qualquer coisa', false)).toBe('offline');
    expect(classifyAnalysisFailure('Timeout na análise.')).toBe('timeout');
    // #116: a ligação que falhou com o telemóvel «com rede» é «A ligação falhou», não «sem rede» nem uma demora.
    expect(classifyAnalysisFailure('A ligação falhou. Pode já ter ficado guardado — tentar de novo não o repete.')).toBe('network');
    expect(classifyAnalysisFailure('Failed to send a request to the Edge Function')).toBe('network');
    expect(classifyAnalysisFailure('Edge Function returned 401')).toBe('session');
    expect(classifyAnalysisFailure('Falha na análise.')).toBe('other');
  });

  it('sem rede: o título e a causa antes do que fazer', () => {
    render(<AnalysisFailure detail="Failed to fetch">As fotos continuam aqui.</AnalysisFailure>);
    const aviso = screen.getByTestId('analysis-failure');
    expect(aviso).toHaveAttribute('data-cause', 'offline');
    expect(aviso).toHaveTextContent('Estás sem rede');
    expect(aviso).toHaveTextContent('Sem rede, as imagens não chegam a sair do telemóvel. As fotos continuam aqui.');
  });

  it('uma falha qualquer: o título de sempre, e o título dado por quem monta ganha', () => {
    const { unmount } = render(<AnalysisFailure detail="Falha na análise.">x</AnalysisFailure>);
    expect(screen.getByText('Não consegui analisar.')).toBeInTheDocument();
    unmount();
    render(<AnalysisFailure title="Outro título" detail="Failed to fetch">x</AnalysisFailure>);
    expect(screen.getByText('Outro título.')).toBeInTheDocument();
  });
});

describe('AnalysisFailure — quota do dia (429)', () => {
  it('o corpo é a frase da Carol, sem «Tentar de novo», sem a causa técnica nem o texto de quem monta', () => {
    render(<AnalysisFailure quota detail="Por hoje já li muito. Amanhã continuo." onManual={() => {}}>Podes tentar outra vez.</AnalysisFailure>);
    const aviso = screen.getByTestId('analysis-failure');
    expect(aviso).toHaveAttribute('data-cause', 'quota');
    expect(aviso).toHaveTextContent('Por hoje já li muito. Amanhã continuo.');
    expect(aviso).not.toHaveTextContent('Podes tentar outra vez.');
    expect(screen.queryByTestId('analysis-failure-detail')).toBeNull();
    expect(screen.getByText('Seguir sem os prints')).toBeInTheDocument();
  });

  // 19.ª crítica, A4-9: na quota diz-se que ainda não ficou guardado; «Por hoje» não se diz duas vezes.
  it('a quota do dia ao guardar: sem o título repetido, e diz que ainda não ficou guardado', () => {
    render(<AnalysisFailure quota="day" detail="Por hoje já chegámos ao limite de leituras. Amanhã continuo.">x</AnalysisFailure>);
    const aviso = screen.getByTestId('analysis-failure');
    expect(aviso).not.toHaveTextContent('Por hoje chega.');
    expect(screen.getByTestId('analysis-failure-kept')).toHaveTextContent('Ainda não ficou guardado. O que escreveste fica aqui.');
  });

  // 19.ª crítica, A3-6: a ligação que falhou ao guardar diz-se uma vez, com a saída «Seguir sem os prints».
  it('a ligação falhada ao guardar: uma só mensagem', () => {
    render(<AnalysisFailure detail="A ligação falhou. Pode já ter ficado guardado. Tentar de novo não o repete." onManual={() => {}}>Podes tentar outra vez, ou seguir sem os prints.</AnalysisFailure>);
    const aviso = screen.getByTestId('analysis-failure');
    expect(aviso).toHaveTextContent(/^A ligação falhou\. Pode já ter ficado guardado\. Tentar de novo não o repete\.Seguir sem os prints$/);
  });

  it('uma recusa final (413): a frase do servidor, sem «Tentar de novo», título próprio', () => {
    render(<AnalysisFailure quota="final" detail="Imagem demasiado grande." onManual={() => {}}>Podes tentar outra vez.</AnalysisFailure>);
    expect(screen.getByText('Não consegui usar esta imagem.')).toBeInTheDocument();
    expect(screen.getByTestId('analysis-failure')).toHaveTextContent('Imagem demasiado grande.');
    expect(screen.getByTestId('analysis-failure')).toHaveAttribute('data-cause', 'final');
  });

  it('o título: «Por hoje chega» só no limite diário; no da hora ou sem o campo, «Uma pausa»', () => {
    const { unmount } = render(<AnalysisFailure quota="day" detail="Amanhã continuo." />);
    expect(screen.getByText('Por hoje chega.')).toBeInTheDocument();
    unmount();
    const r2 = render(<AnalysisFailure quota="hour" detail="Tenta outra vez daqui a 10 minutos." />);
    expect(screen.getByText('Uma pausa.')).toBeInTheDocument();
    r2.unmount();
    render(<AnalysisFailure quota detail="x" />);
    expect(screen.getByText('Uma pausa.')).toBeInTheDocument();
    expect(screen.queryByText('Por hoje chega.')).toBeNull();
  });
});

describe('revisão pré-master de 2026-09-19', () => {
  it('a "sessão" do ginásio não é uma sessão expirada', () => {
    expect(classifyAnalysisFailure('Máximo de 4 imagens por sessão')).toBe('other');
    expect(classifyAnalysisFailure('Falha a guardar sessão: erro')).toBe('other');
    expect(classifyAnalysisFailure('Invalid JWT')).toBe('session');
  });
});

/* A última frase dizia uma comparação que nem sempre existe, e a nota
   prometia um aviso no fim que a app não dá (revisão de 2026-09-26). */
describe('AnalysisSkeleton — só compara quando há com quê', () => {
  const hoje = todayISO();
  const PLANO = { id: 'p1', status: 'aceite', period_start: addDaysISO(hoje, -7), period_end: addDaysISO(hoje, 7) };
  const CORRIDA = { id: 'i1', plan_id: 'p1', kind: 'corrida', status: 'pendente' };
  // Com movimento reduzido mostra logo o último passo — o que interessa aqui.
  const reduzido = () => { window.matchMedia = () => ({ matches: true }); };

  it('corrida sem plano aceite: não diz que compara com o plano', () => {
    reduzido();
    render(<AnalysisSkeleton kind="run" />);
    expect(screen.getByTestId('analysis-step')).toHaveTextContent('A ver onde encaixa na tua semana…');
    expect(screen.getByTestId('analysis-step')).not.toHaveTextContent('plano pedia');
  });

  it('corrida com plano aceite com corridas: compara com o que o plano pedia', () => {
    reduzido();
    useAppStore.setState({ coachPlans: [PLANO], coachPlanItems: [CORRIDA] });
    render(<AnalysisSkeleton kind="run" />);
    expect(screen.getByTestId('analysis-step')).toHaveTextContent('A comparar com o que o plano pedia…');
  });

  it('um plano só proposto, ou só com refeições, não conta como plano para comparar', () => {
    expect(analysisLacksReference('run', { coachPlans: [{ id: 'p1', status: 'proposto' }], coachPlanItems: [CORRIDA] })).toBe(true);
    expect(analysisLacksReference('run', { coachPlans: [PLANO], coachPlanItems: [{ ...CORRIDA, kind: 'descanso' }] })).toBe(true);
    expect(analysisLacksReference('run', { coachPlans: [PLANO], coachPlanItems: [{ ...CORRIDA, status: 'cancelado' }] })).toBe(true);
  });

  it('um plano aceite que já acabou, ou que ainda não começou, não conta como plano para comparar', () => {
    const acabado = { id: 'p1', status: 'aceite', period_start: '2026-06-01', period_end: '2026-07-31' };
    const futuro = { ...PLANO, period_start: addDaysISO(hoje, 14), period_end: addDaysISO(hoje, 70) };
    const corridaFeita = { ...CORRIDA, status: 'concluido' };
    expect(analysisLacksReference('run', { coachPlans: [acabado], coachPlanItems: [corridaFeita], today: '2026-09-26' })).toBe(true);
    expect(analysisLacksReference('run', { coachPlans: [futuro], coachPlanItems: [CORRIDA] })).toBe(true);
    expect(analysisLacksReference('run', { coachPlans: [PLANO], coachPlanItems: [CORRIDA] })).toBe(false);
  });

  it('corrida com um plano aceite que já acabou: não diz que compara com o plano', () => {
    reduzido();
    useAppStore.setState({
      coachPlans: [{ ...PLANO, period_start: addDaysISO(hoje, -60), period_end: addDaysISO(hoje, -1) }],
      coachPlanItems: [{ ...CORRIDA, status: 'concluido' }],
    });
    render(<AnalysisSkeleton kind="run" />);
    expect(screen.getByTestId('analysis-step')).toHaveTextContent('A ver onde encaixa na tua semana…');
  });

  it('primeira avaliação corporal: guarda como ponto de partida, sem comparar', () => {
    reduzido();
    render(<AnalysisSkeleton kind="body" />);
    expect(screen.getByTestId('analysis-step')).toHaveTextContent('A guardar como ponto de partida…');
    expect(screen.getByTestId('analysis-step')).not.toHaveTextContent('última avaliação');
  });

  it('com avaliações anteriores: compara com a última', () => {
    reduzido();
    useAppStore.setState({ bodyAssessments: [{ id: 'b1' }] });
    render(<AnalysisSkeleton kind="body" />);
    expect(screen.getByTestId('analysis-step')).toHaveTextContent('A comparar com a última avaliação…');
  });

  it('a nota não promete um aviso no fim', () => {
    render(<AnalysisSkeleton kind="meal" />);
    const esqueleto = screen.getByTestId('analysis-skeleton');
    expect(esqueleto).toHaveTextContent('Isto leva uns segundos. O que escreveste não se perde.');
    expect(esqueleto).not.toHaveTextContent(/aviso-te/);
  });
});

/* A espera é uma camada fixa centrada no ecrã visível (pedido do Rui, 2026-10-26): no
   telemóvel, inline no topo do formulário, o atleta tinha de subir para a ver. Substitui o
   scroll do bug #49 (o ecrã a subir até ao logotipo): fixa e centrada, fica à vista seja qual
   for o scroll. */
describe('AnalysisSkeleton — a camada fixa, centrada no ecrã visível', () => {
  beforeEach(() => { window.matchMedia = () => ({ matches: true }); });

  it('vai para o document.body (portal), em position fixed, centrada, por cima do formulário e abaixo dos modais', () => {
    const { container } = render(<div data-testid="formulario"><AnalysisSkeleton kind="meal" /></div>);
    const camada = screen.getByTestId('analysis-skeleton');
    // Fora do formulário: um antepassado com transform não lhe prende o position:fixed.
    expect(container.contains(camada)).toBe(false);
    expect(camada.parentElement).toBe(document.body);
    // Centrada com margin:auto no conteúdo, e a camada faz scroll se ele não couber (landscape).
    expect(camada).toHaveStyle({ position: 'fixed', display: 'flex', overflowY: 'auto' });
    expect(screen.getByTestId('analysis-conteudo')).toHaveStyle({ margin: 'auto' });
    expect(camada.style.inset).toMatch(/^0/);
    // Por cima do formulário e dos botões, mas abaixo da confirmação do registo (95) e dos modais (100).
    expect(Number(camada.style.zIndex)).toBeGreaterThan(50);
    expect(Number(camada.style.zIndex)).toBeLessThan(95);
    // Fundo semitransparente, para o formulário se ver por baixo.
    expect(camada.style.background).toMatch(/rgba\(.*,\s*0?\.\d+\)/);
  });

  it('bloqueia os toques mas não prende o foco: pointer-events auto, sem aria-modal, sem tabindex, e o foco fica onde estava', () => {
    render(<div><input data-testid="campo" /><AnalysisSkeleton kind="run" /></div>);
    const campo = screen.getByTestId('campo');
    campo.focus();
    const camada = screen.getByTestId('analysis-skeleton');
    // Os toques ficam na camada (o formulário não se mexe a meio da análise)…
    expect(camada).toHaveStyle({ pointerEvents: 'auto' });
    // …mas o foco não fica preso: nada de modal, nada de focável, e o teclado segue como estava.
    expect(camada).not.toHaveAttribute('aria-modal');
    expect(camada).not.toHaveAttribute('tabindex');
    expect(camada.querySelector('[tabindex], button, a, input')).toBeNull();
    expect(document.activeElement).toBe(campo);
  });

  it('continua a anunciar as frases (role=status, aria-live) e já não faz scroll para a mostrar', () => {
    const scroll = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    try {
      render(<AnalysisSkeleton kind="meal" label="A analisar a refeição" />);
      const camada = screen.getByRole('status', { name: 'A analisar a refeição' });
      expect(camada).toHaveAttribute('aria-live', 'polite');
      expect(camada).toContainElement(screen.getByTestId('analysis-step'));
      expect(camada).toContainElement(screen.getByTestId('analysis-carol-line'));
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('sai com a análise: ao desmontar, a camada desaparece do body (não sobra uma camada a tapar o ecrã)', () => {
    const { unmount } = render(<AnalysisSkeleton kind="gym" />);
    expect(screen.getByTestId('analysis-skeleton')).toBeInTheDocument();
    unmount();
    expect(screen.queryByTestId('analysis-skeleton')).not.toBeInTheDocument();
    expect(document.body.querySelector('[data-testid="analysis-skeleton"]')).toBeNull();
  });

  it('o erro de análise continua inline e visível, e não passa pela camada', () => {
    const { container } = render(<AnalysisFailure detail="timeout">A análise demorou.</AnalysisFailure>);
    const falha = screen.getByTestId('analysis-failure');
    expect(container.contains(falha)).toBe(true);
    expect(screen.queryByTestId('analysis-skeleton')).not.toBeInTheDocument();
  });

  it('em telemóvel baixo (landscape) a cena encolhe para caber; num ecrã normal tem 200 px', async () => {
    const original = window.innerHeight;
    try {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 812 });
      const { unmount } = render(<AnalysisSkeleton kind="run" />);
      expect(screen.getByTestId('analysis-logo').firstChild.style.minHeight).toBe('200px');
      unmount();
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 320 });
      render(<AnalysisSkeleton kind="run" />);
      expect(screen.getByTestId('analysis-logo').firstChild.style.minHeight).toBe('96px');
    } finally {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: original });
    }
  });
});

/* Revisão da camada de espera: ordem das camadas, respiro do ecrã, resize, região viva. */
describe('AnalysisSkeleton — as ressalvas da revisão', () => {
  beforeEach(() => { window.matchMedia = () => ({ matches: true }); });

  it('a confirmação do registo (RecordConfirmation) fica ACIMA da camada de espera', () => {
    const { container } = render(<RecordConfirmation label="Corrida registada" onDone={() => {}} />);
    const confirmacao = container.querySelector('[role="dialog"]');
    const z = Number(/z-\[(\d+)\]/.exec(confirmacao.className)[1]);
    render(<AnalysisSkeleton kind="run" />);
    expect(z).toBeGreaterThan(Number(screen.getByTestId('analysis-skeleton').style.zIndex));
    // …e abaixo dos modais (PremiumModal, z 100): é uma celebração, não uma janela.
    expect(z).toBeLessThan(100);
  });

  it('o respiro respeita o entalhe e as margens nos quatro lados (safe-area), com 16 px no mínimo', () => {
    render(<AnalysisSkeleton kind="meal" />);
    expect(screen.getByTestId('analysis-skeleton')).toHaveClass('analysis-camada');
    const css = readFileSync(resolve(process.cwd(), 'src/styles/globals.css'), 'utf8');
    const regra = /\.analysis-camada\s*\{([^}]*)\}/.exec(css)[1];
    for (const lado of ['top', 'right', 'bottom', 'left']) {
      expect(regra).toContain(`max(16px, env(safe-area-inset-${lado}))`);
    }
    expect(regra).toContain('overscroll-behavior: contain');
  });

  it('a altura da cena acompanha um resize ou a rotação', () => {
    const original = window.innerHeight;
    const altura = (v) => { Object.defineProperty(window, 'innerHeight', { configurable: true, value: v }); };
    try {
      altura(812);
      render(<AnalysisSkeleton kind="run" />);
      const caixa = () => screen.getByTestId('analysis-logo').firstChild;
      expect(caixa().style.minHeight).toBe('200px');
      // Rodou para landscape (o ecrã passou a ter 360 px de altura): a cena encolhe sem recarregar.
      altura(360);
      act(() => { window.dispatchEvent(new Event('resize')); });
      expect(caixa().style.minHeight).toBe('108px');
      altura(320);
      act(() => { window.dispatchEvent(new Event('orientationchange')); });
      expect(caixa().style.minHeight).toBe('96px');
      altura(900);
      act(() => { window.dispatchEvent(new Event('resize')); });
      expect(caixa().style.minHeight).toBe('200px');
    } finally {
      altura(original);
    }
  });

  it('deixa de ouvir resize/orientationchange ao desmontar', () => {
    const adicionar = vi.spyOn(window, 'addEventListener');
    const remover = vi.spyOn(window, 'removeEventListener');
    const { unmount } = render(<AnalysisSkeleton kind="gym" />);
    unmount();
    for (const tipo of ['resize', 'orientationchange']) {
      expect(adicionar.mock.calls.some(([t]) => t === tipo)).toBe(true);
      expect(remover.mock.calls.some(([t]) => t === tipo)).toBe(true);
    }
    adicionar.mockRestore();
    remover.mockRestore();
  });

  it('a região role=status monta-se VAZIA e preenche-se a seguir (para o leitor de ecrã anunciar a primeira frase)', () => {
    // O momento em que a região entra no documento: quantos filhos tem nessa altura.
    const filhosAoEntrar = [];
    const original = Element.prototype.appendChild;
    Element.prototype.appendChild = function appendChild(no) {
      if (no?.dataset?.testid === 'analysis-skeleton') filhosAoEntrar.push({ filhos: no.childElementCount, role: no.getAttribute('role') });
      return original.call(this, no);
    };
    try {
      render(<AnalysisSkeleton kind="meal" />);
    } finally {
      Element.prototype.appendChild = original;
    }
    expect(filhosAoEntrar).toEqual([{ filhos: 0, role: 'status' }]);
    // Logo a seguir (efeito), a mesma região já tem o conteúdo — é essa mudança que se anuncia.
    expect(screen.getByTestId('analysis-skeleton')).toHaveAttribute('role', 'status');
    expect(screen.getByTestId('analysis-step')).toBeInTheDocument();
    expect(screen.getByTestId('analysis-carol-line')).toBeInTheDocument();
  });
});

/* 20.ª crítica, P1 10: na camada escura fixa, o texto usava cores do tema, escuras no Claro (1,25 a 1,6:1). */
describe('AnalysisSkeleton — legível nos três temas', () => {
  const lum = (rgb) => {
    const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const rgbOf = (css) => {
    if (css.startsWith('#')) return [1, 3, 5].map((i) => parseInt(css.slice(i, i + 2), 16));
    return css.match(/\d+/g).slice(0, 3).map(Number);
  };
  const SCRIM = [7, 12, 20];
  const sobre = (fundo) => SCRIM.map((v, i) => v * 0.74 + fundo[i] * 0.26);
  const contraste = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

  it('a linha da Carol, o passo e a nota: cores fixas, ≥ 12 px e ≥ 4,5:1 sobre um ecrã branco ou escuro', () => {
    window.matchMedia = () => ({ matches: false });
    render(<AnalysisSkeleton kind="meal" note="O que escreveste não se perde." />);
    const els = [screen.getByTestId('analysis-carol-line'), screen.getByTestId('analysis-step').firstElementChild, screen.getByText('O que escreveste não se perde.')];
    for (const el of els) {
      const { color, fontSize } = el.style;
      expect(color).not.toMatch(/var\(/);
      expect(parseFloat(fontSize)).toBeGreaterThanOrEqual(12);
      for (const fundo of [[255, 255, 255], [11, 15, 22]]) expect(contraste(rgbOf(color), sobre(fundo))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

/* Revisão da 20.ª: as frases do reenvio (saveResend) dizem tudo sozinhas; apareciam por baixo de «Não
   consegui analisar». A quota depois de um reenvio não diz «Ainda não ficou guardado» (o registo existe). */
describe('AnalysisFailure: o reenvio que falhou', () => {
  it('KEPT_OLD_TEXT e NO_ANSWER_TEXT sozinhas', async () => {
    const { KEPT_OLD_TEXT, NO_ANSWER_TEXT } = await import('../../utils/clientRequestId');
    for (const t of [KEPT_OLD_TEXT, NO_ANSWER_TEXT]) {
      const { unmount } = render(<AnalysisFailure detail={t}>Podes tentar de novo.</AnalysisFailure>);
      const f = screen.getByTestId('analysis-failure');
      expect(f).toHaveAttribute('data-cause', 'save');
      expect(f.textContent).toBe(t);
      unmount();
    }
  });
  it('a quota com o registo já gravado: a frase dele, não «Ainda não ficou guardado»', async () => {
    const { QUOTA_KEPT_OLD_TEXT } = await import('../../utils/clientRequestId');
    const { unmount } = render(<AnalysisFailure quota="day" keptOld detail="Por hoje já chega." />);
    expect(screen.getByTestId('analysis-failure-kept')).toHaveTextContent(QUOTA_KEPT_OLD_TEXT);
    unmount();
    render(<AnalysisFailure quota="day" detail="Por hoje já chega." />);
    expect(screen.getByTestId('analysis-failure-kept')).toHaveTextContent('Ainda não ficou guardado.');
  });
});
