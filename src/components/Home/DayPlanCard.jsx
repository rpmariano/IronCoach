import { useMemo } from 'react';
import { todayISO, addDaysISO } from '../../lib/utils';
import { diffDaysISO } from './WeeklyPlanCard';
import { isRacePlanItem, trainingItems, liveItems } from '../../utils/homeModels';
import { useAppStore } from '../../store';
import { dayDoneMomentKey, wasDayDoneSeen, markDayDoneSeen } from './dayDone';
import useMomentOnce from '../../utils/useMomentOnce';

/* O que resta do cartão "O que faço hoje" do Início de sempre (o export por omissão saiu no
   lote 3, 2026-12-07: o Início é o HomeV2, que desenha o «Hoje» à sua maneira). Ficam as peças
   que o HomeV2 e o ecrã do plano (PlanoScreen) usam: a semana do plano (planWeekLabel), o que se
   diz sem plano aceite (noPlanCopy), as propostas por rever (pendingProposalsText) e o momento do
   dia fechado (useDayDoneMoment). */

/* "semana 6 de 18". Não há cálculo pronto para a janela do plano ACORDADO:
   o `semana N de M` que já existia (buildTrailModel/calculateRaceTrainingPlan)
   conta as semanas do plano de PROVA, que é outra coisa — começa na data que
   o motor calcula a partir da prova, não na que o atleta e a Carol
   acordaram. Aqui é aritmética simples sobre a janela aceite: M = quantas
   semanas ela ocupa, N = a semana em que hoje cai contada a partir do
   arranque (não pela semana do calendário). Fora da janela fica presa às
   pontas — um plano que ainda não começou está na semana 1, um que já
   acabou na última. Exportada para o ecrã "O plano" mostrar o mesmo. */
/* Segunda-feira da semana a que esta data pertence. */
export function weekStartISO(dateISO) {
  const d = new Date(`${dateISO}T00:00:00Z`);
  return addDaysISO(dateISO, -((d.getUTCDay() + 6) % 7));
}

/* As semanas contam-se de segunda a domingo, como a lista de O plano (19.ª crítica, A1-7): eram blocos
   de 7 dias desde o arranque, e um plano que começou num domingo dizia «semana 2 de 4» com a lista na
   3.ª de quatro. A mesma conta no resumo de O plano e na «Semana N cumprida» do Início (weekDone).
   `weekStart` é a segunda-feira da semana em que hoje cai (presa às pontas da janela). */
export function planWeekLabel(planWindow, today = todayISO()) {
  if (!planWindow) return null;
  const primeira = weekStartISO(planWindow.start);
  const ultima = weekStartISO(addDaysISO(planWindow.start, Math.max(1, planWindow.days) - 1));
  const total = Math.floor(diffDaysISO(primeira, ultima) / 7) + 1;
  const current = Math.min(total, Math.max(1, Math.floor(diffDaysISO(primeira, weekStartISO(today)) / 7) + 1));
  return { current, total, weekStart: addDaysISO(primeira, (current - 1) * 7), text: `semana ${current} de ${total}` };
}

/* O cartão sem plano aceite, dito pelo que é verdade agora (pedido
   2026-09-26). Era sempre "Pede-me um plano. As propostas aparecem no chat,
   para aceitares ou recusares." — e o estado mais comum de todos, logo a
   seguir à primeira proposta (ou com a folha fechada sem escolher), é haver
   uma proposta por decidir: ela pedia que lhe pedissem o plano que já tinha
   escrito, por baixo de um "Tens 1 proposta da Carol por rever" que mudava
   da terceira para a primeira pessoa. Agora:
   - proposta por decidir: a proposta está no chat, e o botão leva a ela
     (o aviso de cima sai, que dizia o mesmo pela boca de outro);
   - já houve um plano aceite, e acabou (computeAcceptedWindow não dá janela
     nenhuma: nenhum aceite chega a hoje nem tem treinos por fazer): o
     último acabou, e ela quer montar o próximo;
   - nunca houve plano: o convite de sempre, na voz dela.
   Sem exclamações e sem género; frases curtas, verbos ativos. O aviso de
   cima só fica quando há plano (propostas novas por cima de um plano que
   já corre) — aí não há frase dela no cartão para contradizer.

   Revisão de 2026-09-26: com um plano que acabou, o corpo diz o que ESTE
   cartão volta a mostrar, e não repete o pedido. O cartão da Carol logo
   por cima (sem recapitulação do dia, carolCardLines.linhaDoDia) já fala
   do plano que acabou e de montar o próximo; «Quero montar o próximo
   contigo. Diz-me o que vem a seguir» a seguir era a mesma frase duas
   vezes, que é o que soa a máquina. O pedido fica no botão.

   No dia de uma prova, sem plano aceite, o que se faz hoje é a prova
   (`raceToday`): nada de «Pede-me um plano» por baixo de um cartão da
   Carol que diz «Hoje é dia de prova». O botão abre a prova, como no
   cartão com plano. A prova passa à frente das propostas (o aviso delas
   fica por cima). */
const EXTENSO = { 2: 'duas', 3: 'três', 4: 'quatro', 5: 'cinco' };

/* `nextRace` ({ name, days }): o plano acabou mas a prova ainda vem aí (o plano
   do Rui, 2026-12-07). Diz-se a prova, e o pedido é a semana seguinte. */
export function noPlanCopy({ pendingCount = 0, hadPlan = false, raceToday = null, nextRace = null } = {}) {
  if (raceToday) {
    return {
      title: raceToday.name || 'Dia de prova',
      // Verdade a qualquer hora do dia da prova, antes ou depois da partida.
      body: 'Hoje, o que conta é esta prova. O resto espera.',
      cta: 'Abrir a prova',
      hideBanner: false,
      raceId: raceToday.id,
    };
  }
  if (pendingCount === 1) {
    return {
      title: 'A proposta está no chat',
      body: 'Escrevi-te um plano. Vê-o e diz-me se serve, ou o que queres mudar.',
      cta: 'Ver a proposta',
      hideBanner: true,
    };
  }
  if (pendingCount > 1) {
    return {
      title: 'As propostas estão no chat',
      // Podem ser uma de treino e outra de refeições: "o que serve", e não "qual".
      body: `Deixei-te ${EXTENSO[pendingCount] || pendingCount} propostas. Vê-as e diz-me o que serve.`,
      cta: 'Ver as propostas',
      hideBanner: true,
    };
  }
  if (hadPlan && nextRace?.name && nextRace.days > 0) {
    return {
      title: 'O plano acabou antes da prova',
      body: `${nextRace.days === 1 ? 'Falta 1 dia' : `Faltam ${nextRace.days} dias`} para a prova: ${nextRace.name}. Combinamos a semana seguinte?`,
      cta: 'Combinar a semana seguinte',
      hideBanner: false,
    };
  }
  if (hadPlan) {
    return {
      title: 'O último plano acabou',
      // Sem "Quero montar o próximo… diz-me o que vem a seguir": é o que o
      // cartão dela diz logo acima. Aqui, o que este cartão volta a mostrar.
      body: 'Com o plano novo, o que fazer em cada dia volta a aparecer aqui.',
      cta: 'Combinar o próximo plano',
      hideBanner: false,
    };
  }
  return {
    title: 'Sem plano acordado',
    body: 'Pede-me um plano. Escrevo-o no chat, e és tu que decides se serve.',
    // Não "Pedir plano à Carol": por baixo de "Pede-me", o botão voltava a
    // falar dela na terceira pessoa, dentro do mesmo cartão.
    cta: 'Pedir um plano',
    hideBanner: false,
  };
}

/** «Tens uma proposta minha por rever» / «Tens duas propostas minhas por rever». */
export function pendingProposalsText(count) {
  return count === 1 ? 'Tens uma proposta minha por rever' : `Tens ${EXTENSO[count] || count} propostas minhas por rever`;
}

/* O dia fechado (dayDone.js): o momento decide-se ao montar — que é quando se volta do registo que
   fechou o dia — e marca-se como visto logo a seguir. Exportado (2026-11-25) para o Início v2 ter
   o mesmo momento, com a mesma regra. */
export function useDayDoneMoment(items, today) {
  const userId = useAppStore((s) => s.session?.user?.id || s.profile?.id);
  const logImpression = useAppStore((s) => s.logImpression);
  const impressionShown = useAppStore((s) => s.impressionShown);
  const todayDone = useMemo(() => {
    // O redundante cancelado ao lado do treino feito não tira o "Cumprido.".
    const t = trainingItems(liveItems(items || [])).filter((i) => !i.isRace && !isRacePlanItem(i));
    return t.length > 0 && t.every((i) => i.status === 'concluido');
  }, [items]);
  // A chave deste momento em coach_impressions (kind 'moment', ação 5.1),
  // sem título: o servidor já tem os treinos do dia. Na leitura, visto no
  // outro telemóvel conta como visto aqui.
  const momentKey = dayDoneMomentKey(today);
  // Só quando se vê: nunca por baixo das boas-vindas (utils/useMomentOnce).
  return useMomentOnce(
    todayDone,
    () => wasDayDoneSeen(userId, today, impressionShown),
    () => {
      markDayDoneSeen(userId, today);
      logImpression({ kind: 'moment', key: momentKey, title: null });
    },
  );
}
