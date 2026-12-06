import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import FeaturesTab from './FeaturesTab';

// 2026-12-06: a v2 é o único UI — o interruptor «Design v2 neste dispositivo» saiu do Admin.
describe('Admin › Funcionalidades', () => {
  it('sem o interruptor do Design v2', () => {
    render(<FeaturesTab users={[]} />);
    expect(screen.queryByTestId('feature-design-v2')).toBeNull();
    expect(screen.queryByText(/Design v2 neste dispositivo/)).toBeNull();
  });
});
