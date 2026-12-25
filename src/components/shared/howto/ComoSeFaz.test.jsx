import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import ComoSeFaz, { musclesText, videosUrl } from './ComoSeFaz';

/* «Como se faz» (pedido do Rui, 2026-12-23). O catálogo (src/data/exerciseGuide.js) é do Backend e ainda
   não chegou: aqui, um exemplo pelo mesmo contrato. */
// A forma final do catálogo (dev-back 4add9860).
const PMR = { id: 'pmr', name: 'Peso morto romeno', aliases: [], muscles: ['coxas', 'gluteos'], lado: 'costas', trabalha: null, versao: null,
  steps: ['De pé, pés à largura das ancas.', 'Leva as ancas para trás.', 'Desce os pesos junto às pernas.', 'Sobe a empurrar as ancas.'],
  mistake: 'arredondar as costas para descer mais.' };
const TIBIAL = { id: 't', name: 'Tibial anterior', aliases: [], muscles: ['gemeos'], lado: 'frente', trabalha: 'frente da perna', versao: null, steps: ['a', 'b', 'c'], mistake: 'x' };
const SUPINO = { ...PMR, id: 's', name: 'Supino com barra', muscles: ['peito', 'triceps'], lado: 'frente', versao: 'Supino com barra' };
const BIKE = { ...PMR, id: 'b', name: 'Bicicleta', muscles: ['cardio', 'coxas'], lado: 'frente' };
const findGuide = (n) => ({ 'Peso morto romeno': PMR, 'Tibial anterior': TIBIAL, Supino: SUPINO, Bicicleta: BIKE })[n] || null;

function Registo({ inicial = { goal: 'Descida em 3 s', goalMet: null } }) {
  const [ex, setEx] = useState(inicial);
  return (
    <>
      <button type="button">antes</button>
      <ComoSeFaz name="Peso morto romeno" target="3 × 10" goal={ex.goal} goalMet={ex.goalMet} editable findGuide={findGuide}
        onGoal={(goal) => setEx((e) => ({ ...e, goal }))} onGoalMet={(goalMet) => setEx((e) => ({ ...e, goalMet }))} />
      <output data-testid="estado">{JSON.stringify(ex)}</output>
    </>
  );
}
const abrir = () => fireEvent.click(screen.getByRole('button', { name: 'Como se faz: Peso morto romeno' }));
const fechada = () => waitFor(() => expect(screen.queryByTestId('howto-sheet')).toBeNull());

describe('Como se faz', () => {
  it('a persiana: objetivo, músculos, passos, erro e vídeos; a imagem só ao abrir', () => {
    render(<Registo />);
    expect(document.querySelector('img')).toBeNull();
    abrir();
    const f = screen.getByTestId('howto-sheet');
    expect(f).toHaveTextContent('Peso morto romeno');
    expect(f).toHaveTextContent('3 × 10');
    expect(f).toHaveTextContent('Descida em 3 s');
    expect(f).toHaveTextContent('Trabalha: Coxas e glúteos');
    expect(within(f).getAllByRole('listitem')).toHaveLength(4);
    expect(f).toHaveTextContent('Erro mais comum: arredondar as costas para descer mais.');
    expect(within(f).getByRole('img', { name: 'A Carol com coxas e glúteos em destaque' })).toHaveClass('is-costas');
    // Pelo BASE_URL da app (num subcaminho, como no GitHub Pages, um caminho fixo dava 404).
    const base = `${import.meta.env.BASE_URL || '/'}carol-anatomia/`;
    expect([...f.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual([`${base}anatomia_base.webp`, `${base}anatomia_coxas.webp`, `${base}anatomia_gluteos.webp`]);
    expect(within(f).getByTestId('howto-videos')).toHaveAttribute('target', '_blank');
    // Até 92% da altura (revisão, 3): a 80%, a 320 × 844, o objetivo, os passos e o erro não cabiam.
    expect(f.getAttribute('style')).toMatch(/max-height: 92dvh/);
  });

  it('«Alterar» e «Cumpriste?» escrevem no exercício; fechar (✕ ou Escape) não perde nada e o foco volta ao «?»', async () => {
    render(<Registo />);
    abrir();
    fireEvent.click(screen.getByRole('button', { name: 'Sim' }));
    fireEvent.click(screen.getByRole('button', { name: 'Alterar' }));
    fireEvent.change(screen.getByLabelText('Objetivo, Peso morto romeno'), { target: { value: 'Descida em 4 s' } });
    expect(JSON.parse(screen.getByTestId('estado').textContent)).toEqual({ goal: 'Descida em 4 s', goalMet: true });
    fireEvent.keyDown(window, { key: 'Escape' });
    await fechada();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Como se faz: Peso morto romeno' }));
    abrir();
    expect(screen.getByTestId('howto-sheet')).toHaveTextContent('Descida em 4 s');
    fireEvent.click(within(screen.getByTestId('howto-sheet')).getByRole('button', { name: 'Fechar' }));
    await fechada();
    expect(JSON.parse(screen.getByTestId('estado').textContent)).toEqual({ goal: 'Descida em 4 s', goalMet: true });
  });

  // Revisão da persiana: a pergunta vinha no fim, longe do objetivo; o «?» não ficava com o foco ao abrir.
  it('«Cumpriste?» vem logo a seguir ao objetivo, antes dos passos', () => {
    render(<Registo />);
    abrir();
    const f = screen.getByTestId('howto-sheet');
    const pergunta = within(f).getByRole('group', { name: 'Cumpriste o objetivo?' });
    const passos = within(f).getByRole('list');
    expect(pergunta.compareDocumentPosition(passos) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pergunta.compareDocumentPosition(within(f).getByText('Descida em 3 s')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('o «?» fica com o foco ao abrir (no Safari tocar não o foca)', () => {
    render(<Registo />);
    const q = screen.getByRole('button', { name: 'Como se faz: Peso morto romeno' });
    const foco = vi.spyOn(q, 'focus');
    abrir();
    expect(foco).toHaveBeenCalled();
    expect(screen.getByTestId('howto-sheet')).toBeInTheDocument();
  });

  it('o objetivo que se mede pelos números não pergunta «Cumpriste?»', () => {
    render(<Registo inicial={{ goal: 'chegar às 12 reps', goalMet: null }} />);
    abrir();
    expect(screen.queryByText('Cumpriste o objetivo?')).toBeNull();
  });

  it('fora do catálogo: sem explicação inventada, com os vídeos', () => {
    render(<ComoSeFaz name="Elástico da Joana" goal="Sem pressa na volta" findGuide={findGuide} />);
    fireEvent.click(screen.getByRole('button', { name: 'Como se faz: Elástico da Joana' }));
    const f = screen.getByTestId('howto-sheet');
    expect(f).toHaveTextContent('Ainda não tenho a explicação deste exercício. Vê nos vídeos como se faz.');
    expect(f).toHaveTextContent('Sem pressa na volta');
    expect(f.querySelector('img')).toBeNull();
    expect(within(f).queryByRole('listitem')).toBeNull();
  });

  it('trabalha manda sobre os nomes das camadas; versao diz qual é a explicada; cardio troca a base', () => {
    const abre = (nome) => {
      const r = render(<ComoSeFaz name={nome} findGuide={findGuide} />);
      fireEvent.click(screen.getByRole('button', { name: `Como se faz: ${nome}` }));
      return [screen.getByTestId('howto-sheet'), r.unmount];
    };
    let [f, fim] = abre('Tibial anterior');
    expect(f).toHaveTextContent('Trabalha: Frente da perna');
    expect(f.querySelector('img[src$="anatomia_gemeos.webp"]')).not.toBeNull();
    expect(within(f).getByRole('heading', { name: 'Como se faz' })).toBeInTheDocument();
    fim();
    [f, fim] = abre('Supino');
    expect(within(f).getByRole('heading', { name: 'Como se faz: Supino com barra' })).toBeInTheDocument();
    fim();
    [f] = abre('Bicicleta');
    expect([...f.querySelectorAll('img')].map((i) => i.getAttribute('src').split('/').pop())).toEqual(['anatomia_cardio.webp', 'anatomia_coxas.webp', 'anatomia_cardio_coracao.webp']);
    expect(f).toHaveTextContent('Trabalha: Coração e pulmões e coxas');
  });

  it('as peças: os nomes dos músculos e a pesquisa só com o nome', () => {
    expect(musclesText(['core'])).toBe('Core');
    expect(musclesText(['peito', 'ombros', 'triceps'])).toBe('Peito, ombros e tríceps');
    expect(videosUrl('Leg Press 45°')).toBe('https://www.youtube.com/results?search_query=como%20fazer%20leg%20press%2045%C2%B0');
  });
});

/* Revisão do «Como se faz», 1 (bloqueava): o «?» dentro da proposta do plano (PremiumModal, z 100) abria a
   persiana em z 70, por baixo; tocar no fundo fechava a proposta. */
describe('Como se faz dentro de um PremiumModal', () => {
  it('a persiana fica por cima; o fundo e o Escape fecham só a persiana; o foco volta ao «?»', async () => {
    const { default: PremiumModal } = await import('../PremiumModal');
    const onClose = vi.fn();
    render(
      <PremiumModal isOpen onClose={onClose} title="Proposta" testId="proposta">
        <ComoSeFaz name="Peso morto romeno" findGuide={findGuide} />
      </PremiumModal>,
    );
    const q = screen.getByRole('button', { name: 'Como se faz: Peso morto romeno' });
    q.focus();
    fireEvent.click(q);
    const f = screen.getByTestId('howto-sheet');
    expect(Number(f.style.zIndex)).toBeGreaterThan(100);
    const scrim = document.querySelector('.v2-sh-scrim.is-sheet');
    expect(Number(scrim.style.zIndex)).toBeGreaterThan(100);
    expect(Number(scrim.style.zIndex)).toBeLessThan(Number(f.style.zIndex));
    fireEvent.click(scrim);
    await fechada();
    expect(screen.getByTestId('proposta')).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(q));
    fireEvent.click(q);
    screen.getByTestId('howto-sheet');
    fireEvent.keyDown(document, { key: 'Escape' });
    await fechada();
    expect(screen.getByTestId('proposta')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('o caminho contrário: fora de um modal, a persiana fica na camada de sempre', () => {
    render(<ComoSeFaz name="Peso morto romeno" findGuide={findGuide} />);
    fireEvent.click(screen.getByRole('button', { name: 'Como se faz: Peso morto romeno' }));
    expect(screen.getByTestId('howto-sheet').style.zIndex).toBe('');
  });
});

/* Revisão do «Como se faz», 2 (bloqueava): com a app num subcaminho (GitHub Pages), «/carol-anatomia/» dava 404. */
describe('Como se faz num subcaminho', () => {
  it('as camadas vêm de baixo do BASE_URL', async () => {
    vi.stubEnv('BASE_URL', '/IronCoach/');
    vi.resetModules();
    try {
      const { default: Comp } = await import('./ComoSeFaz');
      render(<Comp name="Peso morto romeno" findGuide={findGuide} />);
      fireEvent.click(screen.getByRole('button', { name: 'Como se faz: Peso morto romeno' }));
      const srcs = [...screen.getByTestId('howto-sheet').querySelectorAll('img')].map((i) => i.getAttribute('src'));
      expect(srcs[0]).toBe('/IronCoach/carol-anatomia/anatomia_base.webp');
      expect(srcs.every((s) => s.startsWith('/IronCoach/carol-anatomia/'))).toBe(true);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

/* Revisão do «Como se faz», 4: com o texto a 200%, a coluna ao lado da imagem ficava com ~30 px. */
describe('Como se faz com o texto a 200%', () => {
  it('abaixo de 260 px de largura útil, a imagem vai para cima; acima, fica ao lado', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const css = readFileSync(resolve(process.cwd(), 'src/styles/v2-como-se-faz.css'), 'utf8');
    expect(css).toMatch(/\.v2-howto \{ container: howto \/ inline-size; \}/);
    expect(css).toMatch(/@container howto \(max-width: 259px\) \{\s*\.v2-howto-side \{ grid-template-columns: minmax\(0, 1fr\);/);
    expect(css).toMatch(/\.v2-howto-side \{ display: grid; grid-template-columns: 116px minmax\(0, 1fr\);/);
  });
});

/* Revisão do «Como se faz», 5: uma imagem que não carrega deixava um retângulo escuro vazio. */
describe('Como se faz sem a imagem', () => {
  it('uma camada que falha mostra a descrição; com as camadas, a imagem', () => {
    render(<ComoSeFaz name="Peso morto romeno" findGuide={findGuide} />);
    fireEvent.click(screen.getByRole('button', { name: 'Como se faz: Peso morto romeno' }));
    const f = screen.getByTestId('howto-sheet');
    expect(within(f).getByRole('img', { name: 'A Carol com coxas e glúteos em destaque' })).toBeInTheDocument();
    expect(within(f).queryByTestId('howto-anatomia-falhou')).toBeNull();
    fireEvent.error(f.querySelectorAll('img')[1]);
    expect(within(f).getByTestId('howto-anatomia-falhou')).toHaveTextContent('A Carol com coxas e glúteos em destaque');
    expect(f.querySelector('img')).toBeNull();
  });
});

/* Revisão do «Como se faz», 6: os passos anunciam-se como lista numerada (o número estava escondido e,
   com list-style: none, o Safari tira a semântica de lista). */
describe('Como se faz: os passos para quem ouve', () => {
  it('uma lista com os passos, cada um com o seu número', () => {
    render(<ComoSeFaz name="Peso morto romeno" findGuide={findGuide} />);
    fireEvent.click(screen.getByRole('button', { name: 'Como se faz: Peso morto romeno' }));
    const lista = within(screen.getByTestId('howto-sheet')).getByRole('list');
    expect(lista).toHaveAttribute('role', 'list');
    const passos = within(lista).getAllByRole('listitem').map((li) => li.textContent);
    expect(passos).toEqual(PMR.steps.map((p, i) => `${i + 1}.${p}`));
    expect(lista.querySelector('[aria-hidden="true"]')).toBeNull();
  });
});

/* Revisão do «Como se faz», 7: o corpo com scroll cortava o contorno do foco do «Escrever» e do campo do
   objetivo, encostados à direita. */
describe('Como se faz: o contorno do foco', () => {
  it('o corpo da persiana tem 4 px de folga, devolvidos pela margem', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const css = readFileSync(resolve(process.cwd(), 'src/styles/v2-partilhadas.css'), 'utf8');
    expect(css).toMatch(/\.v2-sh-body \{ margin-inline: -4px; padding-inline: 4px; \}/);
    render(<ComoSeFaz name="Peso morto romeno" findGuide={findGuide} />);
    fireEvent.click(screen.getByRole('button', { name: 'Como se faz: Peso morto romeno' }));
    expect(screen.getByTestId('howto-sheet').querySelector('.overflow-y-auto')).toHaveClass('v2-sh-body');
  });
});
