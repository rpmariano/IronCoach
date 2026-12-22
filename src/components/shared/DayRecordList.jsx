import React from 'react';
import RunCard from '../Run/RunCard';
import GymSessionCard from '../Gym/GymSessionCard';
import MealCard from '../Nutrition/MealCard';
import BodyAssessmentCard from '../Body/BodyAssessmentCard';
import CarolInterventionActions from './CarolInterventionActions';
import { orderDayRecords } from '../../utils/dayOrder';

/* Os registos de um dia pela hora (utils/dayOrder.js), não por tipo: o treino das 07:00 antes do
   almoço, a corrida das 18:30 depois (pedido 2026-09-13). É a lista do detalhe do dia do
   Calendário, e o Início usa a mesma quando se escolhe outro dia na faixa da semana (2026-12-07).

   Com hideActions (o Início), os cartões ficam sem Editar, Eliminar nem Reanalisar: isso faz-se
   no Calendário. Mas a análise da Carol que pede uma conversa continua a ter os botões dela
   («Falar com a Carol» / «Dispensar»), aqui por baixo do cartão: sem eles, o pedido ficava à
   vista e sem resposta possível (revisão de 2026-12-07). CarolInterventionActions não desenha
   nada quando o registo não pede intervenção. */
export default function DayRecordList({
  runs = [], gym = [], meals = [], body = [],
  onEditRun, onEditGym, onEditMeal, onEditBody,
  hideActions = false,
}) {
  return orderDayRecords({ runs, gym, meals, body }).map(({ kind, item }) => {
    let card;
    if (kind === 'run') card = <RunCard run={item} onEdit={onEditRun} hideActions={hideActions} />;
    else if (kind === 'gym') card = <GymSessionCard session={item} onEdit={onEditGym} hideActions={hideActions} />;
    else if (kind === 'meal') card = <MealCard meal={item} onEdit={onEditMeal} hideActions={hideActions} />;
    else card = <BodyAssessmentCard assessment={item} onEdit={onEditBody} hideActions={hideActions} />;
    /* data-record-key: o Calendário leva o scroll e o foco ao registo acabado de guardar (19.ª crítica,
       P2). display: contents, para a caixa não mudar a lista. */
    if (!hideActions) return <div key={`${kind}-${item.id}`} data-record-key={`${kind}-${item.id}`} style={{ display: 'contents' }}>{card}</div>;
    return (
      <React.Fragment key={`${kind}-${item.id}`}>
        {card}
        <CarolInterventionActions record={item} type={kind} />
      </React.Fragment>
    );
  });
}
