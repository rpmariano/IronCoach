import React from 'react';
import { render, screen, fireEvent, act, within, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import RunCard from './RunCard';

const signed = vi.fn(() => Promise.resolve({ data: [{ signedUrl: 'https://x.test/p1.jpg' }], error: null }));
const deleteRecordWithUndo = vi.hoisted(() => vi.fn());
vi.mock('../../utils/recordDeletion', () => ({ deleteRecordWithUndo }));
vi.mock('../../lib/supabase', () => ({
  supabase: { storage: { from: () => ({ createSignedUrls: (...a) => signed(...a) }) } },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const ANALISE = 'Bom ritmo constante. A segunda metade saiu mais rápida, o que mostra boa gestão do esforço.';
const RUN = {
  id: 'run-1',
  name: 'Corrida de Hoje',
  kind: 'treino',
  training_type: 'continuo',
  date: '2026-08-05',
  start_time: '07:30',
  distance_km: 10,
  duration_seconds: 3000,
  effort_rpe: 6,
  photo_paths: [],
  coach_notes: ANALISE,
  details: {
    calories_kcal: 650,
    hr_zones: [{ zone: 1, minutes: 5 }, { zone: 2, minutes: 20 }],
    splits: [{ distance_km: 1, time_seconds: 300 }, { distance_km: 1, time_seconds: 295 }],
  },
};

beforeEach(() => {
  window.localStorage.clear();
  act(() => setDesignV2(true));
  useAppStore.setState({ profile: { id: 'user-1' }, runs: [RUN], setRuns: () => {}, raceEvents: [], dismissedInterventions: {} });
});
afterEach(() => {
  act(() => setDesignV2(false));
});

describe('RunCard v2 — o cartão plano', () => {
  it('mostra o ponto, o tipo, o título, a hora e os números (km e ritmo)', () => {
    render(<RunCard run={RUN} />);
    const card = screen.getByTestId('run-card-v2');
    expect(card.querySelector('.v2-dot')).toBeTruthy();
    expect(within(card).getByText('Corrida contínua')).toBeInTheDocument();
    expect(within(card).getByText('Corrida de Hoje')).toBeInTheDocument();
    expect(within(card).getByText(/ 7:30/)).toBeInTheDocument();
    expect(within(card).getByText('10')).toBeInTheDocument();
    expect(within(card).getByText('5:00')).toBeInTheDocument();
    expect(within(card).getByText('/km')).toBeInTheDocument();
  });

  it('a Carol numa linha, com «Ler mais» a abrir no sítio', () => {
    render(<RunCard run={RUN} />);
    const btn = screen.getByRole('button', { name: 'Ler mais' });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('run-card-v2-carol').querySelector('.v2-rec-say-full')).toBeNull();
    fireEvent.click(btn);
    expect(screen.getByRole('button', { name: 'Ler menos' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('run-card-v2-carol').querySelector('.v2-rec-say-full')).not.toBeNull();
  });

  it('«Ver tudo» mostra os detalhes de sempre (zonas, splits, kcal)', () => {
    render(<RunCard run={RUN} />);
    const ver = screen.getByRole('button', { name: 'Ver tudo da corrida' });
    expect(ver).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(ver);
    expect(screen.getByText('Zonas de FC')).toBeInTheDocument();
    expect(screen.getByText('Parciais')).toBeInTheDocument();
    expect(screen.getByText('650 kcal')).toBeInTheDocument();
  });

  it('Editar chama onEdit com o id', () => {
    const onEdit = vi.fn();
    render(<RunCard run={RUN} onEdit={onEdit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(onEdit).toHaveBeenCalledWith('run-1');
  });

  // 18.ª crítica, P2: «Eliminar corrida?» não dizia qual.
  it('o aviso de eliminar diz qual corrida: o nome, a data e os km', async () => {
    render(<RunCard run={{ ...RUN, date: '2026-12-14', distance_km: 8.04 }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(await screen.findByRole('dialog', { name: 'Eliminar «Corrida de Hoje» de 14 dez?' })).toBeInTheDocument();
    expect(screen.getByText('«Corrida de Hoje», de 14 dez, 8,04 km, sai do histórico e dos totais. Podes anular logo a seguir.')).toBeInTheDocument();
  });

  it('Eliminar abre o aviso de sempre e confirma com «Anular» (recordDeletion)', async () => {
    render(<RunCard run={RUN} />);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(await screen.findByText(/sai do histórico e dos totais\. Podes anular logo a seguir\./)).toBeInTheDocument();
    // O botão do diálogo diz o que apaga (lote 2).
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar corrida' }));
    await waitFor(() => expect(deleteRecordWithUndo).toHaveBeenCalledWith('run', RUN, expect.any(Function)));
  });

  it('hideActions esconde Editar e Eliminar; defaultExpanded abre a análise e os detalhes', () => {
    render(<RunCard run={RUN} onEdit={() => {}} defaultExpanded hideActions />);
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Eliminar' })).toBeNull();
    expect(screen.queryByTestId('run-card-v2-carol')).toBeNull();
    expect(screen.getByTestId('run-card-v2-details').firstElementChild).toBe(screen.getByTestId('run-card-v2-carol-inteira'));
    expect(screen.getByTestId('run-card-v2-carol-inteira').querySelector('.v2-rec-say-full')).not.toBeNull();
  });

  it('as fotos abrem como hoje (o print em tamanho real num separador novo)', async () => {
    render(<RunCard run={{ ...RUN, photo_paths: ['a.jpg'] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver tudo da corrida' }));
    const img = await screen.findByAltText('Print');
    const link = img.closest('a');
    expect(link).toHaveAttribute('href', 'https://x.test/p1.jpg');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('a caminhada mantém o ícone próprio', () => {
    render(<RunCard run={{ ...RUN, name: null, training_type: 'caminhada' }} />);
    expect(screen.getByTestId('icone-caminhada')).toBeTruthy();
    expect(screen.getAllByText('Caminhada').length).toBeGreaterThan(0);
  });

  it('a prova: «Prova» e o nome da prova a âmbar, e o aviso de eliminar da prova', async () => {
    const PROVA = { id: 'race-1', name: 'Meia de Lisboa', status: 'concluida' };
    const DA_PROVA = { ...RUN, kind: 'competicao', race_id: 'race-1' };
    useAppStore.setState({ runs: [DA_PROVA], raceEvents: [PROVA] });
    render(<RunCard run={DA_PROVA} />);
    expect(screen.getByText('Prova')).toHaveClass('is-race');
    expect(screen.getByTestId('run-card-v2-race')).toHaveTextContent('Meia de Lisboa');
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(await screen.findByText(/É o registo de «Meia de Lisboa»: a prova volta a ficar por registar/)).toBeInTheDocument();
  });

  it('o cartão de sempre saiu: mesmo com a chave do v2 desligada, o cartão é o plano', () => {
    act(() => setDesignV2(false));
    render(<RunCard run={RUN} />);
    expect(screen.getByTestId('run-card-v2')).toBeInTheDocument();
    expect(document.querySelector('.module-card-contrast')).toBeNull();
  });
});
