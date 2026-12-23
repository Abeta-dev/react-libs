import * as React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { AspectRatio } from '../aspect-ratio';

describe('AspectRatio component', () => {
  it('renders children within container', () => {
    render(
      <AspectRatio ratio={16 / 9}>
        <img src="https://example.com/test.jpg" alt="Landscape banner" />
      </AspectRatio>
    );

    const img = screen.getByAltText('Landscape banner');
    expect(img).toBeInTheDocument();
  });

  it('sets aspect ratio padding style on wrapper element and absolute inset on inner node', () => {
    const { container } = render(
      <AspectRatio ratio={16 / 9}>
        <div>Content</div>
      </AspectRatio>
    );

    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper).toHaveAttribute('data-radix-aspect-ratio-wrapper');
    expect(wrapper.style.position).toBe('relative');
    expect(wrapper.style.width).toBe('100%');
    expect(wrapper.style.paddingBottom).toBe('56.25%');

    const inner = container.querySelector('[data-slot="aspect-ratio"]') as HTMLElement;
    expect(inner).toBeInTheDocument();
    expect(inner.style.position).toBe('absolute');
  });

  it('defaults to 1:1 aspect ratio when ratio is not specified', () => {
    const { container } = render(
      <AspectRatio>
        <div>Square content</div>
      </AspectRatio>
    );

    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper).toHaveAttribute('data-radix-aspect-ratio-wrapper');
    expect(wrapper.style.paddingBottom).toBe('100%');
  });

  it('falls back safely to ratio 1 for zero, negative, NaN, and Infinity values', () => {
    for (const invalidRatio of [0, -16 / 9, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const { container, unmount } = render(
        <AspectRatio ratio={invalidRatio}>
          <div>Safe fallback</div>
        </AspectRatio>
      );

      const wrapper = container.firstChild as HTMLElement;
      expect(wrapper.style.paddingBottom).toBe('100%');
      unmount();
    }
  });

  it('supports asChild via internal Slot and preserves ref, className, and merged styles', () => {
    const ref = React.createRef<HTMLDivElement>();
    render(
      <AspectRatio ref={ref} ratio={4 / 3} asChild className="custom-figure" style={{ borderRadius: '8px' }}>
        <figure data-testid="slotted-figure" className="overflow-hidden">
          <img src="https://example.com/photo.jpg" alt="Slotted figure" />
        </figure>
      </AspectRatio>
    );

    const figure = screen.getByTestId('slotted-figure');
    expect(figure.tagName).toBe('FIGURE');
    expect(figure).toHaveAttribute('data-slot', 'aspect-ratio');
    expect(figure.className).toContain('custom-figure');
    expect(figure.className).toContain('overflow-hidden');
    expect(figure.style.position).toBe('absolute');
    expect(figure.style.borderRadius).toBe('8px');
    expect(ref.current).toBe(figure);
  });

  it('merges custom className and forwards ref', () => {
    const ref = React.createRef<HTMLDivElement>();
    const { container } = render(
      <AspectRatio ref={ref} ratio={4 / 3} className="custom-aspect-ratio">
        <div>Ref item</div>
      </AspectRatio>
    );

    expect(ref.current).toBeInstanceOf(HTMLDivElement);
    expect(container.querySelector('.custom-aspect-ratio')).toBeInTheDocument();
  });

  it('passes axe-core WCAG 2.2 AA audit', async () => {
    const { container } = render(
      <main>
        <AspectRatio ratio={16 / 9}>
          <img src="https://example.com/hero.jpg" alt="Hero preview" />
        </AspectRatio>
      </main>
    );

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});
