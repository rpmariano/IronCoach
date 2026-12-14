import React, { useState } from 'react';
import PremiumModal from '../shared/PremiumModal';
import { useAppStore } from '../../store';
import { sameAccount } from '../../utils/accountScope';
import { useToast } from '../shared/ToastProvider';
import { deleteFoodRule, isQuantityRule, QUANTITY_SUFFIX, ruleLabel, saveFoodRule } from '../../utils/pantry';
import { FieldInput } from '../shared/registration/Field';
import Chip from '../shared/Chip';
import '../../styles/v2-folhas.css';
import '../../styles/v2-despensa.css';

/* Corrigir — ou dizer à Carol — como se cozinha uma coisa (bug #52, fase C;
   mockup "Despensa e perguntas da Carol", ecrã 7). Uma regra escrita aqui
   fica confirmada logo, e só o atleta a muda: nem as observações nem as
   respostas lhe mexem (analyze-meal/pantry.ts, nextRuleRow).
   Design v2 (lote 3, 2026-12-07): os campos e os botões das folhas, por tokens. */
export default function FoodRuleSheet({ rule = null, onClose }) {
  const { profile, loadPantry } = useAppStore();
  const { showToast } = useToast();
  // Fase C dos #58/#66: "Como cozinho" ou "Quanto ponho" — uma de quantidade
  // grava-se com o tema "<alimento> · quantidade", como as que a Carol aprende.
  const [kind, setKind] = useState(rule && isQuantityRule(rule) ? 'quantidade' : 'preparacao');
  const [topic, setTopic] = useState(rule ? ruleLabel(rule) : '');
  const isQty = kind === 'quantidade';
  // Sem "quantidade" escrito à mão no nome — o sufixo põe-se uma vez só.
  const qtyFood = topic.replace(/\s*·?\s*quantidades?\s*$/i, '').trim();
  const savedTopic = rule ? rule.topic : (isQty ? `${qtyFood}${QUANTITY_SUFFIX}` : topic);
  const [value, setValue] = useState(rule?.status === 'varia' ? '' : (rule?.value ?? ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (fn, done) => {
    setBusy(true);
    setError('');
    try {
      await sameAccount(fn());
      await sameAccount(loadPantry?.());
      showToast(done);
      onClose();
    } catch (e) {
      setError(e?.message || 'Não consegui guardar.');
      setBusy(false);
    }
  };

  const input = (id, label, val, set, props = {}) => (
    <label className="v2-dsp-field" htmlFor={id}>
      <span className="v2-dsp-lbl">{label}</span>
      <FieldInput
        id={id}
        value={val}
        onChange={(e) => set(e.target.value)}
        className="v2-dsp-in"
        {...props}
      />
    </label>
  );

  return (
    <PremiumModal isOpen onClose={onClose} title={rule ? `${ruleLabel(rule)}${isQuantityRule(rule) ? ' · quantidade' : ''}` : (isQty ? 'Quanto costumas pôr' : 'Como cozinhas')} subtitle={rule ? 'O que a Carol usa sem perguntar' : 'A Carol passa a usar isto sem perguntar'} theme="coach" variant="bottom-sheet" maxWidth="max-w-md">
      <div className="v2-dsp-form" data-testid="food-rule-sheet">
        {!rule && (
          <div role="group" aria-label="Que tipo de hábito" className="v2-dsp-pair">
            {[['preparacao', 'Como cozinho'], ['quantidade', 'Quanto ponho']].map(([k, label]) => (
              <Chip key={k} type="button" variant="coach" active={kind === k} aria-pressed={kind === k} onClick={() => setKind(k)} className="w-full text-[14px]">
                {label}
              </Chip>
            ))}
          </div>
        )}
        {!rule && input('rule-topic', isQty ? 'De quê, e em quê (ex.: azeite na salada, manteiga no pão)' : 'O quê, e em quê (ex.: tempero da salada, ovos fritos)', topic, setTopic, { maxLength: isQty ? 27 : 40 })}
        {input('rule-value', rule?.status === 'varia' ? 'Varia: se afinal é sempre igual, diz como' : isQty ? 'Quanto (ex.: camada fina, um lado (~5 g))' : 'Como (ex.: azeite, azeite e vinagre, sem açúcar)', value, setValue, { maxLength: 60, autoFocus: true })}
        {error && <p role="alert" className="v2-dsp-err">{error}</p>}
        <div className="v2-fol-actions">
          <button
            type="button"
            disabled={busy || !(isQty && !rule ? qtyFood : topic.trim()) || !value.trim()}
            onClick={() => run(() => saveFoodRule({ userId: profile?.id, topic: savedTopic, value, existing: rule }), 'Guardado. A Carol já não pergunta')}
            className="v2-fol-btn is-coach"
          >
            Guardar
          </button>
          {rule && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => deleteFoodRule(rule.id), 'Esquecido. A Carol volta a perguntar')}
              className="v2-fol-btn is-danger-quiet"
            >
              Esquecer este hábito
            </button>
          )}
        </div>
        {rule && <p className="v2-dsp-note">Esquecido, a Carol volta a perguntar.</p>}
      </div>
    </PremiumModal>
  );
}
