import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';
import PremiumModal from './PremiumModal';
import '../../styles/v2-folhas.css';

/* Os nomes são os do <select> do registo (RunRegistration.jsx): «Ritmo (Tempo)» e «Fartlek» ficam
   como lá estão. As descrições, em português (lote 2 do v2, 2026-12-07). */
const RUN_TRAINING_TYPES_DOCS = [
  {
    group: 'Corrida solta (base)',
    items: [
      { name: 'Corrida contínua', desc: 'A corrida leve de base, a mais comum da semana.' },
      { name: 'Rodagem longa', desc: 'Foco na adaptação e resistência para provas maiores.' },
      { name: 'Recuperação', desc: 'Curto e lento, para ativar a circulação depois de treinos duros.' }
    ]
  },
  {
    group: 'Estruturado (qualidade)',
    items: [
      { name: 'Ritmo (Tempo)', desc: 'Treino no limiar anaeróbio: rápido, mas sustentável.' },
      { name: 'Fartlek', desc: 'Variações de velocidade livres, a brincar com o ritmo.' },
      { name: 'Intervalos', desc: 'Séries curtas e intensas, perto do VO2máx, com pausas para recuperar.' }
    ]
  },
  {
    group: 'Trilho',
    items: [
      { name: 'Subidas', desc: 'Repetições em subida para força pura e tolerância ao ácido láctico.' },
      { name: 'Trail', desc: 'Corrida contínua na montanha ou no trilho, para a resistência de base.' },
      { name: 'Técnico', desc: 'Foco na agilidade, no trabalho de pés e na leitura do terreno acidentado.' }
    ]
  },
  // 2026-10-05: escolhe-se pelo chip "Caminhada" do registo, não pelo select.
  {
    group: 'Caminhada',
    items: [
      { name: 'Caminhada', desc: 'Para recuperar (lesão, cirurgia, pós-prova) ou quando não podes correr. Fica à parte: não conta para a carga de corrida.' }
    ]
  }
];

// fieldId: id do campo embrulhado, para a etiqueta visual ser tambem
// programatica (auditoria a11y) — quem usa passa o mesmo id ao <select>.
export default function RunTrainingTypeHelp({ label, fieldId, children }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div>
      <div className="v2-fol-labelrow">
        <label className="v2-fol-label" htmlFor={fieldId}>{label}</label>
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-expanded={isOpen}
          aria-label="O que significa cada tipo de treino?"
          title="O que significa cada tipo de treino?"
          className="v2-fol-help"
        >
          <HelpCircle size={18} aria-hidden="true" />
        </button>
      </div>

      {children}

      <PremiumModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="Tipos de treino"
        subtitle="A regra 80/20: a maior parte leve, o resto com qualidade"
        icon={HelpCircle}
        theme="run"
        variant="bottom-sheet"
      >
        <div className="v2-fol" data-testid="run-training-type-help">
          {RUN_TRAINING_TYPES_DOCS.map((group) => (
            <section key={group.group}>
              <h3 className="v2-fol-h">{group.group}</h3>
              <ul className="v2-fol-list">
                {group.items.map((item) => (
                  <li key={item.name}>
                    <span className="v2-fol-t">{item.name}</span>
                    <span className="v2-fol-d">{item.desc}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </PremiumModal>
    </div>
  );
}
