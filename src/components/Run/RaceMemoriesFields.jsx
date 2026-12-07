import React from 'react';
import { X, Trash2, Award, FileText, ImagePlus } from 'lucide-react';
import Warning from '../shared/Warning';
import { MAX_RACE_PHOTOS } from '../../utils/raceMemories';
import '../../styles/v2-memorias.css';

/* Os três campos das memórias da prova — diploma, medalha, fotografias —
   partilhados pelo registo da prova (RunRegistration, bloco "Memórias") e
   pela persiana do hub (RaceMemoriesSheet). Sem estado próprio: quem monta
   guarda as memórias e passa os handlers; os ficheiros escolhidos chegam
   já lidos (ver utils/raceMemories.js). */

/* v2 (lote 3): classes .v2-mem-* (v2-memorias.css), só tokens, raio 8, sem maiúsculas. */

export default function RaceMemoriesFields({
  diploma, medal, photos = [],
  onDiplomaFile, onMedalFile, onPhotoFiles,
  onRemoveDiploma, onRemoveMedal, onRemovePhoto,
  error = '',
  // O que acompanha o diploma (a leitura da Carol): fica mesmo por baixo
  // dele, onde o atleta acabou de o pôr.
  afterDiploma = null,
  // Só o diploma (v1 lite, race_memories OFF): o diploma é resultado — a Carol lê-o e preenche o
  // tempo e a classificação —, por isso fica; a medalha e as fotos saem com as memórias.
  diplomaOnly = false,
}) {
  const takeOne = (handler) => (e) => {
    const file = (e.target.files || [])[0];
    e.target.value = '';
    if (file) handler(file);
  };
  const takeMany = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length) onPhotoFiles(files);
  };

  return (
    <>
      <div className="v2-mem-field">
        <p className="v2-mem-lbl">Diploma</p>
        {diploma ? (
          <div className="v2-mem-file">
            {diploma.isPdf ? (
              <span className="v2-mem-pdf">
                <FileText size={20} aria-hidden="true" />
              </span>
            ) : (
              <img src={diploma.dataUrl || diploma.url} alt="Diploma da prova" className="v2-mem-thumb" />
            )}
            <span className="v2-mem-name is-cut">{diploma.name || 'Diploma'}</span>
            <button
              type="button"
              onClick={onRemoveDiploma}
              aria-label="Remover o diploma"
              className="v2-mem-trash"
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <label className="v2-mem-slot">
            <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={takeOne(onDiplomaFile)} />
            <FileText size={16} aria-hidden="true" /> Adicionar o diploma
          </label>
        )}
        <p className="v2-mem-note">Uma imagem ou um PDF, até 2 MB.</p>
        {afterDiploma}
      </div>

      {!diplomaOnly && (<>
      <div className="v2-mem-field">
        <p className="v2-mem-lbl">Medalha</p>
        {medal ? (
          <div className="v2-mem-file">
            <img src={medal.dataUrl || medal.url} alt="Medalha da prova" className="v2-mem-thumb" />
            <span className="v2-mem-name">A medalha do dia</span>
            <button
              type="button"
              onClick={onRemoveMedal}
              aria-label="Remover a medalha"
              className="v2-mem-trash"
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <label className="v2-mem-slot">
            <input type="file" accept="image/*" className="sr-only" onChange={takeOne(onMedalFile)} />
            <Award size={16} aria-hidden="true" /> Adicionar a medalha
          </label>
        )}
      </div>

      <div>
        <div className="v2-mem-head">
          <p className="v2-mem-lbl">Fotografias</p>
          <span className="v2-mem-count" data-testid="race-photos-counter">
            {photos.length} de {MAX_RACE_PHOTOS}
          </span>
        </div>
        {photos.length > 0 && (
          <div className="v2-mem-grid">
            {photos.map((p, i) => (
              <div key={p.path || p.dataUrl || i} className="v2-mem-ph">
                <img src={p.dataUrl || p.url} alt={`Fotografia ${i + 1} da prova`} />
                <button
                  type="button"
                  onClick={() => onRemovePhoto(i)}
                  aria-label={`Remover a fotografia ${i + 1}`}
                  className="v2-mem-x"
                >
                  <span><X size={14} aria-hidden="true" /></span>
                </button>
              </div>
            ))}
          </div>
        )}
        {photos.length < MAX_RACE_PHOTOS && (
          <label className="v2-mem-slot">
            <input type="file" accept="image/*" multiple className="sr-only" onChange={takeMany} />
            <ImagePlus size={16} aria-hidden="true" /> Adicionar fotografias
          </label>
        )}
      </div>

      </>)}

      {error && (
        <Warning title={diplomaOnly ? 'Diploma não aceite' : 'Memória não aceite'} className="mt-3">{error}</Warning>
      )}
    </>
  );
}
