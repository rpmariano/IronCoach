import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { noPlanCopy, useDayDoneMoment } from './DayPlanCard';
import { expectCarolVoice } from '../../test/carolVoice';

/* O cartão "O que faço hoje" (o export por omissão) saiu no lote 3 (2026-12-07): o Início é o
   HomeV2, com os testes dele (HomeV2*.test.jsx). Ficam aqui as peças que o HomeV2 e o PlanoScreen
   usam: o que se diz sem plano aceite (noPlanCopy) e o momento do dia fechado (useDayDoneMoment). */

const race = { id: 'r1', date: '2026-10-20', name: 'Corrida do Tejo', status: 'agendada', distance_km: 10 };

describe('noPlanCopy — cada frase pela condição que a torna verdadeira', () => {
  it('a proposta por decidir ganha ao plano acabado, e o aviso de cima sai só aí', () => {
    expect(noPlanCopy({ pendingCount: 1, hadPlan: true })).toMatchObject({ title: 'A proposta está no chat', hideBanner: true });
    expect(noPlanCopy({ pendingCount: 0, hadPlan: true })).toMatchObject({ title: 'O último plano acabou', hideBanner: false });
    expect(noPlanCopy({})).toMatchObject({ title: 'Sem plano acordado', hideBanner: false });
  });

  it('muitas propostas: por extenso até cinco, depois em algarismos', () => {
    expect(noPlanCopy({ pendingCount: 3 }).body).toBe('Deixei-te três propostas. Vê-as e diz-me o que serve.');
    expect(noPlanCopy({ pendingCount: 7 }).body).toBe('Deixei-te 7 propostas. Vê-as e diz-me o que serve.');
  });

  /* Revisão de 2026-09-26: por cima deste cartão, o da Carol (sem
     recapitulação do dia) já fala do plano que acabou e de montar o
     próximo; o corpo daqui repetia-o logo a seguir («Quero montar o próximo
     contigo. Diz-me o que vem a seguir»). O pedido fica no botão, e o
     corpo diz o que este cartão volta a mostrar. */
  it('o plano que acabou: o corpo não repete o pedido do cartão da Carol', () => {
    const c = noPlanCopy({ hadPlan: true });
    expect(c.body).toBe('Com o plano novo, o que fazer em cada dia volta a aparecer aqui.');
    expect(c.body).not.toMatch(/Quero|Diz-me|contigo/);
    expect(c.cta).toBe('Combinar o próximo plano');
  });

  /* O dia de uma prova sem plano aceite: o que se faz hoje é a prova, e não
     «Pede-me um plano» (revisão de 2026-09-26). */
  it('no dia da prova, sem plano, o cartão é a prova e o botão abre-a', () => {
    const c = noPlanCopy({ pendingCount: 1, hadPlan: true, raceToday: race });
    expect(c).toMatchObject({ title: 'Corrida do Tejo', cta: 'Abrir a prova', raceId: 'r1', hideBanner: false });
    expect(c.body).not.toMatch(/plano|proposta/i);
    expect(noPlanCopy({ raceToday: { id: 'r9', name: '' } }).title).toBe('Dia de prova');
  });

  it('na voz dela: sem exclamações, sem "talvez", sem se nomear na terceira pessoa', () => {
    for (const args of [{ pendingCount: 1 }, { pendingCount: 2 }, { hadPlan: true }, {}, { raceToday: race }]) {
      const c = noPlanCopy(args);
      expectCarolVoice(`${c.title}. ${c.body} ${c.cta}`);
    }
  });
});

/* O dia fechado (dayDone.js) fica em coach_impressions como um momento
   (ação 5.1): a chave do dia, sem título, uma vez — para o outro telemóvel
   não o repetir. Como nos outros momentos, só com a cancela das boas-vindas
   aberta (utils/useMomentOnce). Era testado pelo cartão; agora pelo hook que
   o HomeV2 usa. */
describe('useDayDoneMoment — o dia fechado fica registado', () => {
  const today = '2026-10-20';
  let logImpression;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 20, 13, 0));
    window.localStorage.clear();
    logImpression = vi.fn();
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, welcomeGate: 'clear', logImpression, impressionShown: new Set() });
  });
  afterEach(() => vi.useRealTimers());

  const treinoFeito = { id: 'i2', plan_id: 'p1', planned_date: today, kind: 'corrida', training_type: 'rodagem', target_distance_km: 8, status: 'concluido' };
  const momento = (items = [treinoFeito]) => renderHook(() => useDayDoneMoment(items, today));

  it('na primeira vez é o momento e grava a chave do dia; na segunda, nada', () => {
    const first = momento();
    expect(first.result.current).toBe(true);
    expect(logImpression).toHaveBeenCalledWith({ kind: 'moment', key: `daydone:${today}`, title: null });
    first.unmount();
    const second = momento();
    expect(second.result.current).toBe(false);
    expect(logImpression).toHaveBeenCalledTimes(1);
  });

  it('dia fechado visto noutro dispositivo: fica só lá, sem momento nem nova impressão', () => {
    useAppStore.setState({ impressionShown: new Set([`moment:daydone:${today}`]) });
    expect(momento().result.current).toBe(false);
    expect(logImpression).not.toHaveBeenCalled();
  });

  it('com o treino por fazer não há momento', () => {
    expect(momento([{ ...treinoFeito, status: 'pendente' }]).result.current).toBe(false);
    expect(logImpression).not.toHaveBeenCalled();
  });
});
