import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CourseProfilePanel from './CourseProfilePanel';
import CourseMap from './CourseMap';
import { courseMapPath, elevationSeries } from '../../utils/courseMap';
import { courseSuggestions } from '../../utils/courseSuggest';

const linha = vi.hoisted(() => ({ ultima: null }));
vi.mock('react-chartjs-2', () => ({ Line: (p) => { linha.ultima = p; return <div data-testid="c-line" />; } }));

// Um percurso em L em Lisboa: 1 km para norte, depois para leste.
const TRACK = [[38.70, -9.15, 0, 10], [38.705, -9.15, 0.55, 30], [38.709, -9.15, 1.0, 45], [38.709, -9.14, 1.87, 40], [38.709, -9.13, 2.74, 20]];
const PROFILE = {
  v: 1, source: 'gpx', distance_km: 21.3, gain_m: 182, loss_m: 175, min_alt_m: 4, max_alt_m: 96,
  km: [], climbs: [],
  track: TRACK, start: [38.70, -9.15], finish: [38.709, -9.13],
};

describe('courseMapPath — projeção local, norte para cima', () => {
  it('desenha o traçado na caixa, com a partida e a chegada nos extremos', () => {
    const s = courseMapPath(TRACK, { width: 320 });
    expect(s.d.startsWith('M')).toBe(true);
    expect(s.d.split('L')).toHaveLength(TRACK.length);
    // A partida (sul) fica mais abaixo do que o ponto mais a norte; a chegada (leste) mais à direita.
    expect(s.start[1]).toBeGreaterThan(s.finish[1]);
    expect(s.finish[0]).toBeGreaterThan(s.start[0]);
    for (const [x, y] of [s.start, s.finish]) {
      expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(320);
      expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(s.height);
    }
    expect(s.loop).toBe(false);
  });

  it('um circuito (partida = chegada) marca-se como tal; menos de 2 pontos não desenha', () => {
    const loop = [...TRACK, [38.70, -9.15, 4, 10]];
    expect(courseMapPath(loop).loop).toBe(true);
    expect(courseMapPath([[38.7, -9.1, 0, 1]])).toBeNull();
    expect(courseMapPath(null)).toBeNull();
    expect(courseMapPath([[200, 1, 0, 0], ['x', 1, 0, 0]])).toBeNull();
  });
});

describe('CourseMap', () => {
  it('é uma imagem com descrição, linha, partida e chegada; sem track não aparece', () => {
    const { container, unmount } = render(<CourseMap track={TRACK} start={PROFILE.start} finish={PROFILE.finish} distanceKm={21.3} />);
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', expect.stringContaining('21,3 km'));
    expect(screen.getByTestId('course-map-line')).toBeInTheDocument();
    expect(screen.getByTestId('course-map-start')).toBeInTheDocument();
    expect(screen.getByTestId('course-map-finish')).toBeInTheDocument();
    // Sem nada de fora: nem imagens nem tiles.
    expect(container.querySelector('image, img, use[href^="http"]')).toBeNull();
    unmount();
    const { container: vazio } = render(<CourseMap track={undefined} />);
    expect(vazio.firstChild).toBeNull();
  });
});

describe('courseSuggestions — sugerir, nunca mudar sozinho', () => {
  it('sugere a distância e o D+ do GPX só quando diferem a sério', () => {
    expect(courseSuggestions(PROFILE, { distance_km: 21.0975, elevation_gain_m: 180 })).toBeNull();
    expect(courseSuggestions(PROFILE, { distance_km: 10, elevation_gain_m: 180 })).toEqual({ distance_km: 21.3 });
    expect(courseSuggestions(PROFILE, { distance_km: 21.1, elevation_gain_m: 90 })).toEqual({ elevation_gain_m: 182 });
    expect(courseSuggestions(PROFILE, { distance_km: '', elevation_gain_m: null })).toEqual({ distance_km: 21.3, elevation_gain_m: 182 });
    expect(courseSuggestions({ ...PROFILE, gain_m: 5 }, { distance_km: 21.3 })).toBeNull();
  });
});

describe('CourseProfilePanel', () => {
  it('sem percurso: «Carregar o percurso (GPX)» abre o seletor (.gpx) e entrega o ficheiro', () => {
    const onFile = vi.fn();
    render(<CourseProfilePanel profile={null} onFile={onFile} />);
    const input = screen.getByTestId('course-gpx-input');
    expect(input).toHaveAttribute('accept', '.gpx,application/gpx+xml');
    const click = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Carregar o percurso (GPX)' }));
    expect(click).toHaveBeenCalled();
    const file = new File(['<gpx/>'], 'percurso.gpx');
    fireEvent.change(input, { target: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it('o erro diz-se como alerta', () => {
    render(<CourseProfilePanel profile={null} onFile={vi.fn()} error="O GPX não tem altitude." />);
    expect(screen.getByRole('alert')).toHaveTextContent('O GPX não tem altitude.');
  });

  it('com percurso: os números, o gráfico, o traçado, Trocar e Remover', async () => {
    const onRemove = vi.fn();
    render(<CourseProfilePanel profile={PROFILE} race={{ name: 'Meia de Lisboa', distance_km: 21.0975, elevation_gain_m: 180 }} onFile={vi.fn()} onRemove={onRemove} />);
    const stats = screen.getByTestId('course-profile-stats');
    expect(stats).toHaveTextContent('21,3 km');
    expect(stats).toHaveTextContent('182 m');
    expect(stats).toHaveTextContent('175 m');
    expect(stats).toHaveTextContent('4 m');
    expect(stats).toHaveTextContent('96 m');
    expect(await screen.findByTestId('c-line', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByText('Pedir à Carol que explique')).toBeInTheDocument();
    expect(screen.getByTestId('course-map')).toBeInTheDocument();
    expect(screen.queryByTestId('course-suggestion')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Remover/ }));
    expect(onRemove).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Trocar/ })).toBeInTheDocument();
  });

  // 21.ª crítica, n.º 69: «Eliminar» o que está guardado (a prova gravada); «Remover» só no rascunho (o teste de cima).
  it('numa prova gravada, «Eliminar», não «Remover»', () => {
    render(<CourseProfilePanel profile={PROFILE} race={{ id: 'r1', name: 'Meia de Lisboa', distance_km: 21.0975, elevation_gain_m: 180 }} onFile={vi.fn()} onRemove={vi.fn()} showMap={false} />);
    expect(screen.getByTestId('course-gpx-remove')).toHaveTextContent('Eliminar');
    expect(screen.queryByRole('button', { name: /Remover/ })).toBeNull();
  });

  it('elevationSeries: [dist_km, alt_m] do track, reamostrado (com o último ponto) para o gráfico', () => {
    expect(elevationSeries(TRACK)).toEqual([[0, 10], [0.55, 30], [1.0, 45], [1.87, 40], [2.74, 20]]);
    const longo = Array.from({ length: 1000 }, (_, i) => [38.7, -9.1, i * 0.0213, 10 + (i % 50)]);
    const serie = elevationSeries(longo);
    expect(serie).toHaveLength(300);
    expect(serie[0]).toEqual([0, 10]);
    expect(serie.at(-1)).toEqual([999 * 0.0213, 10 + (999 % 50)]);
    expect(elevationSeries([[1, 2, 'x', 3], null])).toEqual([]);
  });

  it('distância ou D+ diferentes: sugere, e só aplica quando o atleta confirma', () => {
    const onApply = vi.fn();
    render(<CourseProfilePanel profile={PROFILE} race={{ distance_km: 21.0975, elevation_gain_m: 60 }} onFile={vi.fn()} onRemove={vi.fn()} onApplySuggestion={onApply} />);
    expect(screen.getByTestId('course-suggestion')).toHaveTextContent('O GPX diz 182 m de subida. A prova tem 60 m.');
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Usar os valores do GPX' }));
    expect(onApply).toHaveBeenCalledWith({ elevation_gain_m: 182 });
  });
});

// 19.ª crítica, P2: a cor era o #fbbf24 fixo (1,7:1 no Claro), os números do eixo a 10 px, e o eixo
// não acabava na distância da prova.
describe('CourseElevationChart · cor do tema, eixo legível e até à distância', () => {
  it('a cor vem do --race do tema, os números a 12 px e o x vai de 0 à distância', async () => {
    document.documentElement.style.setProperty('--race', '#8f5606');
    const { default: CourseElevationChart } = await import('./CourseElevationChart');
    render(<CourseElevationChart profile={PROFILE} />);
    const { data, options } = linha.ultima;
    expect(data.datasets[0].borderColor).toBe('#8f5606');
    expect(options.scales.y.ticks.font.size).toBe(12);
    expect(options.scales.x).toMatchObject({ min: 0, max: 21.3 });
    document.documentElement.style.removeProperty('--race');
  });
});

// 19.ª crítica: sem «D−», e o título não repete o da secção do hub nem salta de h2 para h4.
describe('CourseProfilePanel — termos e títulos', () => {
  const PERFIL = { distance_km: 21.1, gain_m: 120, loss_m: 118, min_alt_m: 5, max_alt_m: 80, points: [] };
  it('diz «Descida total»; o título é um h3, e some com showTitle={false}', () => {
    const { unmount } = render(<CourseProfilePanel profile={PERFIL} onFile={() => {}} onRemove={() => {}} showMap={false} showChart={false} />);
    expect(screen.getByText('Descida total')).toBeInTheDocument();
    expect(screen.queryByText('D−')).toBeNull();
    expect(screen.getByRole('heading', { level: 3, name: 'Percurso (GPX)' })).toBeInTheDocument();
    unmount();
    render(<CourseProfilePanel profile={PERFIL} onFile={() => {}} onRemove={() => {}} showMap={false} showChart={false} showTitle={false} />);
    expect(screen.queryByRole('heading', { name: 'Percurso (GPX)' })).toBeNull();
  });
});
