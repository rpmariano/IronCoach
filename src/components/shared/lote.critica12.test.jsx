import React from 'react';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { addDaysISO, todayISO } from '../../lib/utils';
import { ToastProvider } from './ToastProvider';
import { Sheet } from './Sheet';
import { positionProblem, splitTimeProblem, gymValueProblem } from '../../utils/plausibleValues';
import SaveRecordButton from './registration/SaveRecordButton';
import CoachInsightModal from '../BI/CoachInsightModal';
import RaceReadinessCard from '../BI/RaceReadinessCard';
import GymSessionCard from '../Gym/GymSessionCard';
import useRegistrationExit from './registration/useRegistrationExit';
import RegistrationShell from './registration/RegistrationShell';
import { FieldInput } from './registration/Field';
import RunAgenda from '../Run/RunAgenda';
import RunRegistration from '../Run/RunRegistration';

/* O lote da 12.ª crítica: validação, contagem, foco e títulos dos registos. */
const db = vi.hoisted(() => ({ inserts: [], updates: [], insertResults: [], run: null }));
vi.mock('../../lib/supabase', () => {
  const q = { eq: () => q, in: () => q, gte: () => q, lte: () => q, select: () => q, order: () => q, limit: () => q, single: async () => ({ data: null, error: null }), maybeSingle: async () => ({ data: null, error: null }), then: (r, j) => Promise.resolve({ data: [], error: null }).then(r, j) };
  return {
    supabase: {
      auth: { getSession: async () => ({ data: { session: null } }) },
      rpc: async () => ({ data: [], error: null }),
      from: () => ({
        ...q,
        insert: (row) => { db.inserts.push(row); const r = db.insertResults.shift(); return { select: () => ({ single: async () => (r ? r : { data: row, error: null }) }) }; },
        update: (row) => ({ eq: (_c, id) => { db.updates.push({ id, row }); return { select: () => ({ single: async () => ({ data: { id, status: 'agendada', ...row }, error: null }) }) }; } }),
      }),
    },
    invokeEdgeFunctionWithTimeout: async () => ({ data: null, error: null }),
    logAppEvent: () => {},
  };
});

const original = Element.prototype.scrollIntoView;
beforeEach(() => {
  localStorage.clear();
  db.inserts = []; db.updates = []; db.insertResults = [];
  Element.prototype.scrollIntoView = () => {};
  useAppStore.setState({
    runs: [], gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [], coachPlans: [], coachPlanItems: [], shoes: [],
    profile: { id: 'u1' }, session: { user: { id: 'u1' } }, editingRaceId: null, runRacePrefill: null, planItemPrefill: null, openCreationMode: 'race', registerDay: null, navGuard: null,
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); Element.prototype.scrollIntoView = original; act(() => setDesignV2(false)); });

const escreve = (id, value) => fireEvent.change(document.getElementById(id), { target: { value } });
const marcar = (extra = {}) => {
  render(<ToastProvider><RunAgenda onClose={() => {}} /></ToastProvider>);
  escreve('ra-nome-da-prova', 'Prova Teste');
  escreve('ra-data', extra.date || addDaysISO(todayISO(), 30));
  escreve('ra-local', 'Porto');
  escreve('ra-nivel-para-esta-prova', 'medio');
  escreve('ra-objetivo-tempo-total', extra.goal || '1:00:00');
};
const guardar = () => fireEvent.click(screen.getByRole('button', { name: /Guardar prova|Marcar prova|Tentar de novo/ }));

describe('«Marcar prova»', () => {
  it('o tempo, o ritmo e o site dizem cada um o seu erro, no seu campo, e a barra diz quais são', async () => {
    marcar({ goal: '1:00:00' });
    fireEvent.click(screen.getByRole('button', { name: '10 km' }));
    escreve('ra-nome-da-prova', '');
    escreve('ra-objetivo-pace', 'banana');
    escreve('ra-site-da-prova-opcional', 'notaurl');
    guardar();
    expect(await screen.findByTestId('ra-erro-pace')).toHaveTextContent('Escreve o ritmo em minutos e segundos, por exemplo 5:20.');
    expect(document.getElementById('ra-objetivo-pace')).toHaveAccessibleDescription(/Escreve o ritmo/);
    expect(document.getElementById('ra-site-da-prova-opcional')).toHaveAccessibleDescription('Escreve o endereço do site, por exemplo www.prova.pt.');
    expect(screen.getByTestId('ra-erro-name')).toBeInTheDocument();
    expect(screen.getByTestId('save-error-text')).toHaveTextContent('Por corrigir: nome da prova, ritmo e site da prova.');
    expect(db.inserts).toEqual([]);
    for (const bom of ['www.prova.pt', 'https://meiadelisboa.pt/2027?x=1', '']) {
      escreve('ra-site-da-prova-opcional', bom);
      expect(screen.queryByTestId('ra-erro-website')).toBeNull();
    }
  });
});

describe('os valores da prova corrida', () => {
  it('a posição não passa dos participantes; um registo antigo em que ninguém mexeu não trava', () => {
    expect(positionProblem('212', '3')).toBe('Escreve uma posição entre 1 e 3, o número de participantes.');
    expect(positionProblem('3', '3')).toBeNull();
    expect(positionProblem('212', '')).toBeNull();
    expect(positionProblem('212', '3', { position: 212, participants: 3 })).toBeNull();
    expect(positionProblem('0', '3')).toMatch(/entre 1 e/);
  });
  it('«99:99» não é o tempo de uma parcial', () => {
    expect(splitTimeProblem('99:99')).toMatch(/não é um tempo/);
    expect(splitTimeProblem('5:10')).toBeNull();
    expect(splitTimeProblem('')).toBeNull();
    expect(splitTimeProblem('banana')).toMatch(/mm:ss/);
  });
  it('no ginásio, «fora do possível» diz o intervalo', () => {
    const treino = (s) => gymValueProblem({ exercises: [{ key: 'a', name: 'Supino', sets: [{ key: 's', ...s }] }] })?.message;
    expect(treino({ weight: '900', reps: '5' })).toContain('Escreve um valor entre 0 e 600 kg.');
    expect(treino({ weight: '50', reps: '5000' })).toContain('Escreve um valor inteiro entre 0 e 2000 repetições.');
  });
  it('«Editar o registo da prova»: h1 do tamanho dos outros e sem salto de h2 para h4', async () => {
    useAppStore.setState({
      raceEvents: [{ id: 'p1', name: 'Meia de Teste', date: addDaysISO(todayISO(), -3), distance_km: 21.1, race_type: 'estrada', status: 'concluida' }],
      runs: [{ id: 'r1', race_id: 'p1', kind: 'competicao', name: 'Meia de Teste', date: addDaysISO(todayISO(), -3), distance_km: 21.1, duration_seconds: 6300, details: { official_time_seconds: 6300, position: 2, participants: 3, splits: [{ distance_km: 5, time_seconds: 1500 }] } }],
    });
    render(<ToastProvider><RunRegistration onClose={() => {}} runIdToEdit="r1" /></ToastProvider>);
    const h1 = await screen.findByRole('heading', { level: 1, name: 'Editar o registo da prova' });
    expect(h1).toHaveClass('v2-regsh-title');
    expect(screen.queryAllByRole('heading', { level: 4 })).toEqual([]);
    fireEvent.change(document.getElementById('rr-posicao'), { target: { value: '212' } });
    fireEvent.change(screen.getByLabelText('Tempo da parcial 1'), { target: { value: '99:99' } });
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    expect(await screen.findByTestId('save-error-text')).toHaveTextContent(/^Por corrigir: .+ e tempo da parcial 1\.$/);
    expect(db.updates).toEqual([]);
  });
});

describe('a barra e os campos', () => {
  const Registo = () => {
    const [v, setV] = React.useState({ a: '900', b: '800' });
    const exit = useRegistrationExit({ isDirty: false, onClose: () => {}, draftKey: null });
    const p = (x) => (Number(x) > 240 ? 'Escreve um valor entre 30 e 240 bpm.' : null);
    return (
      <RegistrationShell title="Teste" exit={exit} primaryAction={<button type="button">Guardar</button>}>
        {['a', 'b'].map((k) => <FieldInput key={k} id={k} aria-label={k} value={v[k]} problem={p(v[k])} onChange={(e) => setV({ ...v, [k]: e.target.value })} />)}
      </RegistrationShell>
    );
  };
  it('diz que campos faltam, a lista encolhe ao corrigir, e o primeiro erro só se anuncia uma vez', async () => {
    render(<Registo />);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(screen.getByTestId('save-error-text')).toHaveTextContent('Por corrigir: a e b.');
    await waitFor(() => expect(document.getElementById('a')).toHaveFocus());
    // Anunciado só o resumo: a frase lê-se no campo que recebe o foco.
    expect(screen.getAllByRole('alert').map((e) => e.textContent.trim())).toEqual(['Por corrigir: a e b.']);
    expect(document.getElementById('a')).toHaveAccessibleDescription('Escreve um valor entre 30 e 240 bpm.');
    escreve('a', '150');
    await waitFor(() => expect(screen.getByTestId('save-error-text')).toHaveTextContent(/^b: escreve/));
    escreve('b', '150');
    await waitFor(() => expect(screen.queryByTestId('save-error-text')).toBeNull());
  });
});

describe('a nota da análise', () => {
  const Moldura = ({ error }) => {
    const exit = useRegistrationExit({ isDirty: false, onClose: () => {}, draftKey: null });
    return <RegistrationShell title="Teste" exit={exit} error={error} primaryAction={<SaveRecordButton label="Guardar treino" onClick={() => {}} />}><p>x</p></RegistrationShell>;
  };
  it('não aparece por baixo de um erro', () => {
    const { rerender } = render(<Moldura error={null} />);
    expect(screen.getByTestId('reg-analysis-note')).toBeInTheDocument();
    rerender(<Moldura error={{ message: 'Escreve o peso.' }} />);
    expect(screen.queryByTestId('reg-analysis-note')).toBeNull();
    expect(screen.getByRole('button', { name: 'Guardar treino' })).toBeInTheDocument();
  });
});

describe('os termos da Evolução explicam-se no sítio', () => {
  it('«leitura» e «Reta Final», na janela da Carol', () => {
    const base = { severity: 'info', message: 'm', metric: 'x', value: 1, threshold: 2, module: 'corrida' };
    render(<ToastProvider><CoachInsightModal insights={[{ ...base, id: 'race_final_week_p1', title: 'Reta final: Meia' }, { ...base, id: 'outro', title: 'Outro' }]} onClose={() => {}} /></ToastProvider>);
    expect(screen.getByTestId('reading-term')).toHaveTextContent(/^Leitura: /);
    expect(screen.getAllByTestId('insight-term').map((e) => e.textContent)).toEqual(['Os últimos 7 dias antes da prova.']);
  });
  it('a prontidão e «a calibrar», no cartão', () => {
    render(<RaceReadinessCard runs={[]} meals={[]} bodyAssessments={[]} gymSessions={[]} raceEvents={[]} profile={{}} />);
    expect(screen.getByTestId('readiness-term')).toHaveTextContent(/A calibrar» quer dizer que ainda faltam registos/);
  });
});

describe('o foco quando se fecha', () => {
  it('uma persiana cujo botão de origem já saiu deixa o foco no título do ecrã, não no body', async () => {
    const Ecra = () => {
      const [passo, setPasso] = React.useState(0);
      return (
        <main>
          <h1>Calendário</h1>
          {passo === 0 && <button type="button" onClick={() => setPasso(1)}>abrir</button>}
          {passo === 1 && <Sheet title="Dia" onClose={() => setPasso(2)}><p>x</p></Sheet>}
        </main>
      );
    };
    render(<Ecra />);
    screen.getByText('abrir').focus();
    fireEvent.click(screen.getByText('abrir'));
    fireEvent.click(await screen.findByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Calendário' })).toHaveFocus(), { timeout: 2000 });
  });
  it('um registo que fecha deixa o foco no título do ecrã que fica', async () => {
    const Registo = ({ onClose }) => {
      const exit = useRegistrationExit({ isDirty: false, onClose, draftKey: null });
      return <button type="button" onClick={exit.requestClose}>sair</button>;
    };
    const Ecra = () => {
      const [aberto, setAberto] = React.useState(true);
      return <main>{aberto ? <Registo onClose={() => setAberto(false)} /> : <h1>Calendário</h1>}</main>;
    };
    render(<Ecra />);
    screen.getByText('sair').focus();
    fireEvent.click(screen.getByText('sair'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Calendário' })).toHaveFocus(), { timeout: 2000 });
  });
});

describe('eliminar um treino', () => {
  it('nomeia o treino e diz o que se perde', async () => {
    render(<ToastProvider><GymSessionCard session={{ id: 'g1', name: 'Peito e tríceps', date: todayISO(), kind: 'ginasio', categories: [], photo_paths: ['a.jpg'], workout_session_sets: [{ id: 's1', exercise_name: 'Supino', reps: 8, weight_kg: 50 }] }} onEdit={() => {}} /></ToastProvider>);
    fireEvent.click(screen.getByRole('button', { name: /Eliminar/ }));
    expect(await screen.findByText(/«Peito e tríceps».*sai do histórico e dos totais, com as séries e as fotos\. Podes anular logo a seguir\./)).toBeInTheDocument();
  });
});
