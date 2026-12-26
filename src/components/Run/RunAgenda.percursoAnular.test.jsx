import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import RunAgenda from './RunAgenda';
import { todayISO, addDaysISO } from '../../lib/utils';
import { COURSE_BUILD_ERRORS, COURSE_COLUMN_MISSING_TEXT } from '../../utils/courseProfileUpload';

/* O percurso da prova a partir de um GPX (dev-back 1830a73c): carregar, gravar, remover e sugerir
   a distância — no Hub e nos Detalhes da prova. */

vi.mock('react-chartjs-2', () => ({ Line: () => <div data-testid="c-line" /> }));

const mocks = vi.hoisted(() => ({ updates: [], updateError: null }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => ({
      update: (patch) => {
        const q = {
          eq: () => q,
          select: () => q,
          maybeSingle: () => {
            mocks.updates.push({ table, patch });
            return Promise.resolve(mocks.updateError ? { data: null, error: mocks.updateError } : { data: { id: 'race-1' }, error: null });
          },
          then: (res, rej) => { mocks.updates.push({ table, patch }); return Promise.resolve({ error: null }).then(res, rej); },
        };
        return q;
      },
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }),
    }),
  },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const RACE = {
  id: 'race-1', date: addDaysISO(todayISO(), 30), location: 'Lisboa', name: 'Corrida do Tejo',
  race_type: 'estrada', distance_km: 10, elevation_gain_m: null, experience_level: 'medio', race_priority: 'a',
  target_time: '55:00', target_time_seconds: 3300, target_pace_seconds_per_km: 330,
  website: null, web_info: null, notes: null, course_profile: null,
};

// Um GPX sintético: `km` para norte, com uma subida e uma descida.
function gpxFile(km = 2.4, name = 'percurso.gpx') {
  const n = Math.round(km * 100);
  const pts = Array.from({ length: n + 1 }, (_, i) => {
    const lat = 38.7 + (i / 100) * 0.009;
    const ele = 20 + 40 * Math.sin((i / n) * Math.PI);
    return `<trkpt lat="${lat.toFixed(6)}" lon="-9.15"><ele>${ele.toFixed(1)}</ele></trkpt>`;
  }).join('');
  const text = `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Privado</name><trkseg>${pts}</trkseg></trk></gpx>`;
  return new File([text], name, { type: '' });
}

function renderAgenda() {
  return render(<ToastProvider><RunAgenda onClose={() => {}} /></ToastProvider>);
}

const hubInput = () => screen.getByTestId('race-hub-course').querySelector('input[type="file"]');

describe('RunAgenda — percurso (GPX)', () => {
  beforeEach(() => {
    mocks.updates.length = 0;
    mocks.updateError = null;
    localStorage.clear();
    useAppStore.setState({
      raceEvents: [RACE], profile: { id: 'user-1' }, session: { user: { id: 'user-1' } }, runs: [],
      editingRaceId: 'race-1', activeTab: 'holistica', pendingCalendarDate: null,
      setRaceEvents: (events) => useAppStore.setState({ raceEvents: events }),
      setNavGuard: () => {},
      setEditingRaceId: (id) => useAppStore.setState({ editingRaceId: id }),
    });
  });

  it('revisão 2, médio 3: o «Anular» do percurso repõe-no sem dizer que falhou, e não desfaz o estado da prova', async () => {
    renderAgenda();
    fireEvent.change(hubInput(), { target: { files: [gpxFile()] } });
    await waitFor(() => expect(mocks.updates).toHaveLength(1));
    // Numa prova gravada o botão diz «Eliminar» (21.ª crítica, n.º 69).
    const rem = await screen.findAllByRole('button', { name: /Eliminar|Remover|Tirar/i });

    fireEvent.click(rem.find((b) => b.dataset.testid === 'course-gpx-remove'));
    await waitFor(() => expect(mocks.updates).toHaveLength(2));
    // entretanto a prova muda no store
    useAppStore.setState({ raceEvents: useAppStore.getState().raceEvents.map((r) => ({ ...r, status: 'concluida' })) });
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(mocks.updates).toHaveLength(3));
    await new Promise((r) => setTimeout(r, 300));

    expect(document.body.textContent).not.toContain('Não consegui anular');
    expect(useAppStore.getState().raceEvents[0].status).toBe('concluida');
    expect(useAppStore.getState().raceEvents[0].course_profile).toBeTruthy();
  });
});
