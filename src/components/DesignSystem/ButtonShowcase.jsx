import React, { useState } from 'react';
import { ChevronRight, Pencil, Plus } from 'lucide-react';
import Button from '../shared/Button';

/* Os grupos do conjunto fechado, pela ordem da documentação no topo do v2-components.css. */
const BTN_GROUPS = [
  { title: 'A ação principal (.v2-btn)', note: '48 px no fim de um ecrã; is-sm (44 px) dentro de cartões e folhas.', items: [
    ['v2-btn', 'Guardar'],
    ['v2-btn is-race', 'Registar a prova'],
    ['v2-btn is-coach', 'Falar com a Carol'],
    ['v2-btn is-quiet', 'Cancelar'],
    ['v2-btn is-danger', 'Apagar de vez'],
    ['v2-btn is-danger-quiet is-sm', 'Remover'],
    ['v2-btn is-add is-ic', 'Acrescentar'],
    ['v2-btn is-quiet is-sm is-auto', 'Lado a lado'],
    ['v2-btn is-quiet is-sm is-auto', 'Escolhida', 'aria-pressed'],
    ['v2-btn is-quiet is-sm is-sq', 'Editar'],
  ] },
  { title: 'A ação de texto (.v2-act)', note: 'Sem caixa, tinta 2; is-acc, is-race e is-danger dão a cor.', items: [
    ['v2-act', 'Ver mais'],
    ['v2-act is-acc', 'Abrir'],
    ['v2-act is-race', 'Editar a prova'],
    ['v2-act is-danger', 'Apagar'],
    ['v2-act is-icon', 'Editar (só o ícone)'],
  ] },
  { title: 'A linha (.v2-row)', note: 'Para abrir um ecrã ou uma folha: título, linha de baixo e o chevron.', items: [
    ['v2-row is-solo', 'Linha sozinha'],
    ['v2-row is-line', 'Linha numa secção'],
  ] },
  { title: 'A ligação (.v2-link)', note: 'Uma saída discreta, sublinhada, no fim de um bloco.', items: [
    ['v2-link', 'Escrever à mão'],
  ] },
];

export default function ButtonShowcase() {
  const [activeCategory, setActiveCategory] = useState('typography');

  return (
    <div className="min-h-screen bg-[var(--bg-app)] p-6 text-[var(--text-1)] pb-24 overflow-y-auto">
      <div className="max-w-6xl mx-auto space-y-8">
        
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold text-white">Auditoria UI & Design System</h1>
          <p className="text-[var(--text-3)]">
            Comparativo visual de todas as fontes, caixas de texto e botões encontrados na app. 
            Usa as abas abaixo para navegar e decidir quais devem ser os estilos padrão.
          </p>
        </div>

        <div className="flex gap-2 p-1.5 bg-[var(--surface-glass)] backdrop-blur-[20px] border border-white/60 rounded-2xl shadow-[0_16px_40px_rgba(0,0,0,0.3),inset_0_2px_10px_rgba(255,255,255,0.6)]">
          {['typography', 'inputs', 'buttons'].map((cat) => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={`flex-1 py-2.5 rounded-xl font-bold text-sm capitalize transition-all duration-300 ${
                activeCategory === cat ? 'bg-[var(--surface-faint)] text-[var(--text-1)] shadow-sm' : 'text-[var(--text-3)] hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {activeCategory === 'typography' && (
          <div className="space-y-6">
            <h2 className="text-xl font-bold text-white border-b border-[var(--border-glass)] pb-2">Tipografia & Títulos (Discrepâncias Encontradas)</h2>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="bg-[var(--surface-glass)] border border-[var(--border-glass)] p-5 rounded-2xl">
                <span className="text-[11px] text-[var(--text-3)] font-mono mb-2 block">text-3xl font-bold text-white (App.jsx, Home.jsx)</span>
                <h1 className="text-3xl font-bold text-white">Título Principal H1</h1>
              </div>
              <div className="bg-[var(--surface-glass)] border border-[var(--border-glass)] p-5 rounded-2xl">
                <span className="text-[11px] text-[var(--text-3)] font-mono mb-2 block">text-2xl font-bold text-[var(--text-1)] (Dashboard.jsx)</span>
                <h2 className="text-2xl font-bold text-[var(--text-1)]">Subtítulo H2 (Legado text-[var(--text-1)])</h2>
              </div>
              <div className="bg-[var(--surface-glass)] border border-[var(--border-glass)] p-5 rounded-2xl">
                <span className="text-[11px] text-[var(--text-3)] font-mono mb-2 block">text-xl font-bold text-[var(--text-1)] (RunDashboard.jsx)</span>
                <h2 className="text-xl font-bold text-[var(--text-1)]">Subtítulo H2 Menor</h2>
              </div>
              <div className="bg-[var(--surface-glass)] border border-[var(--border-glass)] p-5 rounded-2xl">
                <span className="text-[11px] text-[var(--text-3)] font-mono mb-2 block">text-sm font-semibold text-[var(--text-1)] (Cards)</span>
                <h2 className="text-sm font-semibold text-[var(--text-1)]">Cabeçalho de Cartão (text-sm)</h2>
              </div>
              <div className="bg-[var(--surface-glass)] border border-[var(--border-glass)] p-5 rounded-2xl">
                <span className="text-[11px] text-[var(--text-3)] font-mono mb-2 block">text-xs font-bold text-[var(--text-3)] (Labels de Registo)</span>
                <label className="text-xs font-bold text-[var(--text-3)]">Label de Formulário (text-xs)</label>
              </div>
              <div className="bg-[var(--surface-glass)] border border-[var(--border-glass)] p-5 rounded-2xl">
                <span className="text-[11px] text-[var(--text-3)] font-mono mb-2 block">text-[11px] font-semibold text-[var(--text-3)] (Labels de BI)</span>
                <label className="text-[11px] font-semibold text-[var(--text-3)]">Label Pequena (11px)</label>
              </div>
            </div>
            
            <div className="bg-[var(--surface-glass)] border border-[var(--border-glass)] p-5 rounded-2xl mt-6">
              <h3 className="font-bold text-[var(--accent)] mb-2">Sugestão de Padronização:</h3>
              <ul className="list-disc pl-5 text-sm text-[var(--text-3)] space-y-1">
                <li>H1: <code className="text-[11px] bg-black/30 px-1 rounded">text-3xl font-bold text-white</code></li>
                <li>H2 (Páginas): <code className="text-[11px] bg-black/30 px-1 rounded">text-2xl font-bold text-white</code></li>
                <li>Labels (Formulários): <code className="text-[11px] bg-black/30 px-1 rounded">text-xs font-bold text-[var(--text-3)] uppercase tracking-wider</code></li>
              </ul>
            </div>
          </div>
        )}

        {activeCategory === 'inputs' && (
          <div className="space-y-6">
            <h2 className="text-xl font-bold text-white border-b border-[var(--border-glass)] pb-2">Caixas de Texto e Selects</h2>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="bg-[var(--surface-glass)] border border-[var(--border-glass)] p-5 rounded-2xl">
                <span className="text-[11px] text-[var(--text-3)] font-mono mb-2 block">w-full bg-[var(--surface-soft)] border border-[var(--border-glass)] rounded-xl px-4 py-3 text-sm (RunRegistration.jsx)</span>
                <input placeholder="Exemplo de Input Legado" className="w-full bg-[var(--surface-soft)] border border-[var(--border-glass)] rounded-xl px-4 py-3 text-sm text-[var(--text-1)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--mod-corrida-to)]" />
              </div>
              <div className="bg-[var(--surface-glass)] border border-[var(--border-glass)] p-5 rounded-2xl">
                <span className="text-[11px] text-[var(--text-3)] font-mono mb-2 block">w-full bg-[var(--surface-soft)] border border-[var(--border-glass)] rounded-xl px-3 py-2 text-sm (Coach.jsx)</span>
                <input placeholder="Input Menor (py-2 px-3)" className="w-full bg-[var(--surface-soft)] border border-[var(--border-glass)] rounded-xl px-3 py-2 text-sm text-[var(--text-1)] placeholder:text-[var(--text-muted)] focus:outline-none" />
              </div>
              <div className="bg-[var(--surface-glass)] border border-[var(--border-glass)] p-5 rounded-2xl">
                <span className="text-[11px] text-[var(--text-3)] font-mono mb-2 block">w-full bg-[var(--surface-soft)] border-b-2 border-[var(--border-glass)] px-4 py-3 text-lg font-bold (Legacy Title Input)</span>
                <input placeholder="Input de Título sem borderRadius" className="w-full bg-[var(--surface-soft)] border-b-2 border-[var(--border-glass)] px-4 py-3 text-lg font-bold text-[var(--text-1)] placeholder:text-[var(--text-muted)] focus:outline-none" />
              </div>
            </div>

            <div className="bg-[var(--surface-glass)] border border-[var(--border-glass)] p-5 rounded-2xl mt-6">
              <h3 className="font-bold text-[var(--accent)] mb-2">Sugestão de Padronização (Dark Glass):</h3>
              <span className="text-[11px] text-[var(--text-3)] font-mono mb-2 block">w-full bg-[var(--surface-glass)] border border-[var(--border-glass)] rounded-2xl px-4 py-3 text-sm text-white placeholder:text-[var(--text-muted)] focus:ring-2 focus:ring-[var(--accent)]</span>
              <input placeholder="Input Glass Premium" className="w-full bg-[var(--surface-glass)] border border-[var(--border-glass)] rounded-2xl px-4 py-3 text-sm text-white placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />
            </div>
          </div>
        )}

        {activeCategory === 'buttons' && (
          /* Lote 7 (r32 §1): o catálogo mostra o conjunto fechado que a app usa (.v2-btn, .v2-act,
             .v2-row, .v2-link, v2-components.css), em vez dos botões antigos que já saíram. */
          <div className="space-y-6">
            <h2 className="v2-sec-h is-big">Botões: o conjunto fechado</h2>
            <p className="v2-sub">Só estas classes. Raio 8, só tokens, sem gradientes nem sombras, alvo de 44 px no mínimo.</p>
            {BTN_GROUPS.map((g) => (
              <section key={g.title} className="v2-hero" style={{ display: 'block' }} aria-label={g.title}>
                <h3 className="v2-sec-h">{g.title}</h3>
                <p className="v2-sec-sub" style={{ marginTop: 4 }}>{g.note}</p>
                {g.items.map(([cls, label, extra]) => (
                  <div key={cls + label} style={{ marginTop: 12 }}>
                    <code className="v2-num" style={{ display: 'block', fontSize: 12, color: 'var(--v2-ink2)' }}>{cls}{extra ? ` ${extra}` : ''}</code>
                    {cls.startsWith('v2-row') ? (
                      <button type="button" className={cls}>
                        <span className="v2-row-m"><span className="v2-row-t">{label}</span><span className="v2-row-s">A linha inteira é o alvo</span></span>
                        <ChevronRight size={18} aria-hidden="true" />
                      </button>
                    ) : cls.includes('is-icon') || cls.includes('is-sq') ? (
                      <button type="button" className={cls} aria-label={label}><Pencil size={18} aria-hidden="true" /></button>
                    ) : (
                      <button type="button" className={cls} aria-pressed={extra === 'aria-pressed' ? true : undefined}>
                        {cls.includes('is-ic') && <Plus size={18} aria-hidden="true" />}{label}
                      </button>
                    )}
                  </div>
                ))}
              </section>
            ))}
            <section className="v2-hero" style={{ display: 'block' }} aria-label="O componente Button">
              <h3 className="v2-sec-h">O &lt;Button&gt; partilhado</h3>
              <p className="v2-sec-sub" style={{ marginTop: 4 }}>Desenha a mesma .v2-btn (lote 3).</p>
              <Button variant="primary" className="w-full">Button variant=&quot;primary&quot;</Button>
              <Button variant="secondary" className="w-full">Button variant=&quot;secondary&quot;</Button>
              <Button variant="ghost" className="w-full">Button variant=&quot;ghost&quot;</Button>
              <Button variant="danger" className="w-full">Button variant=&quot;danger&quot;</Button>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
