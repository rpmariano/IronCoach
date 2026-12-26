import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useAppStore } from '../../store';
import { ToastProvider } from '../shared/ToastProvider';
import { todayISO } from '../../lib/utils';
import CheckinCard from './CheckinCard';
import { DIA_NORMAL } from '../../utils/checkinReply';
import { setDesignV2 } from '../../utils/designV2';
import { act } from '@testing-library/react';

/* O check-in diário no Início (Fase 2 da omnisciência): dez segundos, três
   escalas, a dor com o local, e o ciclo só para quem se aplica e só depois de
   aceitar. A lógica dos alarmes está testada em utils/checkin e na fórmula
   partilhada; aqui é o que o atleta vê e o que chega ao store. */

const saveDailyCheckin = vi.fn();
const setCycleConsent = vi.fn();
const deleteAllCheckins = vi.fn();

const renderCard = () => render(<ToastProvider><CheckinCard /></ToastProvider>);

beforeEach(() => {
  window.localStorage.clear();
  saveDailyCheckin.mockReset().mockResolvedValue({ ok: true, alarms: [] });
  setCycleConsent.mockReset().mockResolvedValue(true);
  deleteAllCheckins.mockReset().mockResolvedValue(true);
  useAppStore.setState({ dailyCheckins: [], profile: { id: 'u1', gender: 'M' }, saveDailyCheckin, setCycleConsent, deleteAllCheckins });
});

describe('CheckinCard', () => {
  it('sem check-in hoje convida; o botão de guardar só acorda com as três escalas', async () => {
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    const guardar = screen.getByRole('button', { name: 'Guardar' });
    expect(guardar).toHaveAccessibleDescription(/^Falta escolher/);
    // aria-disabled, para o foco não cair no body (18.ª crítica, P2).
    expect(guardar).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(guardar);
    expect(saveDailyCheckin).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Como dormiste\? 4 de 5/ }));
    fireEvent.click(screen.getByRole('button', { name: /Como está a energia\? 3 de 5/ }));
    fireEvent.click(screen.getByRole('button', { name: /E o stress\? 2 de 5/ }));
    fireEvent.change(screen.getByLabelText('Dores?'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Onde?'), { target: { value: 'gémeo direito' } });

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(saveDailyCheckin).toHaveBeenCalledTimes(1));
    expect(saveDailyCheckin.mock.calls[0][0]).toEqual({ sleep: 4, energy: 3, stress: 2, pain: 5, pain_location: 'gémeo direito', period_today: null });
  });

  // Revisão de 2026-09-26: o aviso "Quero falar contigo sobre isto" só
  // quando o check-in abriu mesmo a conversa (com outra pendente, não abre).
  const guardarComDor = async () => {
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    fireEvent.click(screen.getByRole('button', { name: /Como dormiste\? 4 de 5/ }));
    fireEvent.click(screen.getByRole('button', { name: /Como está a energia\? 3 de 5/ }));
    fireEvent.click(screen.getByRole('button', { name: /E o stress\? 2 de 5/ }));
    fireEvent.change(screen.getByLabelText('Dores?'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(saveDailyCheckin).toHaveBeenCalledTimes(1));
  };

  it('cada escala diz o que é o 1 e o que é o 5, antes de escolher', () => {
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    expect(screen.getByTestId('checkin-ends-sleep')).toHaveTextContent('1 péssimo5 ótimo');
    expect(screen.getByTestId('checkin-ends-energy')).toHaveTextContent('1 sem energia5 cheio');
    expect(screen.getByTestId('checkin-ends-stress')).toHaveTextContent('1 calmo5 muito tenso');
  });

  it('o aviso da conversa só sai quando o check-in a abriu', async () => {
    saveDailyCheckin.mockResolvedValue({ ok: true, alarms: [{ code: 'G2' }], opened: true });
    await guardarComDor();
    expect(await screen.findByText('Guardado. Quero falar contigo sobre isto.')).toBeInTheDocument();
  });

  it('o aviso traz "Falar com a Carol": põe o intent no store e abre o chat', async () => {
    const setActiveTab = vi.fn().mockReturnValue(true);
    useAppStore.setState({ setActiveTab, coachIntent: null });
    saveDailyCheckin.mockResolvedValue({ ok: true, alarms: [{ code: 'G2' }], opened: true });
    await guardarComDor();
    fireEvent.click(await screen.findByRole('button', { name: 'Falar com a Carol' }));
    expect(setActiveTab).toHaveBeenCalledWith('coach');
    expect(useAppStore.getState().coachIntent).toMatchObject({ kind: 'proactive_intervention' });
    expect(screen.queryByText('Guardado. Quero falar contigo sobre isto.')).not.toBeInTheDocument();
  });

  it('se a mudança para o chat for travada, o intent desfaz-se', async () => {
    const setActiveTab = vi.fn().mockReturnValue(false);
    useAppStore.setState({ setActiveTab, coachIntent: null });
    saveDailyCheckin.mockResolvedValue({ ok: true, alarms: [{ code: 'G2' }], opened: true });
    await guardarComDor();
    fireEvent.click(await screen.findByRole('button', { name: 'Falar com a Carol' }));
    expect(useAppStore.getState().coachIntent).toBeNull();
  });

  it('17.ª crítica (P2): no v2, um só aviso de dor (o do Início), sem o toast; «Onde?» a 16 px', async () => {
    act(() => setDesignV2(true));
    try {
      saveDailyCheckin.mockResolvedValue({ ok: true, alarms: [{ code: 'G2' }], opened: true });
      renderCard();
      fireEvent.click(screen.getByTestId('checkin-card'));
      fireEvent.change(screen.getByLabelText('Dores?'), { target: { value: '5' } });
      expect(screen.getByLabelText('Onde?').className).toMatch(/text-\[16px\]/);
      fireEvent.click(screen.getByRole('button', { name: /Como dormiste\? 4 de 5/ }));
      fireEvent.click(screen.getByRole('button', { name: /Como está a energia\? 3 de 5/ }));
      fireEvent.click(screen.getByRole('button', { name: /E o stress\? 2 de 5/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
      await waitFor(() => expect(saveDailyCheckin).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.queryByText('Guardado. Quero falar contigo sobre isto.')).not.toBeInTheDocument();
    } finally { act(() => setDesignV2(false)); }
  });

  it('17.ª crítica (P2): a falha diz-se dentro da folha, e a folha fica', async () => {
    saveDailyCheckin.mockResolvedValue({ ok: false });
    await guardarComDor();
    expect(await screen.findByRole('alert')).toHaveTextContent('Não consegui guardar o check-in. Tenta outra vez.');
    expect(screen.getByRole('dialog')).toContainElement(screen.getByTestId('checkin-save-error'));
  });

  it('com outra conversa já pendente, o alarme não abre nada e o aviso não a promete', async () => {
    saveDailyCheckin.mockResolvedValue({ ok: true, alarms: [{ code: 'G2' }], opened: false });
    await guardarComDor();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByText('Guardado. Quero falar contigo sobre isto.')).not.toBeInTheDocument();
  });

  it('a resposta à dor só promete a conversa com o assunto da dor por abrir', () => {
    const c = [{ date: todayISO(), sleep: 4, energy: 3, stress: 2, pain: 5, pain_location: 'joelho' }];
    useAppStore.setState({ dailyCheckins: c, profile: { id: 'u1', gender: 'M', coach_intervention_status: 'resolved', coach_intervention_reason: null } });
    const { unmount } = renderCard();
    expect(screen.getByTestId('checkin-reply')).toHaveTextContent('se piorar, diz-me.');
    expect(screen.getByTestId('checkin-reply')).not.toHaveTextContent('quero falar contigo');
    unmount();
    useAppStore.setState({ profile: { id: 'u1', gender: 'M', coach_intervention_status: 'needed', coach_intervention_reason: `Check-in de ${todayISO()}: Dor 5/10 (joelho).` } });
    renderCard();
    expect(screen.getByTestId('checkin-reply')).toHaveTextContent(/[Qq]uero falar contigo/);
  });

  it('o convite não promete ajustar o dia: o plano já está decidido, ela diz como fica', () => {
    renderCard();
    const convite = screen.getByTestId('checkin-card');
    expect(convite).toHaveTextContent('Sono, energia, stress e dores. Dez segundos, e digo-te como fica o dia.');
    expect(convite).not.toHaveTextContent(/ajusto/);
  });

  it('com o check-in de hoje feito, mostra o resumo e deixa editar', () => {
    useAppStore.setState({ dailyCheckins: [{ date: todayISO(), sleep: 4, energy: 3, stress: 1, pain: 0 }] });
    renderCard();
    expect(screen.getByTestId('checkin-card-done')).toHaveTextContent('Sono bom · Energia: normal · Stress: calmo · Sem dor');
    // Quem responde é ela, não um "guardado".
    // O dia normal diz-se de três maneiras, uma por dia (pedido 2026-09-26: cordial, não seco).
    expect(DIA_NORMAL).toContain(screen.getByTestId('checkin-reply').textContent);
    fireEvent.click(screen.getByRole('button', { name: 'Editar o check-in de hoje' }));
    expect(screen.getByRole('button', { name: /Como dormiste\? 4 de 5/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('o ciclo não aparece num perfil masculino', () => {
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    expect(screen.queryByText(/ciclo menstrual/)).not.toBeInTheDocument();
  });

  // 19.ª crítica, P2: fechar depois de uma falha perdia as escolhas.
  // Revisão da 19.ª: aberta antes da meia-noite, a folha continua a escrever no rascunho do dia em que abriu.
  it('a folha aberta à meia-noite não passa a escrever na chave do dia novo', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 22, 23, 59, 30));
      renderCard();
      fireEvent.click(screen.getByTestId('checkin-card'));
      fireEvent.click(screen.getByRole('button', { name: /Como dormiste\? 4 de 5/ }));
      vi.setSystemTime(new Date(2026, 11, 23, 0, 0, 30));
      fireEvent.click(screen.getByRole('button', { name: /Como está a energia\? 3 de 5/ }));
      const chaves = Object.keys(window.localStorage).filter((k) => k.includes('checkin-rascunho'));
      expect(chaves).toEqual([expect.stringContaining('2026-12-22')]);
      expect(JSON.parse(window.localStorage.getItem(chaves[0]))).toMatchObject({ sleep: 4, energy: 3 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('19.ª crítica (P2): fechar com escolhas por guardar e reabrir: estão lá; guardado, o rascunho sai', async () => {
    saveDailyCheckin.mockResolvedValueOnce({ ok: false });
    await guardarComDor();
    await screen.findByTestId('checkin-save-error');
    fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByTestId('checkin-card'));
    expect(screen.getByRole('button', { name: /Como dormiste\? 4 de 5/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Dores?')).toHaveValue('5');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(saveDailyCheckin).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(Object.keys(window.localStorage).filter((k) => k.includes('checkin-rascunho'))).toEqual([]));
  });

  it('19.ª crítica (P3): diz só o que falta; e fora do botão esbatido, com contraste', () => {
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    fireEvent.click(screen.getByRole('button', { name: /Como dormiste\? 4 de 5/ }));
    expect(screen.getByTestId('checkin-falta')).toHaveTextContent('Falta escolher a energia e o stress.');
    expect(screen.getByRole('button', { name: 'Guardar' })).toHaveAccessibleDescription('Falta escolher a energia e o stress.');
  });

  it('19.ª crítica (P2): a falha do ciclo diz-se dentro da folha, sem tapar os botões', async () => {
    setCycleConsent.mockResolvedValue(false);
    useAppStore.setState({ profile: { id: 'u1', gender: 'F', cycle_tracking_consent_at: null } });
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    fireEvent.click(screen.getByRole('button', { name: /Registar também o ciclo menstrual/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Aceito registar' }));
    expect(await screen.findByTestId('checkin-cycle-error')).toHaveTextContent('Não consegui guardar a tua escolha. Tenta outra vez.');
    expect(screen.getByRole('button', { name: 'Aceito registar' })).toBeInTheDocument();
  });

  it('num perfil feminino, o ciclo só pergunta depois de aceitar', async () => {
    useAppStore.setState({ profile: { id: 'u1', gender: 'F', cycle_tracking_consent_at: null } });
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    expect(screen.queryByText('Estás menstruada hoje?')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Registar também o ciclo menstrual/ }));
    expect(screen.getByTestId('checkin-cycle-consent')).toHaveTextContent('RED-S');
    fireEvent.click(screen.getByRole('button', { name: 'Aceito registar' }));
    await waitFor(() => expect(setCycleConsent).toHaveBeenCalledWith(true));
  });

  // 2026-10-05: "Mais tarde" (era "Agora não") só fecha — não grava nada.
  it('"Mais tarde" fecha a explicação do ciclo sem gravar nada', () => {
    useAppStore.setState({ profile: { id: 'u1', gender: 'F', cycle_tracking_consent_at: null } });
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    fireEvent.click(screen.getByRole('button', { name: /Registar também o ciclo menstrual/ }));
    expect(screen.queryByRole('button', { name: 'Agora não' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mais tarde' }));
    expect(screen.queryByTestId('checkin-cycle-consent')).not.toBeInTheDocument();
    expect(setCycleConsent).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Registar também o ciclo menstrual/ })).toBeInTheDocument();
  });

  it('com consentimento, a pergunta aparece e segue no check-in', async () => {
    useAppStore.setState({ profile: { id: 'u1', gender: 'F', cycle_tracking_consent_at: '2026-09-01T00:00:00Z' } });
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    fireEvent.click(screen.getByRole('button', { name: /Como dormiste\? 3 de 5/ }));
    fireEvent.click(screen.getByRole('button', { name: /Como está a energia\? 3 de 5/ }));
    fireEvent.click(screen.getByRole('button', { name: /E o stress\? 3 de 5/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Sim' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(saveDailyCheckin).toHaveBeenCalledTimes(1));
    expect(saveDailyCheckin.mock.calls[0][0].period_today).toBe(true);
  });
});

describe('CheckinCard — apagar os check-ins (privacidade)', () => {
  it('sem check-ins guardados, o botão não aparece', () => {
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    expect(screen.queryByText('Eliminar todos os meus check-ins')).not.toBeInTheDocument();
  });

  it('pede confirmação, e só depois apaga', async () => {
    useAppStore.setState({ dailyCheckins: [{ date: '2026-09-01', sleep: 3 }, { date: '2026-09-02', sleep: 4 }] });
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar todos os meus check-ins' }));
    expect(screen.getByTestId('checkin-delete-all')).toHaveTextContent('Elimino os 2 check-ins');
    expect(deleteAllCheckins).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar tudo' }));
    await waitFor(() => expect(deleteAllCheckins).toHaveBeenCalledTimes(1));
    // «Eliminar» o que está guardado, no botão e no aviso (revisão de 055df76e).
    expect(await screen.findByText('Eliminei todos os teus check-ins.')).toBeInTheDocument();
  });

  // Revisão 2 da 19.ª: só os rascunhos desta conta saem; os de outra conta no mesmo telemóvel ficam.
  it('apaga os rascunhos desta conta e deixa os de outra', async () => {
    window.localStorage.setItem('ironcoach:u:u1:checkin-rascunho:2026-09-01', '{"sleep":3}');
    window.localStorage.setItem('ironcoach:u:u2:checkin-rascunho:2026-09-01', '{"sleep":4}');
    useAppStore.setState({ dailyCheckins: [{ date: '2026-09-01', sleep: 3 }] });
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar todos os meus check-ins' }));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar tudo' }));
    await waitFor(() => expect(window.localStorage.getItem('ironcoach:u:u1:checkin-rascunho:2026-09-01')).toBeNull());
    expect(window.localStorage.getItem('ironcoach:u:u2:checkin-rascunho:2026-09-01')).toBe('{"sleep":4}');
  });
});

// "Fazer o check-in" nas boas-vindas da manhã (2026-09-23): o pedido abre a
// persiana uma vez e limpa-se.
describe('CheckinCard — pedido das boas-vindas', () => {
  it('abre a persiana quando as boas-vindas o pedem, e consome o pedido', () => {
    useAppStore.setState({ checkinRequested: true });
    renderCard();
    expect(screen.getByTestId('checkin-sheet')).toBeInTheDocument();
    expect(useAppStore.getState().checkinRequested).toBe(false);
  });

  it('sem pedido, fica fechada', () => {
    useAppStore.setState({ checkinRequested: false });
    renderCard();
    expect(screen.queryByTestId('checkin-sheet')).not.toBeInTheDocument();
  });
});


describe('18.ª crítica (P2): o foco do check-in nunca cai no body', () => {
  it('gravado o primeiro check-in, o foco vai ao «Editar» do cartão', async () => {
    saveDailyCheckin.mockImplementation(async () => {
      useAppStore.setState({ dailyCheckins: [{ date: todayISO(), sleep: 4, energy: 3, stress: 2, pain: 0 }] });
      return { ok: true, alarms: [] };
    });
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    fireEvent.click(screen.getByRole('button', { name: /Como dormiste\? 4 de 5/ }));
    fireEvent.click(screen.getByRole('button', { name: /Como está a energia\? 3 de 5/ }));
    fireEvent.click(screen.getByRole('button', { name: /E o stress\? 2 de 5/ }));
    const guardar = screen.getByRole('button', { name: 'Guardar' });
    guardar.focus();
    fireEvent.click(guardar);
    await waitFor(() => expect(document.activeElement).toHaveAttribute('aria-label', 'Editar o check-in de hoje'));
  });
  it('«Eliminar todos os meus check-ins» foca o «Manter», e o «Manter» volta ao link', async () => {
    useAppStore.setState({ dailyCheckins: [{ date: '2026-01-01', sleep: 3, energy: 3, stress: 3, pain: 0 }] });
    renderCard();
    fireEvent.click(screen.getByTestId('checkin-card'));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar todos os meus check-ins' }));
    await waitFor(() => expect(document.activeElement).toHaveTextContent('Manter'));
    fireEvent.click(document.activeElement);
    await waitFor(() => expect(document.activeElement).toHaveTextContent('Eliminar todos os meus check-ins'));
  });
});

// 19.ª crítica: a resposta no dia da prova passa à de depois da partida ao voltar à app.
describe('CheckinCard — a hora lê-se ao voltar à app', () => {
  it('dor no dia da prova: antes da partida e, ao voltar depois dela, a de depois', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-20T07:00:00Z'));
      useAppStore.setState({
        dailyCheckins: [{ date: '2026-12-20', sleep: 4, energy: 3, stress: 2, pain: 6 }],
        raceEvents: [{ id: 'r1', name: 'Meia', date: '2026-12-20', start_time: '09:30:00', status: 'agendada', distance_km: 21.1 }],
      });
      renderCard();
      expect(screen.getByTestId('checkin-reply')).toHaveTextContent('Uma dor de 6 não se ignora. Se piorar antes da partida, diz-me.');
      vi.setSystemTime(new Date('2026-12-20T11:30:00Z'));
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      expect(screen.getByTestId('checkin-reply')).toHaveTextContent('Uma dor de 6 não se ignora. Se piorar, diz-me.');
    } finally {
      vi.useRealTimers();
    }
  });
});

