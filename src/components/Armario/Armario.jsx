import React, { useState } from 'react';
import { useFeature } from '../../utils/features';
import ExerciseLockerSection from './ExerciseLockerSection';
import PantrySection from '../Pantry/PantrySection';
import ShoeCabinet from '../Perfil/ShoeCabinet';
import SegmentedV2 from '../shared/SegmentedV2';
import '../../styles/v2-perfil-seccoes.css';

/* O Armário do Perfil, com submenus por secção (decisão 14 de
   specs/plano-registo-plano-coach.md): Treino (os exercícios), Alimentação (a
   despensa) e Equipamento (as sapatilhas). Cada secção grava sozinha, à parte
   do rascunho do perfil. O que se abriu da última vez lembra-se.
   Design v2 (lote 2, 2026-12-07): os separadores num painel, raio 8, o ativo
   no degrau do filete e a negrito de tinta (não só pela cor). */
const SECTIONS = [
  { key: 'treino', label: 'Treino', Panel: ExerciseLockerSection },
  { key: 'alimentacao', label: 'Alimentação', Panel: PantrySection },
  { key: 'equipamento', label: 'Equipamento', Panel: ShoeCabinet },
];
const STORAGE_KEY = 'ironcoach:armario-seccao';

const readSaved = () => {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return SECTIONS.some((s) => s.key === v) ? v : null;
  } catch { return null; }
};

export default function Armario({ initial = null }) {
  // As sapatilhas têm interruptor (v1 lite): desligadas, a secção «Equipamento» sai.
  const shoesOn = useFeature('shoes');
  const sections = shoesOn ? SECTIONS : SECTIONS.filter((x) => x.key !== 'equipamento');
  const [activeState, setActive] = useState(() => (SECTIONS.some((s) => s.key === initial) ? initial : readSaved() || 'treino'));
  const active = sections.some((x) => x.key === activeState) ? activeState : 'treino';
  const choose = (key) => {
    setActive(key);
    try { localStorage.setItem(STORAGE_KEY, key); } catch { /* o separador lembra-se só enquanto está aberto */ }
  };
  const { Panel } = sections.find((s) => s.key === active);

  return (
    <div className="space-y-3" data-testid="armario">
      {/* O seletor plano do v2 (lote 4 do r32): o mesmo do Perfil e da Despensa, em separadores
          (setas, Home e End movem entre as secções). */}
      <SegmentedV2
        items={sections}
        activeIndex={sections.findIndex((s) => s.key === active)}
        onChange={(i, s) => choose(s.key)}
        label="Secções do Armário"
        testId="armario-tabs"
        tabs={{ idPrefix: 'armario-tab', panelId: 'armario-painel' }}
      />
      <div role="tabpanel" id="armario-painel" aria-labelledby={`armario-tab-${active}`} className="space-y-4">
        <Panel />
      </div>
    </div>
  );
}
