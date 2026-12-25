import '@testing-library/jest-dom';
import { afterEach } from 'vitest';

// Limpeza global entre testes — sem isto, um rascunho gravado em localStorage
// por um teste (ex.: formDraftPersistence) sobrevive para o teste seguinte,
// mesmo noutro describe/ficheiro, e contamina testes que não esperam nenhum
// rascunho pré-existente (ex.: guardas de navegação de formulário "limpo").
// Encontrado 2026-09-04 ao investigar falhas não-determinísticas da suite
// completa em RunRegistration/GymRegistration/BodyRegistration.test.jsx.
afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

// Um registo eliminado num teste ficava escondido no seguinte (utils/recordDeletion.js guarda-o um minuto).
import { hiddenRecords } from './utils/hiddenRecords';
import { afterEach as depoisDeCada } from 'vitest';
depoisDeCada(() => hiddenRecords.clear());

/* As esperas (findBy…, waitFor) tinham 1 s: com a suite completa a encher a máquina, um ecrã que demora
   mais do que isso dava-se por ausente e o teste falhava, um diferente em cada corrida (2026-12-14).
   Esperar mais não atrasa o que aparece: a espera acaba quando o elemento chega. */
import { configure } from '@testing-library/react';
import { vi } from 'vitest';
configure({ asyncUtilTimeout: 8000 });
vi.setConfig({ testTimeout: 30000 });

// O dia escolhido no Início vive num store do módulo (18.ª crítica): não passa de um teste para o outro.
import { useHomeDayStore } from './store/homeDayStore';
depoisDeCada(() => useHomeDayStore.getState().reset());
import { usePlanoScreenStore } from './store/planoScreenStore';
depoisDeCada(() => usePlanoScreenStore.getState().reset());
