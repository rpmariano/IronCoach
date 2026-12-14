import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Share2, Download, ArrowUpLeft, ArrowUpRight, ArrowDownLeft, ArrowDownRight } from 'lucide-react';
import { useEscapeClose } from '../shared/Sheet';
import PfsScreenV2 from '../Perfil/PfsScreenV2';
import '../../styles/v2-provas-folhas.css';
import Warning, { WarningAction } from '../shared/Warning';
import { supabase } from '../../lib/supabase';
import { useAppStore } from '../../store';
import { sameAccount } from '../../utils/accountScope';
import { canvasToFile, muralFileName, muralCandidates } from '../../utils/raceMural';
import { canShareFiles, downloadFile, shareOrDownload } from '../../utils/shareFile';
import {
  STUDIO_FORMATS, STUDIO_TEMPLATES, STUDIO_THEMES, BRAND_CORNERS, MEDAL_CORNERS, STUDIO_GRAPHICS, MIN_STUDIO_ZOOM, MAX_STUDIO_ZOOM,
  studioLayout, muralData, defaultComposition, sanitizeComposition, switchTemplate, assignSlot, clearSlot,
  setSlotFocus, setSlotZoom, toggleGraphic, graphicUnavailableReason, coverCrop,
} from '../../utils/muralStudio';
import { loadStudioAssets, renderMuralStudio } from '../../utils/muralStudioDraw';

/* O estúdio do mural (pedido 2026-09-14): o mural automático não servia —
   a app escolhia pelo atleta e nunca acertava. Aqui é ele que monta, em três
   passos, com a pré-visualização sempre à vista:

   1. Modelo — formato (feed, story, quadrado) e modelo (Capa, Mosaicos,
      Troféu, Só números), cada um com espaços para fotos.
   2. Fotos — toca-se num espaço (na pré-visualização ou na lista) e
      escolhe-se a memória; arrasta-se a foto para a mover e desliza-se para
      ampliar (pedido 2026-09-14 — o ponto de foco fixo saiu).
   3. Grafismos — peças prontas que se ligam e desligam, o tema de cor e o
      canto da marca, que vai sempre. Desde 2026-09-22 há mais uma: os
      BADGES desta prova (fase 4 da reforma da gamificação), o anel com o
      número, igual ao da Vitrina. É mais um grafismo, não um motor novo — a
      lista vem já filtrada de `badgesForRace` (utils/badges.js).

   A composição grava-se na prova (`race_events.mural_composition`, pedido
   2026-09-14 — antes só ficava no telemóvel), por update à parte com
   debounce, como a hora da corrida; `onSaved` deixa quem monta tratar do
   store, como nas Memórias e no Balanço, para não repor um rascunho aberto
   noutro sítio. A legenda da Carol saiu: o texto do mural chega. */

const PREVIEW_SCALE = 0.4;
const PERSIST_DEBOUNCE_MS = 600;
const CROP_MAX_PX = 260;
const STEPS = [
  { key: 'modelo', label: 'Modelo' },
  { key: 'fotos', label: 'Fotos' },
  { key: 'grafismos', label: 'Grafismos' },
];
/* Um `[]` escrito como valor por omissão de um parâmetro nasce OUTRA VEZ a
   cada render — e `data` (um useMemo que depende dele) rebentava a cada
   render, o que refazia a pré-visualização em ciclo. Uma lista vazia só,
   partilhada, é o que mantém a identidade estável. */
const VAZIO = Object.freeze([]);

const CORNER_ICONS = { tl: ArrowUpLeft, tr: ArrowUpRight, bl: ArrowDownLeft, br: ArrowDownRight };
const GRAPHIC_LABEL = Object.fromEntries(STUDIO_GRAPHICS.map((g) => [g.key, g.label]));


export default function RaceMuralSheet({ race, run, seconds, classification = '', achievements = VAZIO, badges = VAZIO, memoryUrls, onSaved, onClose }) {
  const photosKey = (memoryUrls?.photos || []).join('|');
  const candidates = useMemo(() => muralCandidates({
    photos: memoryUrls?.photos || [],
    medal: memoryUrls?.medal || null,
    diploma: memoryUrls?.diploma || null,
    diplomaPath: race?.diploma_path || '',
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [photosKey, memoryUrls?.medal, memoryUrls?.diploma, race?.diploma_path]);
  const candidatesKey = candidates.map((c) => `${c.id}=${c.url}`).join('|');
  const data = useMemo(
    () => muralData({ race, run, seconds, classification, achievements, badges }),
    [race, run, seconds, classification, achievements, badges],
  );

  const storedRef = useRef(null);
  const touchedRef = useRef(false);
  const [composition, setComposition] = useState(() => {
    const fallback = defaultComposition({ candidates, data });
    // Já vem com a prova (select('*')) — sem pedido à parte.
    storedRef.current = race?.mural_composition || null;
    return sanitizeComposition(storedRef.current, fallback);
  });
  const update = (fn) => {
    touchedRef.current = true;
    setComposition((prev) => fn(prev));
  };

  /* Grava na prova por update à parte, com debounce (o mesmo padrão da hora
     da corrida/refeição): um erro fica só na consola — a composição
     continua a valer para partilhar já, só não sobrevive a fechar sem
     ligação. `onSaved` deixa quem monta tratar do store (como nas Memórias
     e no Balanço); sem ele, escreve direto. */
  const persistTimerRef = useRef(null);
  const persistComposition = async (next) => {
    if (!race?.id) return;
    try {
      const { error } = await sameAccount(supabase.from('race_events').update({ mural_composition: next }).eq('id', race.id));
      if (error) throw error;
      if (onSaved) {
        onSaved({ mural_composition: next });
      } else {
        const store = useAppStore.getState();
        store.setRaceEvents((store.raceEvents || []).map((e) => (e.id === race.id ? { ...e, mural_composition: next } : e)));
      }
    } catch (err) {
      console.warn('Composição do mural não gravada', err);
    }
  };
  useEffect(() => {
    if (!touchedRef.current) return undefined;
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    persistTimerRef.current = setTimeout(() => {
      // Já disparou: `handleClose` não tem mais nada pendente para gravar
      // outra vez (revisão pré-deploy 2026-09-14 — sem isto, fechar mesmo
      // neste instante repetia a mesma escrita).
      persistTimerRef.current = null;
      persistComposition(composition);
    }, PERSIST_DEBOUNCE_MS);
    return () => { if (persistTimerRef.current) clearTimeout(persistTimerRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composition, race?.id]);
  // Fechar com uma alteração ainda por gravar (dentro dos 600ms): grava já,
  // em vez de a perder.
  const handleClose = () => {
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
      if (touchedRef.current) persistComposition(composition);
    }
    onClose?.();
  };

  // As memórias chegam assinadas depois de a persiana abrir: sem nada
  // guardado e sem o atleta ter mexido, a composição por omissão refaz-se
  // com elas.
  useEffect(() => {
    if (touchedRef.current || storedRef.current || !candidates.length) return;
    setComposition((prev) => ({
      ...defaultComposition({ candidates, data, template: prev.template, format: prev.format }),
      theme: prev.theme,
      brandCorner: prev.brandCorner,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidatesKey]);

  const [assets, setAssets] = useState({ images: {}, logo: null, ready: false });
  useEffect(() => {
    let cancelled = false;
    loadStudioAssets(candidates.map((c) => c.url))
      .then((loaded) => { if (!cancelled) setAssets({ ...loaded, ready: true }); })
      .catch(() => { if (!cancelled) setAssets({ images: {}, logo: null, ready: true }); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidatesKey]);

  const [preview, setPreview] = useState(null);
  const [dropped, setDropped] = useState([]);
  useEffect(() => {
    if (!assets.ready) return undefined;
    const timer = setTimeout(() => {
      try {
        const { canvas, dropped: out } = renderMuralStudio({
          composition, data, candidates, images: assets.images, logo: assets.logo, scale: PREVIEW_SCALE, placeholders: true,
        });
        setPreview(canvas.toDataURL('image/jpeg', 0.85));
        setDropped(out || []);
      } catch (err) {
        console.warn('Pré-visualização do mural falhou', err);
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [composition, data, candidates, assets]);

  const [step, setStep] = useState('modelo');
  const layout = studioLayout(composition.template, composition.format, composition.brandCorner);
  const slotIds = layout.slots.map((s) => s.id);
  const [selectedSlot, setSelectedSlot] = useState('s1');
  const activeSlot = slotIds.includes(selectedSlot) ? selectedSlot : slotIds[0];
  const labelOf = (id) => candidates.find((c) => c.id === id)?.label || '';
  const slotLabel = (slotId, i) => {
    const assigned = composition.slots?.[slotId];
    return `Espaço ${i + 1}${assigned ? ` · ${labelOf(assigned.id)}` : ' · vazio'}`;
  };
  const openSlot = (slotId) => { setSelectedSlot(slotId); setStep('fotos'); };

  // ── partilhar / guardar ──
  const [shareError, setShareError] = useState('');
  const fileName = muralFileName(race, composition.format);
  // A mesma partilha do plano de ritmos como imagem (utils/shareFile.js).
  const canShare = canShareFiles();
  const finalFile = async () => {
    const { canvas } = renderMuralStudio({ composition, data, candidates, images: assets.images, logo: assets.logo, scale: 1, placeholders: false });
    return canvasToFile(canvas, fileName);
  };
  const download = async (givenFile) => {
    setShareError('');
    try {
      downloadFile(givenFile || await finalFile());
    } catch (err) {
      console.warn('Guardar o mural falhou', err);
      setShareError('Não consegui guardar a imagem.');
    }
  };
  const share = async () => {
    setShareError('');
    try {
      await shareOrDownload(await finalFile(), race?.name || 'A minha prova');
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.warn('Partilha do mural falhou', err);
      setShareError('Não consegui abrir a partilha. Guarda a imagem e publica a partir da galeria.');
    }
  };

  const { width: W, height: H } = STUDIO_FORMATS[composition.format];
  const ratio = W / H;
  const assignedInActive = composition.slots?.[activeSlot];
  const focusCandidate = assignedInActive ? candidates.find((c) => c.id === assignedInActive.id) : null;
  const focusImage = focusCandidate ? assets.images[focusCandidate.url] : null;
  const naturalW = focusImage?.naturalWidth || focusImage?.width || 0;
  const naturalH = focusImage?.naturalHeight || focusImage?.height || 0;
  const activeSlotObj = layout.slots.find((s) => s.id === activeSlot);
  const slotAspect = activeSlotObj ? activeSlotObj.w / activeSlotObj.h : 1;
  // O visor tem sempre a proporção do ESPAÇO do modelo, não o seu tamanho em
  // píxeis do mural final — o recorte (o que fica visível) só depende da
  // proporção, por isso escolher um tamanho de ecrã cómodo dá o mesmo
  // resultado que desenhar direto no mural.
  const cropW = slotAspect >= 1 ? CROP_MAX_PX : CROP_MAX_PX * slotAspect;
  const cropH = slotAspect >= 1 ? CROP_MAX_PX / slotAspect : CROP_MAX_PX;
  const crop = naturalW && naturalH && assignedInActive
    ? coverCrop(naturalW, naturalH, cropW, cropH, assignedInActive.fx, assignedInActive.fy, assignedInActive.zoom)
    : null;
  const displayScale = crop ? cropW / crop.sw : 1;

  /* Arrastar move o centro do enquadramento; o zoom mantém-se fixo durante
     um gesto (o slider trata dele). `dragRef` guarda o ponto de partida e o
     recorte de então, para o cálculo não derivar com o arrastar contínuo. */
  const dragRef = useRef(null);
  const cropRef = useRef(null);
  const startDrag = (e) => {
    if (!crop || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, startFx: assignedInActive.fx, startFy: assignedInActive.fy, sw: crop.sw, sh: crop.sh };
  };
  const onDragMove = (e) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dxSource = (e.clientX - d.startX) / (cropW / d.sw);
    const dySource = (e.clientY - d.startY) / (cropH / d.sh);
    update((c) => setSlotFocus(c, activeSlot, d.startFx - dxSource / naturalW, d.startFy - dySource / naturalH));
  };
  const endDrag = (e) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch { /* já libertado */ }
    }
    dragRef.current = null;
  };
  useEffect(() => {
    const el = cropRef.current;
    if (!el) return undefined;
    // Sem isto, mover o dedo aqui para enquadrar também tentava fazer scroll
    // ao corpo do ecrã por baixo.
    const stopWhileDragging = (e) => {
      if (dragRef.current) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }
    };
    el.addEventListener('touchmove', stopWhileDragging, { passive: false });
    return () => el.removeEventListener('touchmove', stopWhileDragging);
  }, []);
  // Ecrã inteiro (pedido 2026-09-15: era persiana até 96dvh — o mural
  // ganha mais espaço para a pré-visualização, com o mesmo cabeçalho do
  // hub da prova e dos outros ecrãs de topo desta app). Esc continua a
  // fechar, como fechava a persiana — pela mesma pilha do Sheet.jsx
  // (useEscapeClose), não um listener à parte (achado na revisão pré-push
  // da promoção de um ecrã irmão a ecrã inteiro: um listener próprio não
  // sabe o que está empilhado por baixo dele).
  useEscapeClose(handleClose);

  const onCropKey = (e) => {
    const map = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!map[e.key] || !assignedInActive) return;
    e.preventDefault();
    const [dx, dy] = map[e.key];
    // A um zoom maior o mesmo toque em setas move menos da imagem, para o
    // nudge parecer sempre do mesmo tamanho visual.
    const nudge = 0.04 / (assignedInActive.zoom || MIN_STUDIO_ZOOM);
    update((c) => setSlotFocus(c, activeSlot, assignedInActive.fx + dx * nudge, assignedInActive.fy + dy * nudge));
  };

  // Ecrã inteiro v2 (PfsScreenV2: portal em document.body, o voltar e o nome da prova). O Escape é
  // deste ecrã, pela pilha partilhada (useEscapeClose, acima).
  const nome = race?.name || 'A prova';
  return (
    <PfsScreenV2
      title={<><span className="v2-pvf-kick">Mural</span>{nome}</>}
      ariaLabel={`Mural: ${race?.name || 'a prova'}`}
      backLabel="Fechar"
      onBack={handleClose}
      testId="race-mural-sheet"
    >
      {/* Pré-visualização, sempre à vista; os espaços tocam-se nela. */}
      <div className="v2-pvf-stage">
        <div className="v2-pvf-frame" style={{ width: `min(100%, calc(40dvh * ${ratio}))`, aspectRatio: `${W} / ${H}` }}>
          {preview
            ? <img src={preview} alt={`Mural da ${race?.name || 'prova'}`} data-testid="race-mural-preview" />
            : <div className="w-full h-full animate-pulse" role="status" aria-label="A compor o mural" />}
          {layout.slots.map((slot, i) => {
            const active = step === 'fotos' && slot.id === activeSlot;
            return (
              <button
                key={slot.id}
                type="button"
                data-testid={`race-mural-slot-${slot.id}`}
                aria-label={slotLabel(slot.id, i)}
                aria-pressed={active}
                onClick={() => openSlot(slot.id)}
                className={`v2-pvf-slot${slot.shape === 'circle' ? ' is-round' : ''}`}
                style={{ left: `${(slot.x / W) * 100}%`, top: `${(slot.y / H) * 100}%`, width: `${(slot.w / W) * 100}%`, height: `${(slot.h / H) * 100}%` }}
              />
            );
          })}
        </div>
        {dropped.length > 0 && (
          <p data-testid="race-mural-dropped" className="v2-pvf-warn">
            {`Não coube neste formato: ${dropped.map((k) => GRAPHIC_LABEL[k]).join(', ')}. Experimenta o Story ou desliga outro grafismo.`}
          </p>
        )}
        <div className="v2-pvf-chips" style={{ marginTop: 12 }} role="group" aria-label="Passos do mural">
          {STEPS.map((s) => (
            <button key={s.key} type="button" aria-pressed={step === s.key} data-testid={`race-mural-step-${s.key}`} onClick={() => setStep(s.key)} className="v2-pvf-chip">
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {step === 'modelo' && (
        <div data-testid="race-mural-panel-modelo">
          <p className="v2-pvf-h">Formato</p>
          <div className="v2-pvf-chips" role="group" aria-label="Formato do mural">
            {Object.entries(STUDIO_FORMATS).map(([key, f]) => (
              <button key={key} type="button" aria-pressed={composition.format === key} data-testid={`race-mural-format-${key}`} onClick={() => update((c) => ({ ...c, format: key }))} className="v2-pvf-chip is-col">
                <span className="v2-pvf-chip-t">{f.label}</span>
                <span className="v2-pvf-chip-d">{f.hint}</span>
              </button>
            ))}
          </div>

          <p className="v2-pvf-h">Modelo</p>
          <div className="v2-pvf-chips is-grid" role="group" aria-label="Modelo do mural">
            {STUDIO_TEMPLATES.map((t) => {
              const active = composition.template === t.key;
              const mini = studioLayout(t.key, composition.format, composition.brandCorner);
              return (
                <button key={t.key} type="button" aria-pressed={active} data-testid={`race-mural-template-${t.key}`} onClick={() => update((c) => switchTemplate(c, t.key, candidates))} className="v2-pvf-chip is-start">
                  <span aria-hidden="true" className="v2-pvf-mini" style={{ aspectRatio: `${mini.width} / ${mini.height}` }}>
                    {mini.slots.map((s) => (
                      <span key={s.id} style={{ left: `${(s.x / mini.width) * 100}%`, top: `${(s.y / mini.height) * 100}%`, width: `${(s.w / mini.width) * 100}%`, height: `${(s.h / mini.height) * 100}%`, borderRadius: s.shape === 'circle' ? '50%' : 2 }} />
                    ))}
                    <span style={{ left: '14%', right: '30%', height: 3, borderRadius: 2, opacity: 1, top: `${((mini.text.anchor === 'bottom' ? mini.text.bottom - 40 : mini.text.top + 10) / mini.height) * 100}%` }} />
                  </span>
                  <span className="min-w-0">
                    <span className="v2-pvf-chip-t">{t.label}</span>
                    <span className="v2-pvf-chip-d">{t.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {step === 'fotos' && (
        <div data-testid="race-mural-panel-fotos">
          {slotIds.length === 0 ? (
            <p className="v2-pvf-note" style={{ marginTop: 16 }}>O modelo Só números não leva fotografias. Escolhe outro modelo para as usares.</p>
          ) : (
            <>
              <p className="v2-pvf-h">Espaço</p>
              <div className="v2-pvf-chips is-scroll no-scrollbar" role="group" aria-label="Espaços do modelo">
                {slotIds.map((slotId, i) => (
                  <button key={slotId} type="button" aria-pressed={slotId === activeSlot} onClick={() => setSelectedSlot(slotId)} className="v2-pvf-chip is-fit">
                    {`Espaço ${i + 1}`}
                  </button>
                ))}
              </div>

              <p className="v2-pvf-h">Memória para este espaço</p>
              {candidates.length === 0 ? (
                <p className="v2-pvf-note">Junta fotografias, a medalha ou o diploma nas Memórias da prova para as usares aqui.</p>
              ) : (
                <div className="v2-pvf-cands" role="group" aria-label="Memórias da prova">
                  {candidates.map((c) => {
                    const inActive = assignedInActive?.id === c.id;
                    const usedIn = slotIds.findIndex((sid) => composition.slots?.[sid]?.id === c.id);
                    return (
                      <button key={c.id} type="button" data-testid={`race-mural-candidate-${c.id}`} aria-pressed={inActive} aria-label={`${c.label}${usedIn >= 0 ? `, no espaço ${usedIn + 1}` : ''}`} onClick={() => update((comp) => assignSlot(comp, activeSlot, c.id))} className="v2-pvf-cand">
                        <img src={c.url} alt="" className={usedIn >= 0 && !inActive ? 'is-used' : undefined} />
                        <span>{usedIn >= 0 ? `${c.label} · ${usedIn + 1}` : c.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {focusCandidate && (
                <>
                  <div className="v2-pvf-h is-row">
                    <span>Enquadramento</span>
                    <button type="button" onClick={() => update((c) => clearSlot(c, activeSlot))} className="v2-pvf-link">Tirar deste espaço</button>
                  </div>
                  <p className="v2-pvf-note" style={{ marginBottom: 8 }}>Arrasta a foto para a mover; desliza para ampliar.</p>
                  <div className="flex justify-center">
                    {crop ? (
                      <div
                        ref={cropRef}
                        tabIndex={0}
                        role="group"
                        data-testid="race-mural-crop"
                        aria-label="Enquadramento da foto: arrasta para mover, usa as setas para ajustar"
                        onPointerDown={startDrag}
                        onPointerMove={onDragMove}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                        onKeyDown={onCropKey}
                        className={`v2-pvf-crop${activeSlotObj?.shape === 'circle' ? ' is-round' : ''}`}
                        style={{ width: cropW, height: cropH }}
                      >
                        <img
                          src={focusCandidate.url}
                          alt=""
                          draggable={false}
                          style={{ position: 'absolute', left: -crop.sx * displayScale, top: -crop.sy * displayScale, width: naturalW * displayScale, height: naturalH * displayScale, maxWidth: 'none', pointerEvents: 'none' }}
                        />
                      </div>
                    ) : (
                      <div className={`v2-pvf-crop is-wait animate-pulse${activeSlotObj?.shape === 'circle' ? ' is-round' : ''}`} role="status" aria-label="A carregar a foto" style={{ width: cropW, height: cropH }} />
                    )}
                  </div>
                  {crop && (
                    <label className="v2-pvf-zoom">
                      <span className="shrink-0">Ampliar</span>
                      <input
                        type="range"
                        data-testid="race-mural-zoom"
                        aria-label="Ampliar a foto"
                        min={MIN_STUDIO_ZOOM}
                        max={MAX_STUDIO_ZOOM}
                        step={0.05}
                        value={assignedInActive.zoom ?? MIN_STUDIO_ZOOM}
                        onChange={(e) => update((c) => setSlotZoom(c, activeSlot, Number(e.target.value)))}
                      />
                    </label>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {step === 'grafismos' && (
        <div data-testid="race-mural-panel-grafismos">
          <p className="v2-pvf-h">Grafismos</p>
          <div className="v2-pvf-switches">
            {STUDIO_GRAPHICS.map((g) => {
              const reason = graphicUnavailableReason(g.key, { data, candidates, template: composition.template });
              const on = !reason && !!composition.graphics?.[g.key];
              return (
                <button key={g.key} type="button" role="switch" aria-checked={on} disabled={!!reason} data-testid={`race-mural-graphic-${g.key}`} onClick={() => update((c) => toggleGraphic(c, g.key))} className="v2-pvf-chip v2-pvf-switch">
                  <span className="min-w-0">
                    <span className="v2-pvf-chip-t">{g.label}</span>
                    {reason && <span className="v2-pvf-chip-d">{reason}</span>}
                  </span>
                  <span aria-hidden="true" className="v2-pvf-track"><i /></span>
                </button>
              );
            })}
          </div>

          <p className="v2-pvf-h">Cor</p>
          <div className="v2-pvf-chips" role="group" aria-label="Tema de cor">
            {Object.entries(STUDIO_THEMES).map(([key, t]) => (
              <button key={key} type="button" aria-pressed={composition.theme === key} data-testid={`race-mural-theme-${key}`} onClick={() => update((c) => ({ ...c, theme: key }))} className="v2-pvf-chip">
                {/* As cores do tema do mural (o que sai na imagem), não as da app. */}
                <span aria-hidden="true" className="v2-pvf-swatch" style={{ background: t.accent, borderColor: t.bg }} />
                {t.label}
              </button>
            ))}
          </div>

          <p className="v2-pvf-h">Canto da marca</p>
          <div className="v2-pvf-chips" role="group" aria-label="Canto da marca IronCoach">
            {Object.entries(BRAND_CORNERS).map(([key, label]) => {
              const Icon = CORNER_ICONS[key];
              return (
                <button key={key} type="button" aria-pressed={composition.brandCorner === key} aria-label={label} data-testid={`race-mural-corner-${key}`} onClick={() => update((c) => ({ ...c, brandCorner: key }))} className="v2-pvf-chip">
                  <Icon size={16} aria-hidden="true" />
                </button>
              );
            })}
          </div>

          {/* Um canto de verdade para a medalha (relatado 2026-09-14: ficava
              perto do texto, por cima do que estivesse na foto por baixo) —
              só faz sentido com uma medalha para pôr e num modelo que a
              mostre como decoração (o Troféu já a põe ao centro). Só cantos
              de cima (achado na revisão pré-deploy 2026-09-14: em baixo caía
              sempre em cima do texto, que ocupa a banda de baixo da tela). */}
          {!graphicUnavailableReason('medalhao', { data, candidates, template: composition.template }) && (
            <>
              <p className="v2-pvf-h">Canto da medalha</p>
              <div className="v2-pvf-chips" role="group" aria-label="Canto da medalha">
                {Object.entries(MEDAL_CORNERS).map(([key, label]) => {
                  const Icon = CORNER_ICONS[key];
                  return (
                    <button key={key} type="button" aria-pressed={composition.medalCorner === key} aria-label={label} data-testid={`race-mural-medal-corner-${key}`} onClick={() => update((c) => ({ ...c, medalCorner: key }))} className="v2-pvf-chip">
                      <Icon size={16} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {shareError && (
        <Warning title="Partilha" actions={<WarningAction onClick={() => download()}>Guardar a imagem</WarningAction>}>{shareError}</Warning>
      )}

      <div className="v2-pvf-row">
        <button type="button" data-testid="race-mural-share" onClick={share} disabled={!assets.ready} className="v2-pvf-btn">
          <Share2 size={16} aria-hidden="true" /> {canShare ? 'Partilhar' : 'Guardar'}
        </button>
        {canShare && (
          <button type="button" data-testid="race-mural-download" onClick={() => download()} disabled={!assets.ready} aria-label="Guardar a imagem" className="v2-pvf-btn is-quiet">
            <Download size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </PfsScreenV2>
  );
}
