import React from 'react';
import { ChevronDown } from 'lucide-react';
import { prescriptionExercises, exercisesSummary } from '../../utils/prescriptionView';
import ComoSeFaz from './howto/ComoSeFaz';

/* Os exercícios de um treino de ginásio do plano: nome, séries × repetições (ou a duração) e o «?» do
   «Como se faz», que tem o objetivo (pedido do Rui, 2026-12-23: o objetivo sai da lista). Dois formatos:
   - lista (por omissão): todos os exercícios à vista — onde há espaço (a folha da proposta, o
     dia aberto, a gaveta «Ver detalhe do treino»);
   - resumo (`resumo`): «3 exercícios: A, B, C» que abre a lista — onde há pouco espaço (o ecrã
     do plano, uma linha por dia).
   Sem exercícios (plano antigo, ou um treino só nas notas) não desenha nada. */
export default function PrescriptionExercises({ prescription, resumo = false, titulo = null, testid = 'plan-exercicios' }) {
  const exercicios = prescriptionExercises(prescription);
  if (exercicios.length === 0) return null;

  const lista = (
    <ul data-testid={`${testid}-lista`} className="list-none m-0 p-0 flex flex-col" style={{ gap: 8 }}>
      {exercicios.map((e, i) => (
        <li key={`${e.name}-${i}`} data-testid={`${testid}-item`} className="flex flex-col" style={{ gap: 1 }}>
          <span className="flex items-center justify-between" style={{ gap: 10, minHeight: 44 }}>
            <span className="text-[13px] font-extrabold min-w-0 flex-1 break-words" style={{ color: 'var(--text-1)' }}>{e.name}</span>
            {/* Na tinta do texto (19.ª crítica, P2): o azul do Ginásio sobre a linha de hoje de O plano
                ficava a 3,8:1 na Ardósia e 4,1:1 no Cinza, abaixo dos 4,5:1 de um texto de 12,5 px. */}
            {e.target && <span data-testid={`${testid}-alvo`} className="text-[12.5px] font-extrabold shrink-0 v2-num" style={{ color: 'var(--text-1)' }}>{e.target}</span>}
            <span style={{ marginRight: -8 }} className="shrink-0 flex"><ComoSeFaz name={e.name} target={e.target} goal={e.goal} /></span>
          </span>
        </li>
      ))}
    </ul>
  );

  if (resumo) {
    return (
      <details data-testid={testid} className="mt-1">
        <summary
          className="prescricao-resumo flex items-center justify-between cursor-pointer min-h-[44px] text-[12px] font-bold"
          style={{ color: 'var(--text-2)', gap: 8 }}
        >
          <span>{exercisesSummary(exercicios)}</span>
          <ChevronDown size={13} className="prescricao-chevron" style={{ color: 'var(--text-4)', flexShrink: 0 }} aria-hidden="true" />
        </summary>
        <div className="pb-2">{lista}</div>
      </details>
    );
  }

  return (
    <section data-testid={testid} aria-label={titulo ? `Exercícios: ${titulo}` : 'Exercícios do treino'} className="flex flex-col" style={{ gap: 6 }}>
      <p className="m-0 text-[11px] font-extrabold uppercase" style={{ color: 'var(--text-3)', letterSpacing: '.06em' }}>
        {titulo ? `Exercícios · ${titulo}` : 'Exercícios'}
      </p>
      {lista}
    </section>
  );
}
