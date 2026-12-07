import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import '../../styles/v2-admin.css';

/* Auditoria de segurança (2026-11-13): o bucket unknown-app-photos passou a privado — as fotos
   são prints de apps de saúde dos atletas. O Admin mostra-as por um URL assinado de 1 h, pedido
   quando a miniatura ou o modal aparece. Guardam-se em memória até perto de expirar, para a
   grelha e o modal não pedirem o mesmo URL duas vezes. */
export const UNKNOWN_APP_BUCKET = 'unknown-app-photos';
export const SIGNED_URL_TTL_S = 3600;
const REUSE_MS = (SIGNED_URL_TTL_S - 300) * 1000;
const cache = new Map(); // path → { url, at }

export function clearSignedUrlCache() { cache.clear(); }

export function useSignedPhotoUrl(path) {
  const cached = path ? cache.get(path) : null;
  const fresh = cached && Date.now() - cached.at < REUSE_MS ? cached.url : null;
  const [state, setState] = useState(() => (fresh ? { url: fresh, status: 'ready' } : { url: null, status: path ? 'loading' : 'missing' }));

  useEffect(() => {
    if (!path) { setState({ url: null, status: 'missing' }); return undefined; }
    const hit = cache.get(path);
    if (hit && Date.now() - hit.at < REUSE_MS) { setState({ url: hit.url, status: 'ready' }); return undefined; }
    let alive = true;
    setState({ url: null, status: 'loading' });
    supabase.storage.from(UNKNOWN_APP_BUCKET).createSignedUrl(path, SIGNED_URL_TTL_S)
      .then(({ data, error }) => {
        if (!alive) return;
        if (error || !data?.signedUrl) { setState({ url: null, status: 'error' }); return; }
        cache.set(path, { url: data.signedUrl, at: Date.now() });
        setState({ url: data.signedUrl, status: 'ready' });
      })
      .catch(() => { if (alive) setState({ url: null, status: 'error' }); });
    return () => { alive = false; };
  }, [path]);

  return state;
}

/** Miniatura (grelha) ou pré-visualização (modal) de um print de app desconhecida. */
export default function UnknownAppPhoto({ path, variant = 'thumb' }) {
  const { url, status } = useSignedPhotoUrl(path);
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [url]);
  const thumb = variant === 'thumb';

  if (status === 'loading') {
    return thumb ? (
      <div role="status" aria-label="A carregar a imagem" className="v2-adm-thumb">
        <span className="v2-adm-spin" aria-hidden="true" />
      </div>
    ) : (
      <p role="status" className="v2-adm-photo-msg">
        <span className="v2-adm-spin" aria-hidden="true" /> A carregar a imagem…
      </p>
    );
  }
  if (status !== 'ready' || broken) {
    const msg = status === 'missing' ? 'Imagem não disponível no armazenamento.' : 'Não foi possível carregar a imagem.';
    return thumb ? (
      <div title={msg} aria-label={msg} className="v2-adm-thumb">
        Sem imagem
      </div>
    ) : (
      <p className="v2-adm-photo-msg">{msg}</p>
    );
  }
  return thumb ? (
    <img src={url} alt="Print da app" onError={() => setBroken(true)} className="v2-adm-thumb" />
  ) : (
    <img src={url} alt="Print enviado pelo atleta" onError={() => setBroken(true)} />
  );
}
