import React, { useState, useMemo, useRef, useImperativeHandle, forwardRef } from 'react';
import { Footprints, Plus, Pencil, Trash2, Archive, RotateCcw, Sparkles, AlertTriangle, Loader2 } from 'lucide-react';
import { useAppStore } from '../../store';
import ACarregar, { useSlicesReady } from '../shared/ACarregar';
import { invokeEdgeFunctionWithTimeout } from '../../lib/supabase';
import { useToast } from '../shared/ToastProvider';
import { showUndoToast } from '../shared/undoToast';
import PremiumModal from '../shared/PremiumModal';
import UnsavedChangesModal from '../shared/UnsavedChangesModal';
import SaveErrorLine from '../shared/SaveErrorLine';
import { accountIdOf } from '../../utils/accountId';
import {
  wearStatus, shoeLabel, WEAR_LEVEL_LABELS, REFERENCE_WEIGHT_KG,
} from '../../utils/shoes';
import { fmtNumber } from '../../utils/dashboardVerdicts';
import { FieldInput, FieldSelect } from '../shared/registration/Field';
import { numberFromText } from '../../utils/numberText';
import '../../styles/v2-perfil-seccoes.css';
import { sameAccount } from '../../utils/accountScope';

// A cor de cada nível de desgaste. 'ok' é deliberadamente discreto — a maior
// parte dos pares está em bom estado e não precisa de chamar a atenção.
/* Ponto 3 do redesenho: 'atencao' e 'substituir' são os dois o coral --warn
   (aviso; o âmbar é da prova); 'excedida' é o vermelho do erro, 'ok' o verde do
   dentro-do-alvo. Design v2 (lote 2, 2026-12-07): sem pílula tingida; o nível
   diz-se em texto na cor, com o ponto, e a barra na mesma cor. */
const LEVEL_COLOR = {
  sem_estimativa: 'var(--v2-ink2)',
  ok: 'var(--ok)',
  atencao: 'var(--warn)',
  substituir: 'var(--warn)',
  excedida: 'var(--danger)',
};

const MONTHS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

const currentYear = new Date().getFullYear();
// 15 anos para trás chega para qualquer par que ainda esteja em uso.
const YEARS = Array.from({ length: 16 }, (_, i) => currentYear - i);

const emptyForm = {
  brand: '', model: '',
  startMonth: String(new Date().getMonth() + 1),
  startYear: String(currentYear),
  initial_km: '',
  lifespan_km: '',
  lifespan_source: null,
  lifespan_notes: '',
  shoe_category: '',
};

function startedOnLabel(iso) {
  if (!iso) return null;
  const [y, m] = iso.split('-');
  const monthName = MONTHS[Number(m) - 1];
  return monthName ? `${monthName} de ${y}` : y;
}

/* Os limites de um par (17.ª crítica, P2): até 5000 km já feitos, vida útil entre 100 e 3000 km. */
const SHOE_FIELDS = ['brand', 'model', 'initial_km', 'lifespan_km'];
const SHOE_FIELD_IDS = { brand: 'shoe-marca', model: 'shoe-modelo', initial_km: 'shoe-km-iniciais', lifespan_km: 'shoe-vida-util' };
const SHOE_KIND = { initial_km: 'decimal', lifespan_km: 'metros' };
// Um número que não se lê gravava-se em branco: o campo diz a frase dele, e o guardar trava.
const unreadable = (key, form) => !!SHOE_KIND[key] && numberFromText(SHOE_KIND[key], form[key], 'km') === null;
function shoeProblem(key, form) {
  if (key === 'brand') return String(form.brand || '').trim() ? null : 'Escreve a marca.';
  if (key === 'model') return String(form.model || '').trim() ? null : 'Escreve o modelo.';
  const read = numberFromText(SHOE_KIND[key], form[key], 'km');
  if (read === null || read === '') return null;
  const n = Number(read);
  if (key === 'initial_km' && (n < 0 || n > 5000)) return 'Escreve um valor entre 0 e 5000 km.';
  if (key === 'lifespan_km' && (n < 100 || n > 3000)) return 'Escreve um valor entre 100 e 3000 km.';
  return null;
}

/* forwardRef: o "Adicionar sapatilhas" do separador Equipamento vive agora na
   ActionBar fixa do Perfil (ponto 2 do handoff) e precisa de abrir o mesmo
   formulário que o botão "Adicionar" do cabeçalho deste cartão.
   Design v2 (lote 2, 2026-12-07): uma secção plana; cada par é uma linha com
   filete (sem cartão dentro do cartão), os km em Barlow Condensed, as ações em
   texto, e o formulário com os botões do v2. */
const ShoeCabinet = forwardRef(function ShoeCabinet(props, ref) {
  const { shoes, runs, profile, addShoe, updateShoe, deleteShoe } = useAppStore();
  // Até as sapatilhas chegarem, «A carregar…» em vez de «Ainda não tens sapatilhas» (21.ª crítica, n.º 1 e 12).
  const sapatilhasLidas = useSlicesReady(['shoes']);
  const { showToast } = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [openedForm, setOpenedForm] = useState(emptyForm);
  const [askLeave, setAskLeave] = useState(false);
  /* A falha ao guardar diz-se dentro da folha, por cima dos botões, e o foco vai ao «Guardar» (20.ª crítica,
     P2): o aviso vermelho tapava «Cancelar» e «Guardar», o foco caía no body, e ficava depois de guardar. */
  const [saveFailed, setSaveFailed] = useState(false);
  const saveBtnRef = useRef(null);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [askingCarol, setAskingCarol] = useState(false);
  // Os pares apagados à espera do fim do «Anular» (18.ª crítica, P2).
  const [hidden, setHidden] = useState(() => new Set());
  const hide = (id, on) => setHidden((h) => { const n = new Set(h); if (on) n.add(id); else n.delete(id); return n; });
  const [tried, setTried] = useState(false); // tentou guardar com erros: todos os campos dizem a sua frase

  const weightKg = profile?.weight_kg;

  const { active, retired } = useMemo(() => {
    const withWear = (shoes || []).filter((s) => !hidden.has(s.id)).map(s => ({ shoe: s, wear: wearStatus(s, runs || [], weightKg) }));
    return {
      active: withWear.filter(x => x.shoe.status !== 'aposentada')
        .sort((a, b) => (b.wear.pct ?? -1) - (a.wear.pct ?? -1)),
      retired: withWear.filter(x => x.shoe.status === 'aposentada'),
    };
  }, [shoes, runs, weightKg, hidden]);

  const setField = (key, value) => setForm(f => ({ ...f, [key]: value }));

  const openNew = () => {
    setSaveFailed(false);
    setEditingId(null);
    setForm(emptyForm);
    setOpenedForm(emptyForm);
    setTried(false);
    setFormOpen(true);
  };

  useImperativeHandle(ref, () => ({ openNew }), []);

  const openEdit = (shoe) => {
    const [y, m] = (shoe.started_on || '').split('-');
    setEditingId(shoe.id);
    setSaveFailed(false);
    const aberto = {
      brand: shoe.brand || '',
      model: shoe.model || '',
      startMonth: m ? String(Number(m)) : String(new Date().getMonth() + 1),
      startYear: y || String(currentYear),
      initial_km: shoe.initial_km != null ? String(shoe.initial_km) : '',
      lifespan_km: shoe.lifespan_km != null ? String(shoe.lifespan_km) : '',
      lifespan_source: shoe.lifespan_source || null,
      lifespan_notes: shoe.lifespan_notes || '',
      shoe_category: shoe.shoe_category || '',
    };
    setForm(aberto);
    setOpenedForm(aberto);
    setFormOpen(true);
  };

  const closeForm = () => {
    if (saving || askingCarol) return;
    setAskLeave(false);
    setSaveFailed(false);
    setFormOpen(false);
    setEditingId(null);
    setForm(emptyForm);
    setTried(false);
  };

  /* O ✕ e o Escape com o par por guardar perguntam (20.ª crítica, P2): fechavam e perdia-se tudo, sem aviso.
     «Cancelar» é escolher sair, e sai. */
  const formDirty = formOpen && JSON.stringify(form) !== JSON.stringify(openedForm);
  const requestClose = () => {
    if (saving || askingCarol) return;
    if (formDirty) { setAskLeave(true); return; }
    closeForm();
  };

  const handleAskCarol = async () => {
    const brand = form.brand.trim();
    const model = form.model.trim();
    if (!brand || !model) {
      showToast('Escreve a marca e o modelo primeiro.', 'error');
      return;
    }
    setAskingCarol(true);
    try {
      const { data, error } = await sameAccount(invokeEdgeFunctionWithTimeout(
        'estimate-shoe-lifespan', { body: { brand, model } }, 35000,
      ));
      if (error) throw new Error(error);
      if (data?.error) throw new Error(data.error);

      if (!data?.estimate) {
        // A Carol não reconheceu o modelo — não é um erro, é uma resposta.
        // O atleta escreve o valor à mão e segue a vida.
        showToast(data?.message || 'A Carol não conhece este modelo.', 'error');
        return;
      }
      setForm(f => ({
        ...f,
        lifespan_km: String(data.estimate.lifespan_km),
        lifespan_source: 'carol',
        lifespan_notes: data.estimate.rationale || '',
        shoe_category: data.estimate.category || '',
      }));
      showToast('A Carol estimou a vida útil deste modelo.');
    } catch (err) {
      console.error('[ShoeCabinet] Falha a pedir estimativa:', err);
      showToast(err.message || 'Não consegui falar com a Carol. Escreve o valor à mão.', 'error');
    } finally {
      setAskingCarol(false);
    }
  };

  const handleSave = async () => {
    const brand = form.brand.trim();
    const model = form.model.trim();
    /* Os erros no campo, como no Perfil (17.ª crítica, P2): eram avisos empilhados, sem aria-invalid nem
       foco, e 99 999 km de vida útil passavam. */
    const bad = SHOE_FIELDS.find((k) => shoeProblem(k, form) || unreadable(k, form));
    if (bad) {
      setTried(true);
      document.getElementById(SHOE_FIELD_IDS[bad])?.focus();
      return;
    }

    const lifespanRaw = form.lifespan_km.trim();
    const lifespan = lifespanRaw === '' ? null : Math.round(Number(numberFromText('metros', lifespanRaw, 'km')));
    const initialRaw = form.initial_km.trim();
    const initial = initialRaw === '' ? 0 : Number(numberFromText('decimal', initialRaw, 'km'));

    const payload = {
      brand, model,
      started_on: `${form.startYear}-${String(form.startMonth).padStart(2, '0')}-01`,
      initial_km: initial,
      lifespan_km: lifespan,
      // Se o atleta mexeu no número depois de a Carol responder, a origem
      // passa a ser dele — senão o cartão continuava a dizer "estimado pela
      // Carol" por cima de um valor que ela nunca deu.
      lifespan_source: lifespan == null ? null : (form.lifespan_source || 'manual'),
      lifespan_notes: form.lifespan_notes.trim() || null,
      shoe_category: form.shoe_category.trim() || null,
    };

    setSaving(true);
    setSaveFailed(false);
    const ok = editingId ? await updateShoe(editingId, payload) : await addShoe(payload);
    setSaving(false);

    if (!ok) {
      setSaveFailed(true);
      setTimeout(() => saveBtnRef.current?.focus(), 0);
      return;
    }
    showToast(editingId ? 'Sapatilhas atualizadas' : 'Sapatilhas adicionadas ao armário', { haptic: 'success' });
    setFormOpen(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  const handleToggleRetired = async (shoe) => {
    const retiring = shoe.status !== 'aposentada';
    const ok = await updateShoe(shoe.id, {
      status: retiring ? 'aposentada' : 'ativa',
      retired_at: retiring ? new Date().toISOString() : null,
    });
    if (ok) {
      showUndoToast(showToast, retiring ? 'Par aposentado' : 'Par de volta ao ativo', () => updateShoe(shoe.id, {
        status: shoe.status || 'ativa', retired_at: shoe.retired_at || null,
      }));
    } else {
      // Falhava em silêncio: o par ficava como estava, sem uma palavra (21.ª crítica, n.º 44).
      showToast('Não consegui guardar. Tenta de novo.', 'error');
    }
  };

  /* Apagar com «Anular», como a Despensa e a Memória (18.ª crítica, P2): era uma janela de pergunta e um
     DELETE imediato, com o foco no título. Sai já da lista, o aviso diz qual, e só se apaga quando o aviso
     acaba, na conta de quem apagou. O foco vai ao par seguinte, ou ao «+». */
  const handleDelete = (shoe) => {
    const userId = accountIdOf(useAppStore.getState());
    const lista = [...active, ...retired].map((x) => x.shoe);
    const i = lista.findIndex((x) => x.id === shoe.id);
    const next = lista[i + 1] || lista[i - 1];
    const focar = (id) => setTimeout(() => {
      (document.querySelector(`[data-shoe-id="${id}"] button`) || document.querySelector('[aria-label="Adicionar sapatilhas"]'))?.focus();
    }, 0);
    hide(shoe.id, true);
    let undone = false;
    showToast(`«${shoeLabel(shoe)}» eliminado do armário.`, {
      type: 'success',
      action: { label: 'Anular', onClick: () => { undone = true; hide(shoe.id, false); showToast('Anulado.'); focar(shoe.id); } },
      onExpire: async () => {
        if (undone) return;
        if (accountIdOf(useAppStore.getState()) !== userId) { hide(shoe.id, false); return; }
        const ok = await deleteShoe(shoe.id, userId);
        hide(shoe.id, false);
        if (!ok && accountIdOf(useAppStore.getState()) === userId) showToast(`Não consegui eliminar «${shoeLabel(shoe)}». Voltou para o armário.`, 'error');
      },
    });
    focar(next?.id);
  };

  return (
    <section className="v2-pfs-sec" aria-labelledby="armario-sapatilhas-t">
      <div className="v2-pfs-head">
        <h3 id="armario-sapatilhas-t" className="v2-sec-h">Armário de sapatilhas</h3>
        <button type="button" aria-label="Adicionar sapatilhas" onClick={openNew} className="v2-pfs-add">
          <Plus size={20} aria-hidden="true" />
        </button>
      </div>

      <p className="v2-pfs-p" style={{ marginTop: 4 }}>
        Os km de cada par somam-se sozinhos a partir das corridas em que o
        escolheres. A vida útil mostrada já está ajustada ao teu peso
        {/* Vírgula decimal, como o resto da app (design-system: "72,4 kg"). */}
        {weightKg ? ` (${fmtNumber(weightKg)} kg)` : ''}. Um corredor mais pesado gasta
        a entressola mais depressa.
      </p>

      {!sapatilhasLidas && active.length === 0 && retired.length === 0 && <ACarregar className="v2-pfs-empty" testId="shoes-loading" />}
      {sapatilhasLidas && active.length === 0 && retired.length === 0 && (
        <p className="v2-pfs-empty">
          Ainda não tens sapatilhas no armário. Adiciona um par para
          começares a contar os km.
        </p>
      )}

      {active.length > 0 && (
        <div className="v2-pfs-shoes" style={{ marginTop: 10 }}>
          {active.map(({ shoe, wear }) => (
            <ShoeRow
              key={shoe.id}
              shoe={shoe}
              wear={wear}
              onEdit={() => openEdit(shoe)}
              onToggleRetired={() => handleToggleRetired(shoe)}
              onDelete={() => handleDelete(shoe)}
            />
          ))}
        </div>
      )}

      {retired.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <h4 className="v2-pfs-label" style={{ margin: '0 0 2px' }}>Aposentadas</h4>
          <div className="v2-pfs-shoes">
            {retired.map(({ shoe, wear }) => (
              <ShoeRow
                key={shoe.id}
                shoe={shoe}
                wear={wear}
                onEdit={() => openEdit(shoe)}
                onToggleRetired={() => handleToggleRetired(shoe)}
                onDelete={() => handleDelete(shoe)}
              />
            ))}
          </div>
        </div>
      )}

      {/* ── Formulário (novo / editar) ─────────────────────────────────── */}
      <PremiumModal
        isOpen={formOpen}
        onClose={requestClose}
        title={editingId ? 'Editar sapatilhas' : 'Novas sapatilhas'}
        subtitle={editingId ? shoeLabel(form) : 'Adicionar um par ao armário'}
        icon={Footprints}
        theme="run"
        variant="dialog"
        maxWidth="max-w-lg"
      >
        <div className="v2-pfs-form">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Marca" htmlFor="shoe-marca">
              <FieldInput
                id="shoe-marca"
                problem={shoeProblem('brand', form)}
                showProblem={tried}
                value={form.brand}
                onChange={e => setField('brand', e.target.value)}
                placeholder="Nike"
              />
            </Field>
            <Field label="Modelo" htmlFor="shoe-modelo">
              <FieldInput
                id="shoe-modelo"
                problem={shoeProblem('model', form)}
                showProblem={tried}
                value={form.model}
                onChange={e => setField('model', e.target.value)}
                placeholder="Pegasus 40"
              />
            </Field>
          </div>

          <Field label="Início de utilização" htmlFor="shoe-inicio-mes">
            <div className="grid grid-cols-2 gap-3">
              <FieldSelect
                id="shoe-inicio-mes"
                aria-label="Mês de início de utilização"
                value={form.startMonth}
                onChange={e => setField('startMonth', e.target.value)}
              >
                {MONTHS.map((m, i) => (
                  <option key={m} value={String(i + 1)}>{m}</option>
                ))}
              </FieldSelect>
              <FieldSelect
                aria-label="Ano de início de utilização"
                value={form.startYear}
                onChange={e => setField('startYear', e.target.value)}
              >
                {YEARS.map(y => <option key={y} value={String(y)}>{y}</option>)}
              </FieldSelect>
            </div>
          </Field>

          <Field
            label="Km que já tinham ao registar"
            hint="Deixa a zero se o par é novo."
            htmlFor="shoe-km-iniciais"
          >
            <FieldInput
              id="shoe-km-iniciais"
              number="decimal"
              problem={shoeProblem('initial_km', form)}
              showProblem={tried}
              value={form.initial_km}
              onChange={e => setField('initial_km', e.target.value)}
              placeholder="0"
            />
          </Field>

          <div className="v2-pfs-life">
            <div className="v2-pfs-life-h">
              <label htmlFor="shoe-vida-util">Vida útil (km)</label>
              <button type="button" onClick={handleAskCarol} disabled={askingCarol || saving} className="v2-pfs-ask">
                {askingCarol
                  ? <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> A perguntar…</>
                  : <><Sparkles size={16} aria-hidden="true" /> Perguntar à Carol</>}
              </button>
            </div>
            <FieldInput
              id="shoe-vida-util"
              number="metros"
              problem={shoeProblem('lifespan_km', form)}
              showProblem={tried}
              value={form.lifespan_km}
              onChange={e => setForm(f => ({ ...f, lifespan_km: e.target.value, lifespan_source: 'manual' }))}
              placeholder="ex.: 700"
            />
            <p className="v2-pfs-field-h">
              Valor de referência para um corredor de {REFERENCE_WEIGHT_KG} kg. A app
              ajusta-o ao teu peso. A Carol consegue estimá-lo a partir da marca e
              modelo; se não conhecer o par, escreve-o à mão.
            </p>
            {form.lifespan_notes && (
              <p className="v2-pfs-carol-note">{form.lifespan_notes}</p>
            )}
          </div>

          <SaveErrorLine className="" message={saveFailed ? 'Não consegui guardar as sapatilhas. Tenta novamente.' : null} />
          <div className="v2-pfs-form-acts">
            <button type="button" onClick={closeForm} disabled={saving} className="v2-pfs-btn">
              Cancelar
            </button>
            <button
              ref={saveBtnRef}
              type="button"
              // A guardar, focável (21.ª crítica, n.º 31): desativado, o foco caía no início da página.
              onClick={() => { if (!saving) handleSave(); }}
              disabled={askingCarol}
              aria-disabled={saving || undefined}
              aria-busy={saving || undefined}
              className="v2-pfs-btn is-primary"
            >
              {saving ? 'A guardar…' : 'Guardar'}
            </button>
          </div>
        </div>
      </PremiumModal>
      <UnsavedChangesModal
        isOpen={askLeave}
        isSaving={saving}
        onSaveAndLeave={() => { setAskLeave(false); handleSave(); }}
        onDiscardAndLeave={closeForm}
        onCancel={() => setAskLeave(false)}
      />
    </section>
  );
});

export default ShoeCabinet;


/* `htmlFor` liga a etiqueta ao campo que o Field embrulha — sem isto a
   etiqueta é só visual e o campo chega ao leitor de ecrã sem nome
   (auditoria a11y). Quem usa passa o mesmo id ao controlo em children. */
function Field({ label, hint, htmlFor, children }) {
  return (
    <div className="v2-pfs-field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <p className="v2-pfs-field-h">{hint}</p>}
    </div>
  );
}

function ShoeRow({ shoe, wear, onEdit, onToggleRetired, onDelete }) {
  const color = LEVEL_COLOR[wear.level] || LEVEL_COLOR.sem_estimativa;
  const retired = shoe.status === 'aposentada';
  // A barra é o desgaste real, mas visualmente trava nos 100% — passar disso
  // transbordava o contentor e deixava de se ler como proporção.
  const barPct = wear.pct == null ? 0 : Math.min(100, wear.pct);
  const sub = [startedOnLabel(shoe.started_on), shoe.shoe_category].filter(Boolean).join(' · ');

  return (
    <div className={`v2-pfs-shoe${retired ? ' is-retired' : ''}`} data-shoe-id={shoe.id}>
      <div className="v2-pfs-shoe-top">
        <div className="min-w-0">
          <p className="v2-pfs-shoe-n">{shoeLabel(shoe)}</p>
          {sub && <p className="v2-pfs-shoe-s">{sub}</p>}
        </div>
        {/* Mesmo aposentado, mostra o desgaste com que o par ficou — que
            estão aposentados já se percebe pelo título da lista. */}
        <span className="v2-pfs-wear" style={{ color }}>
          <i aria-hidden="true" />{WEAR_LEVEL_LABELS[wear.level]}
        </span>
      </div>

      {wear.level === 'sem_estimativa' ? (
        <p className="v2-pfs-shoe-km" style={{ justifyContent: 'flex-start' }}>
          <span><b className="v2-num">{wear.km}</b> km acumulados, sem vida útil definida</span>
        </p>
      ) : (
        <>
          <div className="v2-pfs-shoe-km">
            <span>
              <b className="v2-num">{wear.km}</b> / {wear.lifespanKm} km
            </span>
            <span className="v2-num" style={{ color }}>{wear.pct}%</span>
          </div>
          <div className="v2-pfs-shoe-bar">
            <i style={{ width: `${barPct}%`, background: color }} />
          </div>
          {!retired && (wear.level === 'substituir' || wear.level === 'excedida') && (
            <p className="v2-pfs-shoe-warn">
              <AlertTriangle size={14} aria-hidden="true" style={{ color }} />
              {wear.level === 'excedida'
                ? `Já passaste a vida útil estimada em ${Math.abs(wear.remainingKm)} km. Correr com a entressola gasta aumenta o risco de lesão. Está na hora de trocar.`
                : `Faltam cerca de ${wear.remainingKm} km para o fim da vida útil. Começa a pensar no par seguinte.`}
            </p>
          )}
        </>
      )}

      <div className="v2-pfs-acts">
        <RowAction icon={Pencil} label="Editar" onClick={onEdit} />
        <RowAction
          icon={retired ? RotateCcw : Archive}
          label={retired ? 'Reativar' : 'Aposentar'}
          onClick={onToggleRetired}
        />
        <RowAction icon={Trash2} label="Eliminar" onClick={onDelete} danger />
      </div>
    </div>
  );
}

function RowAction({ icon: Icon, label, onClick, danger }) {
  return (
    <button type="button" onClick={onClick} className={`v2-pfs-act${danger ? ' is-danger' : ''}`}>
      <Icon size={16} aria-hidden="true" /> {label}
    </button>
  );
}
