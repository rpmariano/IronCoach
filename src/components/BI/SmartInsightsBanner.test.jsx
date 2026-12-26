import React from 'react';
import { render, screen, act, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { todayISO, addDaysISO } from '../../lib/utils';
import { TabPageContext } from '../../utils/settledTab';

/* O banner da Evolução · Geral mostra os mesmos insights do botão da Carol:
   desde 2026-09-27 com o mesmo código de símbolos (noticeTones.js) e a
   mesma régua do que está escondido (utils/insightState.js) — era o escudo
   e o raio, e um "Agora não" tirava o insight do botão mas não daqui
   (revisão pré-deploy). O motor de regras é mockado: aqui testa-se o banner. */
const INSIGHTS = [
  { id: 'acwr_danger', severity: 'critical', title: 'Carga excessiva', message: 'O ACWR está alto.', module: 'corrida' },
  { id: 'race_day_x', severity: 'info', title: 'Dia da prova', message: 'Parte com calma.', module: 'corrida' },
];
vi.mock('../../utils/biEngine', () => ({ detectCoachInsights: vi.fn(() => INSIGHTS) }));

const { default: SmartInsightsBanner, useBannerShown, resetBannerShown } = await import('./SmartInsightsBanner');
const { detectCoachInsights } = await import('../../utils/biEngine');

const CARGA_CALADA = { carga: { level: 'acwr_danger', since: todayISO(), pressed: 'acwr_danger' } };

const renderBanner = (props = {}) => render(<SmartInsightsBanner data={{}} profile={{}} {...props} />);

describe('SmartInsightsBanner', () => {
  beforeEach(() => {
    useAppStore.setState({ insightStates: {}, insightSilences: {}, insightSnoozes: {} });
    detectCoachInsights.mockImplementation(() => INSIGHTS);
    resetBannerShown();
  });

  it('mostra os insights com os símbolos do código único', () => {
    const { container } = renderBanner();
    expect(screen.getByText('Carga excessiva')).toBeInTheDocument();
    expect(screen.getByText('Dia da prova')).toBeInTheDocument();
    expect(container.querySelector('svg.lucide-triangle-alert')).not.toBeNull();
    expect(container.querySelector('svg.lucide-lightbulb')).not.toBeNull();
    expect(container.querySelector('svg.lucide-shield-alert, svg.lucide-zap')).toBeNull();
  });

  it('um insight posto de lado hoje ("Agora não") sai também daqui; de ontem, volta', () => {
    useAppStore.setState({ insightStates: { acwr_danger: 'ignored' }, insightSnoozes: { acwr_danger: todayISO() } });
    const { unmount } = renderBanner();
    expect(screen.queryByText('Carga excessiva')).not.toBeInTheDocument();
    expect(screen.getByText('Dia da prova')).toBeInTheDocument();
    unmount();

    useAppStore.setState({ insightSnoozes: { acwr_danger: addDaysISO(todayISO(), -1) } });
    renderBanner();
    expect(screen.getByText('Carga excessiva')).toBeInTheDocument();
  });

  it('o que já foi percebido não aparece, e sem nada não ocupa espaço', () => {
    useAppStore.setState({ insightSilences: CARGA_CALADA, insightStates: { race_day_x: 'understood' } });
    const { container } = renderBanner();
    expect(container).toBeEmptyDOMElement();
  });

  /* 2026-10-04 (Geral): o banner ignorava `maxItems` (cortava sempre a 2) e o
     botão da Carol repetia os mesmos insights por baixo. */
  describe('maxItems', () => {
    const MUITOS = ['a', 'b', 'c', 'd'].map((x, i) => ({ id: `i_${x}`, severity: 'info', title: `Insight ${x}`, message: `msg ${i}`, module: 'corrida' }));

    it('por omissão mostra 2', () => {
      detectCoachInsights.mockImplementation(() => MUITOS);
      renderBanner();
      expect(screen.getAllByText(/^Insight /)).toHaveLength(2);
    });

    it('respeita maxItems: 3, 1 e mais do que há', () => {
      detectCoachInsights.mockImplementation(() => MUITOS);
      const { unmount } = renderBanner({ maxItems: 3 });
      expect(screen.getAllByText(/^Insight /)).toHaveLength(3);
      unmount();
      const { unmount: u2 } = renderBanner({ maxItems: 1 });
      expect(screen.getAllByText(/^Insight /)).toHaveLength(1);
      expect(screen.getByText('Insight a')).toBeInTheDocument();
      u2();
      renderBanner({ maxItems: 10 });
      expect(screen.getAllByText(/^Insight /)).toHaveLength(4);
    });

    it('um maxItems inválido volta ao 2', () => {
      detectCoachInsights.mockImplementation(() => MUITOS);
      renderBanner({ maxItems: 'x' });
      expect(screen.getAllByText(/^Insight /)).toHaveLength(2);
    });
  });

  describe('publica o que mostra (para o botão da Carol não o repetir)', () => {
    function Spy({ onShown }) {
      onShown(useBannerShown());
      return null;
    }

    it('publica só os ids mostrados e a página do carrossel; limpa ao desmontar', () => {
      let last = null;
      render(<Spy onShown={(v) => { last = v; }} />);
      expect(last.ids).toEqual([]);
      const { unmount } = render(
        <TabPageContext.Provider value={0}>
          <SmartInsightsBanner data={{}} profile={{}} maxItems={1} />
        </TabPageContext.Provider>,
      );
      expect(last.ids).toEqual(['acwr_danger']);
      expect(last.page).toBe(0);
      act(() => unmount());
      expect(last.ids).toEqual([]);
      expect(last.page).toBeNull();
    });

    it('o que foi percebido ou posto de lado não é publicado (não está à vista)', () => {
      useAppStore.setState({ insightSilences: CARGA_CALADA });
      let last = null;
      render(<Spy onShown={(v) => { last = v; }} />);
      renderBanner();
      expect(last.ids).toEqual(['race_day_x']);
    });
  });

  /* 2026-10-05: o banner esconde os seus insights do botão da Carol, por
     isso o que mostra tem de ser acionável aqui — os mesmos botões e as
     mesmas funções da janela (useInsightActions). */
  describe('os botões da Carol em cada insight', () => {
    let setActiveTab;
    let setCoachIntent;
    let logImpressionDismissed;
    beforeEach(() => {
      localStorage.clear();
      setActiveTab = vi.fn(() => true);
      setCoachIntent = vi.fn();
      logImpressionDismissed = vi.fn();
      useAppStore.setState({ setActiveTab, setCoachIntent, logImpressionDismissed });
    });

    it('"Falar com a Carol" em cima; por baixo [Percebi] [Agora não]', () => {
      renderBanner();
      const cartao = screen.getByTestId('banner-insight-acwr_danger');
      const botoes = within(cartao).getAllByRole('button');
      expect(botoes.map((b) => b.textContent)).toEqual(['Falar com a Carol', 'Percebi', 'Agora não']);
      expect(botoes[0].querySelector('svg.lucide-message-circle')).not.toBeNull();
      // O grupo tem o nome do insight (vários cartões, vários "Percebi").
      expect(within(cartao).getByRole('group', { name: 'Carga excessiva' })).toBeInTheDocument();
    });

    it('"Percebi" tira-o de vez — daqui e do botão — sem registar dispensa', () => {
      let last = null;
      function Spy() { last = useBannerShown(); return null; }
      render(<Spy />);
      renderBanner();
      fireEvent.click(screen.getByTestId('banner-insight-understood-acwr_danger'));
      expect(useAppStore.getState().insightSilences).toEqual(CARGA_CALADA);
      expect(screen.queryByText('Carga excessiva')).not.toBeInTheDocument();
      expect(last.ids).toEqual(['race_day_x']);
      expect(logImpressionDismissed).not.toHaveBeenCalled();
    });

    it('"Agora não" tira-o só até amanhã e regista a dispensa', () => {
      renderBanner();
      fireEvent.click(screen.getByTestId('banner-insight-snooze-acwr_danger'));
      expect(useAppStore.getState().insightSnoozes.acwr_danger).toBe(todayISO());
      expect(useAppStore.getState().insightStates.acwr_danger).toBe('ignored');
      expect(logImpressionDismissed).toHaveBeenCalledWith({ kind: 'insights', key: 'acwr_danger', title: 'Carga excessiva' });
      expect(screen.queryByText('Carga excessiva')).not.toBeInTheDocument();
    });

    it('"Falar com a Carol" leva o insight ao chat e só então o dá por tratado', () => {
      renderBanner();
      fireEvent.click(screen.getByTestId('banner-insight-talk-acwr_danger'));
      expect(setCoachIntent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'proactive_intervention', reason: expect.stringContaining('Carga excessiva') }));
      expect(setActiveTab).toHaveBeenCalledWith('coach');
      expect(useAppStore.getState().insightSilences).toEqual(CARGA_CALADA);
    });

    it('com a saída travada, não o dá por tratado e o pedido desfaz-se', () => {
      setActiveTab.mockReturnValue(false);
      renderBanner();
      fireEvent.click(screen.getByTestId('banner-insight-talk-acwr_danger'));
      expect(useAppStore.getState().insightSilences).toEqual({});
      expect(setCoachIntent).toHaveBeenLastCalledWith(null);
      expect(screen.getByText('Carga excessiva')).toBeInTheDocument();
    });
  });
});

/* Geral, curtos, 1: com o foco dentro do aviso leve aberto, um grave que chega entra recolhido, por cima, e não
   recolhe o leve. Sem o foco lá dentro, como antes: o grave abre-se e recolhe o leve. */
describe('SmartInsightsBanner (v2): um aviso grave que chega com o foco no aberto', () => {
  const LEVE = { id: 'sono_leve', severity: 'info', title: 'Dorme mais um pouco', message: 'Seis horas por noite.', module: 'geral' };
  const GRAVE = { id: 'acwr_danger', severity: 'critical', title: 'Carga excessiva', message: 'O ACWR está alto.', module: 'corrida' };
  let setDesignV2;
  beforeEach(async () => {
    ({ setDesignV2 } = await import('../../utils/designV2'));
    act(() => setDesignV2(true));
    useAppStore.setState({ insightStates: {}, insightSilences: {}, insightSnoozes: {} });
    detectCoachInsights.mockImplementation(() => [LEVE]);
    resetBannerShown();
  });
  afterEach(() => act(() => setDesignV2(false)));
  const chega = (view) => {
    detectCoachInsights.mockImplementation(() => [GRAVE, LEVE]);
    view.rerender(<SmartInsightsBanner data={{ n: 2 }} profile={{}} />);
  };
  const aberto = (id) => screen.queryByTestId(`banner-insight-open-${id}`) === null;
  const ordem = () => [...document.querySelectorAll('section[data-testid^="banner-insight-"]')].map((s) => s.dataset.testid.replace('banner-insight-', ''));

  it('com o foco dentro do leve: o grave entra recolhido, por cima, e o leve fica aberto, também ao sair o foco', () => {
    const view = render(<SmartInsightsBanner data={{ n: 1 }} profile={{}} />);
    const botao = within(screen.getByTestId('banner-insight-sono_leve')).getAllByRole('button')[0];
    act(() => botao.focus());
    chega(view);
    expect(ordem()).toEqual(['acwr_danger', 'sono_leve']);
    expect(aberto('sono_leve')).toBe(true);
    expect(aberto('acwr_danger')).toBe(false);
    expect(document.activeElement).toBe(botao);
    act(() => botao.blur());
    expect(aberto('sono_leve')).toBe(true);
    expect(aberto('acwr_danger')).toBe(false);
  });

  it('o contrário: sem o foco lá dentro, o grave abre-se e recolhe o leve', () => {
    const view = render(<SmartInsightsBanner data={{ n: 1 }} profile={{}} />);
    chega(view);
    expect(ordem()).toEqual(['acwr_danger', 'sono_leve']);
    expect(aberto('acwr_danger')).toBe(true);
    expect(aberto('sono_leve')).toBe(false);
  });

  /* Revisão de 7b979e11, a: tocar num aviso recolhido abre-o sempre, esteja o foco onde estiver (um clique que não move
     o foco, como no Safari, não o abria). */
  it('com o foco no aberto, tocar no recolhido (sem mover o foco) abre-o', () => {
    detectCoachInsights.mockImplementation(() => [GRAVE, LEVE]);
    render(<SmartInsightsBanner data={{ n: 2 }} profile={{}} />);
    const botao = within(screen.getByTestId('banner-insight-acwr_danger')).getAllByRole('button')[0];
    act(() => botao.focus());
    fireEvent.click(screen.getByTestId('banner-insight-open-sono_leve'));
    expect(aberto('sono_leve')).toBe(true);
    expect(aberto('acwr_danger')).toBe(false);
  });

  /* Revisão de 7b979e11, b: o foco vê-se quando o grave chega. Guardado, ficava preso se o aviso saísse e voltasse. */
  it('o leve com o foco sai e volta com o grave, sem o foco lá: o grave abre-se', () => {
    const view = render(<SmartInsightsBanner data={{ n: 1 }} profile={{}} />);
    act(() => within(screen.getByTestId('banner-insight-sono_leve')).getAllByRole('button')[0].focus());
    detectCoachInsights.mockImplementation(() => []);
    view.rerender(<SmartInsightsBanner data={{ n: 0 }} profile={{}} />);
    chega(view);
    expect(aberto('acwr_danger')).toBe(true);
    expect(aberto('sono_leve')).toBe(false);
  });

  /* Revisão de 9d754cd4, c: a lista são sempre os mais graves, mais o aberto se não for um deles (guardar o aberto e
     cortar os outros em limit - 1 podia tirar um grave). Com o foco no último aberto, o grave entra e ficam quatro. */
  const L = (n) => ({ id: `leve_${n}`, severity: 'info', title: `Leve ${n}`, message: 'x', module: 'geral' });
  const G = (n) => ({ id: `grave_${n}`, severity: 'critical', title: `Grave ${n}`, message: 'x', module: 'corrida' });
  it('três avisos, o foco no último aberto: o grave entra, os três mais graves e o aberto ficam, com o foco', () => {
    detectCoachInsights.mockImplementation(() => [L(1), L(2), L(3)]);
    const view = render(<SmartInsightsBanner data={{ n: 3 }} profile={{}} maxItems={3} />);
    fireEvent.click(screen.getByTestId('banner-insight-open-leve_3'));
    const foco = document.activeElement;
    expect(screen.getByTestId('banner-insight-leve_3').contains(foco)).toBe(true);
    detectCoachInsights.mockImplementation(() => [GRAVE, L(1), L(2), L(3)]);
    view.rerender(<SmartInsightsBanner data={{ n: 4 }} profile={{}} maxItems={3} />);
    expect(ordem()).toEqual(['acwr_danger', 'leve_1', 'leve_2', 'leve_3']);
    expect(aberto('leve_3')).toBe(true);
    expect(document.activeElement).toBe(foco);
  });
  it('com três graves a chegar e o foco num leve aberto, nenhum grave sai', () => {
    detectCoachInsights.mockImplementation(() => [L(1)]);
    const view = render(<SmartInsightsBanner data={{ n: 1 }} profile={{}} maxItems={3} />);
    act(() => within(screen.getByTestId('banner-insight-leve_1')).getAllByRole('button')[0].focus());
    detectCoachInsights.mockImplementation(() => [G(1), G(2), G(3), L(1)]);
    view.rerender(<SmartInsightsBanner data={{ n: 4 }} profile={{}} maxItems={3} />);
    expect(ordem()).toEqual(['grave_1', 'grave_2', 'grave_3', 'leve_1']);
    expect(aberto('leve_1')).toBe(true);
  });
  it('com quatro à vista, tocar no recolhido do fundo (sem mover o foco) abre-o e ele fica; o de fora sai, e voltam três', () => {
    detectCoachInsights.mockImplementation(() => [L(1), L(2), L(3)]);
    const view = render(<SmartInsightsBanner data={{ n: 3 }} profile={{}} maxItems={3} />);
    fireEvent.click(screen.getByTestId('banner-insight-open-leve_3'));
    detectCoachInsights.mockImplementation(() => [GRAVE, L(1), L(2), L(3)]);
    view.rerender(<SmartInsightsBanner data={{ n: 4 }} profile={{}} maxItems={3} />);
    expect(ordem()).toHaveLength(4);
    fireEvent.click(screen.getByTestId('banner-insight-open-leve_2'));
    expect(ordem()).toEqual(['acwr_danger', 'leve_1', 'leve_2']);
    expect(aberto('leve_2')).toBe(true);
  });
  /* Ao acaso: avisos que chegam e saem, toques que não movem o foco e o foco que entra e sai. Os mais graves estão
     sempre à vista, há sempre um só aberto, e a lista só passa do limite com o aberto fora dos mais graves. */
  it('ao acaso: os três mais graves sempre à vista, um só aberto', () => {
    const TODOS = [G(1), G(2), G(3), L(1), L(2), L(3), L(4)];
    let seed = 12345; const R = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let ronda = 0; ronda < 30; ronda++) {
      let atuais = TODOS.filter(() => R() < 0.6);
      detectCoachInsights.mockImplementation(() => atuais);
      const view = render(<SmartInsightsBanner data={{ n: 0 }} profile={{}} maxItems={3} />);
      for (let passo = 0; passo < 12; passo++) {
        const r = R();
        const vistos = ordem();
        if (r < 0.35) {
          atuais = TODOS.filter(() => R() < 0.6);
          detectCoachInsights.mockImplementation(() => atuais);
          view.rerender(<SmartInsightsBanner data={{ n: passo + 1, ronda }} profile={{}} maxItems={3} />);
        } else if (r < 0.7 && vistos.length) {
          const id = vistos[Math.floor(R() * vistos.length)];
          const b = screen.queryByTestId(`banner-insight-open-${id}`);
          if (b) { fireEvent.click(b); expect(aberto(id)).toBe(true); expect(ordem()).toContain(id); }
        } else if (r < 0.85 && vistos.length) {
          const s = screen.getByTestId(`banner-insight-${vistos[Math.floor(R() * vistos.length)]}`);
          act(() => s.querySelector('button')?.focus());
        } else act(() => document.activeElement?.blur?.());
        const agora = ordem();
        const graves = atuais.slice(0, 3).map((i) => i.id);
        for (const id of graves) expect(agora, `ronda ${ronda}, passo ${passo}`).toContain(id);
        const abertos = agora.filter((id) => aberto(id));
        expect(abertos, `ronda ${ronda}, passo ${passo}`).toHaveLength(agora.length ? 1 : 0);
        if (agora.length > 3) expect(graves.includes(abertos[0]), `ronda ${ronda}, passo ${passo}`).toBe(false);
        expect(agora.length).toBeLessThanOrEqual(4);
      }
      view.unmount();
      resetBannerShown();
    }
  });
  it('o contrário: sem o foco no último, o grave entra e o último sai, como antes', () => {
    const L = (n) => ({ id: `leve_${n}`, severity: 'info', title: `Leve ${n}`, message: 'x', module: 'geral' });
    detectCoachInsights.mockImplementation(() => [L(1), L(2), L(3)]);
    const view = render(<SmartInsightsBanner data={{ n: 3 }} profile={{}} maxItems={3} />);
    detectCoachInsights.mockImplementation(() => [GRAVE, L(1), L(2), L(3)]);
    view.rerender(<SmartInsightsBanner data={{ n: 4 }} profile={{}} maxItems={3} />);
    expect(ordem()).toEqual(['acwr_danger', 'leve_1', 'leve_2']);
  });
});
