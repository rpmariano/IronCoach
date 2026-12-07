import React from 'react';
import RunCard from '../Run/RunCard';
import GymSessionCard from '../Gym/GymSessionCard';
import MealCard from '../Nutrition/MealCard';
import BodyAssessmentCard from '../Body/BodyAssessmentCard';
import { orderDayRecords } from '../../utils/dayOrder';

/* Os registos de um dia pela hora (utils/dayOrder.js), não por tipo: o treino das 07:00 antes do
   almoço, a corrida das 18:30 depois (pedido 2026-09-13). É a lista do detalhe do dia do
   Calendário, e o Início usa a mesma quando se escolhe outro dia na faixa da semana (2026-12-07).
   Sem handlers (ou com hideActions), os cartões ficam só de leitura. */
export default function DayRecordList({
  runs = [], gym = [], meals = [], body = [],
  onEditRun, onDeleteRun, onEditGym, onEditMeal, onDeleteMeal, onEditBody, onDeleteBody,
  hideActions = false,
}) {
  return orderDayRecords({ runs, gym, meals, body }).map(({ kind, item }) => {
    if (kind === 'run') return <RunCard key={`run-${item.id}`} run={item} onEdit={onEditRun} onDelete={onDeleteRun} hideActions={hideActions} />;
    if (kind === 'gym') return <GymSessionCard key={`gym-${item.id}`} session={item} onEdit={onEditGym} hideActions={hideActions} />;
    if (kind === 'meal') return <MealCard key={`meal-${item.id}`} meal={item} onEdit={onEditMeal} onDelete={onDeleteMeal} hideActions={hideActions} />;
    return <BodyAssessmentCard key={`body-${item.id}`} assessment={item} onEdit={onEditBody} onDelete={onDeleteBody} hideActions={hideActions} />;
  });
}
