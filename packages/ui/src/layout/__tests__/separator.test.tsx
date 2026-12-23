import { createRef } from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { Separator } from '../separator';

describe('Separator component', () => {
  it('renders horizontal separator by default with decorative role and omits aria-orientation', () => {
    render(<Separator data-testid="sep" />);
    const sep = screen.getByTestId('sep');
    expect(sep).toBeInTheDocument();
    expect(sep).toHaveAttribute('data-slot', 'separator');
    expect(sep).toHaveAttribute('data-orientation', 'horizontal');
    expect(sep.className).toContain('h-[1px]');
    expect(sep.className).toContain('w-full');
    expect(sep).toHaveAttribute('role', 'none');
    expect(sep).not.toHaveAttribute('aria-orientation');
  });

  it('renders vertical separator when orientation="vertical"', () => {
    render(<Separator data-testid="sep-v" orientation="vertical" />);
    const sep = screen.getByTestId('sep-v');
    expect(sep).toHaveAttribute('data-orientation', 'vertical');
    expect(sep).toHaveAttribute('role', 'none');
    expect(sep).not.toHaveAttribute('aria-orientation');
    expect(sep.className).toContain('h-full');
    expect(sep.className).toContain('w-[1px]');
  });

  it('renders with role="separator" and omits aria-orientation for horizontal when decorative={false}', () => {
    render(<Separator decorative={false} orientation="horizontal" />);
    const sep = screen.getByRole('separator');
    expect(sep).toBeInTheDocument();
    expect(sep).toHaveAttribute('data-orientation', 'horizontal');
    expect(sep).not.toHaveAttribute('aria-orientation');
  });

  it('renders with role="separator" and aria-orientation="vertical" when decorative={false}', () => {
    render(<Separator decorative={false} orientation="vertical" />);
    const sep = screen.getByRole('separator');
    expect(sep).toBeInTheDocument();
    expect(sep).toHaveAttribute('aria-orientation', 'vertical');
    expect(sep).toHaveAttribute('data-orientation', 'vertical');
  });

  it('supports asChild via internal Slot', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <Separator ref={ref} decorative={false} asChild>
        <hr data-testid="slotted-hr" />
      </Separator>
    );

    const hr = screen.getByTestId('slotted-hr');
    expect(hr.tagName).toBe('HR');
    expect(hr).toHaveAttribute('role', 'separator');
    expect(hr).toHaveAttribute('data-slot', 'separator');
    expect(hr).toHaveAttribute('data-orientation', 'horizontal');
    expect(ref.current).toBe(hr);
  });

  it('merges custom className and forwards ref', () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(<Separator ref={ref} className="my-custom-separator" />);
    expect(ref.current).toBeInstanceOf(HTMLDivElement);
    expect(container.querySelector('.my-custom-separator')).toBeInTheDocument();
  });

  it('passes axe-core WCAG 2.2 AA audit for decorative and semantic orientations', async () => {
    const { container } = render(
      <main>
        <p>Section A</p>
        <Separator />
        <p>Section B</p>
        <Separator decorative={false} orientation="horizontal" />
        <Separator decorative={false} orientation="vertical" />
      </main>
    );

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});
