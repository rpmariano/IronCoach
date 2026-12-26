import React from 'react';

const RATIO = 1.2;     // a largura da janela sobre a altura; a do CSS (.v2-tec-pic) é a mesma
const ROOM = 1.6;      // quanto se vê à volta das linhas

/* A parte da imagem que se mostra: as linhas ao meio, com espaço à volta, e nunca menos do que a largura toda do vídeo
   (um vídeo ao alto inteiro ficava do tamanho de um selo). Em píxeis da imagem. */
export function cropAround(segments, width, height) {
  const ends = segments.flatMap((s) => [s.from, s.to]);
  const range = (k, size) => {
    const v = ends.length ? ends.map((p) => p[k] * size) : [0, size];
    return [Math.min(...v), Math.max(...v)];
  };
  const [x0, x1] = range('x', width);
  const [y0, y1] = range('y', height);
  const h = Math.max((y1 - y0) * ROOM, ((x1 - x0) * ROOM) / RATIO, Math.min(width / RATIO, height));
  const w = h * RATIO;
  const place = (mid, size, whole) => (size >= whole ? (whole - size) / 2 : Math.min(whole - size, Math.max(0, mid - size / 2)));
  return { x: place((x0 + x1) / 2, w, width), y: place((y0 + y1) / 2, h, height), w, h };
}

const same = (a, b) => a.x === b.x && a.y === b.y;

/** A imagem de um ponto com as linhas por cima. Sem imagem, ficam as linhas. */
export default function TechniquePicture({ point, width, height }) {
  const segments = point.segments || [];
  const { x, y, w, h } = cropAround(segments, width, height);
  const u = h / 292; // um píxel do ecrã, mais ou menos, em píxeis da imagem
  const px = (p) => [p.x * width, p.y * height];
  const line = (s) => { const [a, b] = [px(s.from), px(s.to)]; return { x1: a[0], y1: a[1], x2: b[0], y2: b[1] }; };
  const body = segments.filter((s) => s.kind === 'body');
  const joints = body.flatMap((s) => [s.from, s.to]).filter((p, i, all) => all.findIndex((q) => same(p, q)) === i);
  const bends = (p) => body.filter((s) => same(s.from, p) || same(s.to, p)).length > 1;
  return (
    <svg
      className={`v2-tec-pic is-${point.status}`}
      viewBox={`${x} ${y} ${w} ${h}`}
      role="img"
      aria-label={[point.title, point.detail].filter(Boolean).join('. ')}
      data-testid="tecnica-imagem"
    >
      {point.image && <image href={point.image} x="0" y="0" width={width} height={height} />}
      {segments.map((s, i) => <line key={`h${i}`} {...line(s)} className="is-halo" strokeWidth={8.5 * u} />)}
      {segments.map((s, i) => (
        <line key={`l${i}`} {...line(s)} className={`is-${s.kind}`} strokeWidth={(s.kind === 'reference' ? 2.8 : 4) * u} strokeDasharray={s.kind === 'reference' ? `${7 * u} ${8 * u}` : undefined} />
      ))}
      {joints.map((p, i) => <circle key={i} cx={px(p)[0]} cy={px(p)[1]} r={5.5 * u} strokeWidth={2.8 * u} className={bends(p) ? 'is-bend' : undefined} />)}
    </svg>
  );
}
