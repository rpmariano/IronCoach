import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, within, act, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import Layout from './Layout';

vi.mock('../shared/ReportIssueButton', () => ({ default: () => null }));
vi.mock('../shared/BugNotificationsHandler', () => ({ default: () => null }));

/* 2.ª crítica do Design v2 (2026-11-25), P1.3: fechar um registo levava a outro ecrã. No v2 o +
   abre o registo sem trocar de separador; fechar volta ao ecrã de onde se partiu (o hub da prova,
   se foi daí); tocar no separador ativo volta à raiz dele. Na v1, como sempre. */

const BASE = {
  activeTab: 'provas', openCreationMode: null, editingRaceId: null, editingRunId: null,
  runRacePrefill: null, runRegistrationReturn: null, navGuard: null,
};
beforeEach(() => {
  window.localStorage.clear();
  useAppStore.setState(BASE);
});
afterEach(() => act(() => setDesignV2(false)));

const abrirNovaCorrida = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Registar treino, refeição ou prova' }));
  const folha = screen.queryByTestId('fab-sheet-v2');
  fireEvent.click(folha ? within(folha).getByText('Registar corrida') : screen.getByText('Registar corrida'));
};

describe('O + e o separador', () => {
  it('v2: abre a Registar corrida por cima, sem trocar de separador; fechar volta a ele', () => {
    act(() => setDesignV2(true));
    render(<Layout><div /></Layout>);
    abrirNovaCorrida();
    expect(useAppStore.getState().activeTab).toBe('provas');
    expect(useAppStore.getState().openCreationMode).toBe('run');
    act(() => useAppStore.getState().closeRunRegistration());
    expect(useAppStore.getState().activeTab).toBe('provas');
    expect(useAppStore.getState().openCreationMode).toBeNull();
  });

  it('v1: o + passa pelo Calendário, como sempre', () => {
    render(<Layout><div /></Layout>);
    abrirNovaCorrida();
    expect(useAppStore.getState().activeTab).toBe('calendario');
    expect(useAppStore.getState().openCreationMode).toBe('run');
  });

  it('v2, com um formulário por gravar à frente: o caminho de sempre, que pergunta', () => {
    act(() => setDesignV2(true));
    const guard = vi.fn(() => false);
    useAppStore.setState({ navGuard: guard });
    render(<Layout><div /></Layout>);
    abrirNovaCorrida();
    expect(guard).toHaveBeenCalledWith('calendario');
    expect(useAppStore.getState().openCreationMode).toBeNull();
  });
});

describe('O registo da prova aberto do hub', () => {
  const noHub = () => useAppStore.setState({ ...BASE, activeTab: 'provas', openCreationMode: 'race', editingRaceId: 'r1' });

  it('v2: abre por cima do hub sem ir para a Evolução, e fechar volta ao hub', () => {
    act(() => setDesignV2(true));
    noHub();
    expect(useAppStore.getState().openRaceRun('r1')).toBe(true);
    let s = useAppStore.getState();
    expect(s.activeTab).toBe('provas');
    expect(s.openCreationMode).toBe('run');
    expect(s.runRacePrefill).toEqual({ raceId: 'r1' });
    act(() => useAppStore.getState().closeRunRegistration());
    s = useAppStore.getState();
    expect(s.activeTab).toBe('provas');
    expect(s.openCreationMode).toBe('race');
    expect(s.editingRaceId).toBe('r1');
  });

  it('v2: aberto do Início, fechar volta ao Início', () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ ...BASE, activeTab: 'home' });
    useAppStore.getState().openRaceRun('r1');
    act(() => useAppStore.getState().closeRunRegistration());
    const s = useAppStore.getState();
    expect(s.activeTab).toBe('home');
    expect(s.openCreationMode).toBeNull();
    expect(s.editingRaceId).toBeNull();
  });

  it('v1: vai para a Evolução (corrida) e fechar fica lá, como sempre', () => {
    noHub();
    useAppStore.getState().openRaceRun('r1');
    expect(useAppStore.getState().activeTab).toBe('corrida');
    act(() => useAppStore.getState().closeRunRegistration());
    const s = useAppStore.getState();
    expect(s.activeTab).toBe('corrida');
    expect(s.openCreationMode).toBeNull();
    expect(s.runRegistrationReturn).toBeNull();
  });
});

describe('Tocar no separador ativo', () => {
  it('v2: com um registo ou o hub por cima, volta à raiz do separador', () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ ...BASE, activeTab: 'provas', openCreationMode: 'race', editingRaceId: 'r1' });
    render(<Layout><div /></Layout>);
    fireEvent.click(screen.getByRole('button', { name: 'Provas' }));
    const s = useAppStore.getState();
    expect(s.activeTab).toBe('provas');
    expect(s.openCreationMode).toBeNull();
    expect(s.editingRaceId).toBeNull();
  });

  it('v2: um registo com alterações pergunta antes (o navGuard dele) e fica', () => {
    act(() => setDesignV2(true));
    const guard = vi.fn(() => false);
    useAppStore.setState({ ...BASE, activeTab: 'home', openCreationMode: 'run', navGuard: guard });
    render(<Layout><div /></Layout>);
    fireEvent.click(screen.getByRole('button', { name: 'Início' }));
    expect(guard).toHaveBeenCalledWith('home');
    expect(useAppStore.getState().openCreationMode).toBe('run');
  });

  it('v1: tocar no separador ativo com um registo por cima não o fecha, como sempre', () => {
    useAppStore.setState({ ...BASE, activeTab: 'home', openCreationMode: 'meal' });
    render(<Layout><div /></Layout>);
    fireEvent.click(screen.getByRole('button', { name: 'Início' }));
    expect(useAppStore.getState().openCreationMode).toBe('meal');
  });
});

describe('P1.1 · os estilos v2 das ilhas', () => {
  const css = (f) => readFileSync(resolve(__dirname, '../../styles', f), 'utf8');
  it('o navegador da semana do Geral volta a ver-se dentro do .v2-evo-body', () => {
    expect(css('v2-geral.css')).toContain('.v2-evo-body .v2-geral-period [data-testid="period-nav"] { display: block !important; }');
  });
  it('«O que falta para começar» e o check-in no painel do v2, sem borda, raio 8', () => {
    const c = css('v2-components.css');
    // «O que falta para começar» já é v2 por dentro: o painel é a classe dele, sem a regra por
    // posição que o vestia no .v2-embed.
    expect(c).not.toContain('[data-testid="getting-started"]');
    expect(css('v2-inicio-pecas.css')).toMatch(/\.v2-inp-gs-panel \{ background: var\(--v2-panel\); border-radius: var\(--v2-radius\)/);
    // O check-in é uma .v2-row.is-solo desde o lote 7 (o painel e o raio 8 vêm da classe): sai a
    // regra por posição com !important.
    expect(c).not.toContain('[data-testid="checkin-card"]');
    expect(c).toMatch(/\.v2-row\.is-solo \{[^}]*background: var\(--v2-panel\); border-radius: var\(--v2-radius\)/);
  });
});

describe('Revisão · fechar ao trocar de separador não repõe o hub', () => {
  it('v2: closeRunRegistration({ navigating }) fecha sem repor o hub', () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ ...BASE, activeTab: 'provas', openCreationMode: 'race', editingRaceId: 'r1' });
    useAppStore.getState().openRaceRun('r1');
    act(() => useAppStore.getState().closeRunRegistration({ navigating: true }));
    const s = useAppStore.getState();
    expect(s.openCreationMode).toBeNull();
    expect(s.editingRaceId).toBeNull();
    expect(s.runRegistrationReturn).toBeNull();
  });

  it('v2: o registo aberto do hub, tocar noutro separador sem alterações: fecha e o hub não volta', async () => {
    act(() => setDesignV2(true));
    const { default: useRegistrationExit } = await import('../shared/registration/useRegistrationExit');
    useAppStore.setState({ ...BASE, activeTab: 'provas', openCreationMode: 'race', editingRaceId: 'r1' });
    useAppStore.getState().openRaceRun('r1');
    function Reg() {
      useRegistrationExit({ isDirty: false, onClose: (o) => useAppStore.getState().closeRunRegistration(o) });
      return null;
    }
    render(<Reg />);
    act(() => { useAppStore.getState().setActiveTab('home'); });
    const s = useAppStore.getState();
    expect(s.activeTab).toBe('home');
    expect(s.openCreationMode).toBeNull();
    expect(s.editingRaceId).toBeNull();
  });

  it('v2: com alterações, «Sair sem gravar» para outro separador fecha sem repor o hub', async () => {
    act(() => setDesignV2(true));
    const { default: useRegistrationExit } = await import('../shared/registration/useRegistrationExit');
    useAppStore.setState({ ...BASE, activeTab: 'provas', openCreationMode: 'race', editingRaceId: 'r1' });
    useAppStore.getState().openRaceRun('r1');
    let exit;
    function Reg() {
      exit = useRegistrationExit({ isDirty: true, onClose: (o) => useAppStore.getState().closeRunRegistration(o) });
      return null;
    }
    render(<Reg />);
    act(() => { useAppStore.getState().setActiveTab('home'); });
    expect(useAppStore.getState().activeTab).toBe('provas');
    act(() => exit.close());
    const s = useAppStore.getState();
    expect(s.activeTab).toBe('home');
    expect(s.openCreationMode).toBeNull();
    expect(s.editingRaceId).toBeNull();
  });

  it('o X do registo (sem destino pendente) volta ao hub', async () => {
    act(() => setDesignV2(true));
    const { default: useRegistrationExit } = await import('../shared/registration/useRegistrationExit');
    useAppStore.setState({ ...BASE, activeTab: 'provas', openCreationMode: 'race', editingRaceId: 'r1' });
    useAppStore.getState().openRaceRun('r1');
    let exit;
    function Reg() {
      exit = useRegistrationExit({ isDirty: false, onClose: (o) => useAppStore.getState().closeRunRegistration(o) });
      return null;
    }
    render(<Reg />);
    act(() => exit.requestClose());
    expect(useAppStore.getState().openCreationMode).toBe('race');
    expect(useAppStore.getState().editingRaceId).toBe('r1');
  });
});

describe('Revisão · o regresso velho limpa-se', () => {
  it('abrir a prova pelo hub, voltar com o telemóvel, «Começar a corrida» no Início e fechar: fica no Início', () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ ...BASE, activeTab: 'provas', openCreationMode: 'race', editingRaceId: 'r1' });
    useAppStore.getState().openRaceRun('r1');
    const s0 = useAppStore.getState();
    s0.setOpenCreationMode(null); s0.setEditingRaceId(null); s0.setEditingRunId(null);
    expect(useAppStore.getState().runRegistrationReturn).toBeNull();
    useAppStore.getState().setActiveTab('home');
    useAppStore.getState().setOpenCreationMode('run');
    act(() => useAppStore.getState().closeRunRegistration());
    const s = useAppStore.getState();
    expect(s.activeTab).toBe('home');
    expect(s.openCreationMode).toBeNull();
    expect(s.editingRaceId).toBeNull();
  });

  it('setOpenCreationMode e setEditingRaceId esquecem o regresso', () => {
    useAppStore.setState({ runRegistrationReturn: { openCreationMode: 'race', editingRaceId: 'r1' } });
    useAppStore.getState().setOpenCreationMode('meal');
    expect(useAppStore.getState().runRegistrationReturn).toBeNull();
    useAppStore.setState({ runRegistrationReturn: { openCreationMode: 'race', editingRaceId: 'r1' } });
    useAppStore.getState().setEditingRaceId('r2');
    expect(useAppStore.getState().runRegistrationReturn).toBeNull();
  });
});

/* 4.ª crítica do Design v2 (2026-12-01), P1: o + dentro do hub empilhava o registo por baixo do hub.
   Os modos de criação passam a ser exclusivos; o hub fica como regresso e fechar volta a ele. */
describe('O + dentro do hub da prova · exclusivo', () => {
  const abrir = (texto) => {
    fireEvent.click(screen.getByRole('button', { name: 'Registar treino, refeição ou prova' }));
    const folha = screen.queryByTestId('fab-sheet-v2');
    fireEvent.click(folha ? within(folha).getByText(texto) : screen.getByText(texto));
  };
  const noHub = () => useAppStore.setState({ editingRaceId: 'race-9', openCreationMode: 'race' });

  for (const [texto, modo] of [['Registar corrida', 'run'], ['Registar refeição', 'meal'], ['Registar ginásio', 'workout'], ['Registar avaliação', 'assessment']]) {
    it(`v2: «${texto}» a partir do hub esconde o hub, e fechar volta a ele`, () => {
      act(() => setDesignV2(true));
      noHub();
      render(<Layout><div /></Layout>);
      abrir(texto);
      let s = useAppStore.getState();
      expect(s.openCreationMode).toBe(modo);
      // Só um ecrã: o hub sai (o App só o desenha com editingRaceId e sem outro registo).
      expect(s.editingRaceId).toBeNull();
      expect(s.runRegistrationReturn).toEqual({ openCreationMode: 'race', editingRaceId: 'race-9' });
      act(() => (modo === 'run' ? s.closeRunRegistration() : s.closeCreationV2()));
      s = useAppStore.getState();
      expect(s.editingRaceId).toBe('race-9');
      expect(s.openCreationMode).toBe('race');
      expect(s.runRegistrationReturn).toBeNull();
    });
  }

  it('v2: «Marcar prova» a partir do hub abre o formulário em branco; fechar volta ao hub', () => {
    act(() => setDesignV2(true));
    noHub();
    const key = useAppStore.getState().raceFormKey;
    render(<Layout><div /></Layout>);
    abrir('Marcar prova');
    let s = useAppStore.getState();
    expect(s.openCreationMode).toBe('race');
    expect(s.editingRaceId).toBeNull();
    expect(s.raceFormKey).toBe(key + 1);
    act(() => s.closeCreationV2());
    s = useAppStore.getState();
    expect(s.editingRaceId).toBe('race-9');
  });

  it('v2: fora do hub, fechar um registo fecha tudo (sem regresso)', () => {
    act(() => setDesignV2(true));
    render(<Layout><div /></Layout>);
    abrir('Registar refeição');
    expect(useAppStore.getState().runRegistrationReturn).toBeNull();
    act(() => useAppStore.getState().closeCreationV2());
    const s = useAppStore.getState();
    expect(s.openCreationMode).toBeNull();
    expect(s.editingRaceId).toBeNull();
  });

  it('o App desenha o hub só sem outro registo aberto no v2; na v1 como sempre', () => {
    const app = readFileSync(resolve(__dirname, '../../App.jsx'), 'utf8');
    expect(app).toMatch(/\(openCreationMode === 'race' \|\| \(editingRaceId && \(!v2 \|\| !openCreationMode\)\)\)/);
  });
});

/* Revisão da 4.ª crítica: o { navigating } do useRegistrationExit segue nos quatro modos (sair para outro
   separador não repõe o hub), e o voltar do telemóvel volta ao hub como o X. */
describe('O regresso ao hub · a sair para outro separador e o voltar', () => {
  const app = () => readFileSync(resolve(__dirname, '../../App.jsx'), 'utf8');

  it('os onClose de refeição, avaliação, treino e do hub passam o { navigating } ao closeCreationV2', () => {
    const src = app();
    for (const comp of ['MealRegistration', 'BodyRegistration', 'GymRegistration']) {
      expect(src).toMatch(new RegExp(`<${comp} dateIso=\\{registerDay\\} onClose=\\{\\(opts\\) => \\(v2 \\? useAppStore\\.getState\\(\\)\\.closeCreationV2\\(opts\\)`));
    }
    expect(src).toMatch(/<RunAgenda key=\{raceFormKey\} onClose=\{\(opts\) => \{\s*if \(v2\) \{ useAppStore\.getState\(\)\.closeCreationV2\(opts\); return; \}/);
  });

  for (const modo of ['meal', 'workout', 'assessment', 'race']) {
    it(`v2, ${modo} aberto a partir do hub: a sair para outro separador ({ navigating }) não repõe o hub; o X sim`, () => {
      act(() => setDesignV2(true));
      useAppStore.setState({ editingRaceId: 'race-9', openCreationMode: 'race' });
      act(() => useAppStore.getState().openRegistrationV2(modo));
      act(() => useAppStore.getState().closeCreationV2({ navigating: true }));
      let s = useAppStore.getState();
      expect(s.editingRaceId).toBeNull();
      expect(s.openCreationMode).toBeNull();
      useAppStore.setState({ editingRaceId: 'race-9', openCreationMode: 'race' });
      act(() => useAppStore.getState().openRegistrationV2(modo));
      act(() => useAppStore.getState().closeCreationV2());
      s = useAppStore.getState();
      expect(s.editingRaceId).toBe('race-9');
    });
  }

  /* Revisão da navegação, 4: o «+» aberto em O plano voltava ao Início ao fechar o registo. */
  it.each(['meal', 'run', 'workout'])('v2, %s aberto pelo «+» em O plano: o ✕ volta a O plano', (modo) => {
    act(() => setDesignV2(true));
    useAppStore.setState({ editingRaceId: null, openCreationMode: 'plano', runRegistrationReturn: null });
    act(() => useAppStore.getState().openRegistrationV2(modo));
    expect(useAppStore.getState().openCreationMode).toBe(modo);
    act(() => useAppStore.getState().closeCreationV2());
    expect(useAppStore.getState().openCreationMode).toBe('plano');
  });

  it('o caminho contrário: o «+» com outro registo aberto não o reabre ao fechar', () => {
    act(() => setDesignV2(true));
    useAppStore.setState({ editingRaceId: null, openCreationMode: 'meal', runRegistrationReturn: null });
    act(() => useAppStore.getState().openRegistrationV2('workout'));
    act(() => useAppStore.getState().closeCreationV2());
    expect(useAppStore.getState().openCreationMode).toBeNull();
  });

  it('o voltar do telemóvel (closeTopScreen) volta ao hub no v2, com o regresso guardado', () => {
    const src = app();
    // 18.ª crítica: pelo store (backFromRegistrationV2), que cobre também O plano.
    expect(src).toMatch(/if \(v2 && st\.backFromRegistrationV2\(\)\) return 'stay';/);
  });
});


/* 14.ª crítica, P3: aberta pelo «Registar neste dia» do Calendário, a folha devolvia o foco ao «+». */
describe('a folha do + devolve o foco a quem a abriu', () => {
  it('fechada, o foco volta ao botão do Calendário que a pediu', () => {
    act(() => setDesignV2(true));
    const Abridor = () => <button type="button" onClick={() => useAppStore.setState({ registerSheetDay: '2026-12-03' })}>Registar neste dia</button>;
    render(<Layout><Abridor /></Layout>);
    const abridor = screen.getByRole('button', { name: 'Registar neste dia' });
    abridor.focus();
    fireEvent.click(abridor);
    const folha = screen.getByTestId('fab-sheet-v2');
    expect(folha).toHaveTextContent('Registar em 3 de dezembro');
    fireEvent.click(within(folha).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByTestId('fab-sheet-v2')).toBeNull();
    expect(abridor).toHaveFocus();
  });
});

describe('18.ª crítica (P2): + → «Registar corrida» com a corrida nova já aberta', () => {
  it('só fecha o menu: não pergunta nem deita fora o rascunho', () => {
    act(() => setDesignV2(true));
    const guard = vi.fn(() => false);
    useAppStore.setState({ ...BASE, openCreationMode: 'run', navGuard: guard });
    render(<Layout><div /></Layout>);
    abrirNovaCorrida();
    expect(guard).not.toHaveBeenCalled();
    expect(useAppStore.getState().openCreationMode).toBe('run');
    expect(screen.queryByTestId('fab-sheet-v2')).toBeNull();
  });
});

// 19.ª crítica: a folha do + arrasta para fechar e tem pega, como as outras.
describe('a folha do + arrasta', () => {
  it('tem pega; arrastar mais de 60 px fecha, menos volta ao sítio', async () => {
    act(() => setDesignV2(true));
    const Abridor = () => <button type="button" onClick={() => useAppStore.setState({ registerSheetDay: '2026-12-03' })}>Registar neste dia</button>;
    render(<Layout><Abridor /></Layout>);
    fireEvent.click(screen.getByRole('button', { name: 'Registar neste dia' }));
    let folha = screen.getByTestId('fab-sheet-v2');
    expect(within(folha).getByTestId('fab-sheet-handle')).toBeInTheDocument();
    fireEvent.touchStart(folha, { touches: [{ clientY: 100 }] });
    fireEvent.touchMove(folha, { touches: [{ clientY: 130 }] });
    fireEvent.touchEnd(folha);
    folha = screen.getByTestId('fab-sheet-v2');
    fireEvent.touchStart(folha, { touches: [{ clientY: 100 }] });
    fireEvent.touchMove(folha, { touches: [{ clientY: 200 }] });
    fireEvent.touchEnd(folha);
    await waitFor(() => expect(screen.queryByTestId('fab-sheet-v2')).toBeNull());
  });
});

// 19.ª crítica: pela barra, volta-se ao sítio onde se estava no separador (no mesmo dia); tocar no ativo sobe ao topo.
describe('a barra e o sítio onde se estava', () => {
  it('Provas a meio → Início → Provas: volta ao meio; tocar em Provas, já ativo, sobe ao topo', async () => {
    act(() => setDesignV2(true));
    render(<Layout><div style={{ height: 3000 }}>conteúdo</div></Layout>);
    const main = document.querySelector('main');
    main.scrollTop = 640;
    fireEvent.click(screen.getByRole('button', { name: /^Início/ }));
    await act(() => new Promise((r) => setTimeout(r, 100)));
    main.scrollTop = 0;
    fireEvent.click(screen.getByRole('button', { name: /^Provas/ }));
    await waitFor(() => expect(main.scrollTop).toBe(640));
    await act(() => new Promise((r) => setTimeout(r, 300)));
    fireEvent.click(screen.getByRole('button', { name: /^Provas/ }));
    await waitFor(() => expect(main.scrollTop).toBe(0));
  });
});
