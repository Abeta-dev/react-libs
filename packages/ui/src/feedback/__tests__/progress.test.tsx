import * as React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { Progress } from '../progress';

describe('Progress component', () => {
  it('renders with role="progressbar" and full Radix-compatible ARIA and data attributes', () => {
    render(<Progress value={45} aria-label="Loading progress" />);
    const progressbar = screen.getByRole('progressbar', { name: 'Loading progress' });
    expect(progressbar).toBeInTheDocument();
    expect(progressbar).toHaveAttribute('data-slot', 'progress');
    expect(progressbar).toHaveAttribute('aria-valuemin', '0');
    expect(progressbar).toHaveAttribute('aria-valuemax', '100');
    expect(progressbar).toHaveAttribute('aria-valuenow', '45');
    expect(progressbar).toHaveAttribute('aria-valuetext', '45%');
    expect(progressbar).toHaveAttribute('data-state', 'loading');
    expect(progressbar).toHaveAttribute('data-value', '45');
    expect(progressbar).toHaveAttribute('data-max', '100');
  });

  it('handles value=0, value=50, value=100, and value=null (indeterminate) states accurately', () => {
    const { rerender, container } = render(<Progress value={0} aria-label="Upload" />);
    const bar = screen.getByRole('progressbar', { name: 'Upload' });
    const indicator = () => container.querySelector('[data-slot="progress-indicator"]') as HTMLElement;

    expect(bar).toHaveAttribute('data-state', 'loading');
    expect(bar).toHaveAttribute('aria-valuenow', '0');
    expect(bar).toHaveAttribute('aria-valuetext', '0%');
    expect(indicator().style.transform).toBe('translateX(-100%)');

    rerender(<Progress value={50} aria-label="Upload" />);
    expect(bar).toHaveAttribute('data-state', 'loading');
    expect(bar).toHaveAttribute('aria-valuenow', '50');
    expect(bar).toHaveAttribute('aria-valuetext', '50%');
    expect(indicator().style.transform).toBe('translateX(-50%)');

    rerender(<Progress value={100} aria-label="Upload" />);
    expect(bar).toHaveAttribute('data-state', 'complete');
    expect(bar).toHaveAttribute('aria-valuenow', '100');
    expect(bar).toHaveAttribute('aria-valuetext', '100%');
    expect(indicator().style.transform).toBe('translateX(-0%)');

    rerender(<Progress value={null} aria-label="Upload" />);
    expect(bar).toHaveAttribute('data-state', 'indeterminate');
    expect(bar).not.toHaveAttribute('aria-valuenow');
    expect(bar).not.toHaveAttribute('aria-valuetext');
    expect(bar).not.toHaveAttribute('data-value');
    expect(indicator()).toHaveAttribute('data-state', 'indeterminate');
  });

  it('supports custom max, custom getValueLabel, and clamps out-of-range values safely', () => {
    const { container, rerender } = render(
      <Progress
        value={50}
        max={200}
        getValueLabel={(v, m) => `${v} of ${m} files`}
        showLabel
        aria-label="Batch sync"
      />
    );
    const bar = screen.getByRole('progressbar', { name: 'Batch sync' });
    const indicator = container.querySelector('[data-slot="progress-indicator"]') as HTMLElement;

    expect(bar).toHaveAttribute('aria-valuemax', '200');
    expect(bar).toHaveAttribute('aria-valuenow', '50');
    expect(bar).toHaveAttribute('aria-valuetext', '50 of 200 files');
    expect(bar).toHaveAttribute('data-max', '200');
    expect(indicator.style.transform).toBe('translateX(-75%)');
    expect(screen.getByText('25%')).toBeInTheDocument();

    // Out-of-range upper clamp
    rerender(<Progress value={250} max={200} showLabel aria-label="Batch sync" />);
    expect(bar).toHaveAttribute('aria-valuenow', '200');
    expect(bar).toHaveAttribute('data-state', 'complete');
    expect(screen.getByText('100%')).toBeInTheDocument();

    // Out-of-range lower clamp & invalid max fallback to 100
    rerender(<Progress value={-15} max={0} showLabel aria-label="Batch sync" />);
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(bar).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByText('0%')).toBeInTheDocument();
  });

  it('renders percentage label when showLabel is true', () => {
    render(<Progress value={75} showLabel />);
    expect(screen.getByText('75%')).toBeInTheDocument();
  });

  it('does not render percentage label by default', () => {
    render(<Progress value={75} />);
    expect(screen.queryByText('75%')).not.toBeInTheDocument();
  });

  it('applies indicator styling based on value percentage', () => {
    const { container } = render(<Progress value={60} />);
    const indicator = container.querySelector('.h-full') as HTMLElement;
    expect(indicator).toBeInTheDocument();
    expect(indicator.style.transform).toBe('translateX(-40%)');
  });

  it('applies variant styling correctly', () => {
    const { container: successContainer } = render(<Progress value={50} variant="success" />);
    const successRoot = successContainer.querySelector('.bg-emerald-200');
    expect(successRoot).toBeInTheDocument();

    const { container: dangerContainer } = render(<Progress value={50} variant="danger" />);
    const dangerRoot = dangerContainer.querySelector('.bg-red-200');
    expect(dangerRoot).toBeInTheDocument();

    const { container: warningContainer } = render(<Progress value={50} variant="warning" />);
    const warningRoot = warningContainer.querySelector('.bg-amber-200');
    expect(warningRoot).toBeInTheDocument();
  });

  it('applies shimmer animation class when shimmer prop is true', () => {
    const { container } = render(<Progress value={30} shimmer />);
    const indicator = container.querySelector('.progress-shimmer');
    expect(indicator).toBeInTheDocument();
  });

  it('handles 0 or missing value gracefully', () => {
    render(<Progress showLabel />);
    expect(screen.getByText('0%')).toBeInTheDocument();
  });

  it('supports asChild via internal Slot', () => {
    const ref = React.createRef<HTMLDivElement>();
    render(
      <Progress ref={ref} value={65} asChild aria-label="Slotted progress">
        <section data-testid="slotted-progress" />
      </Progress>
    );

    const section = screen.getByTestId('slotted-progress');
    expect(section.tagName).toBe('SECTION');
    expect(section).toHaveAttribute('role', 'progressbar');
    expect(section).toHaveAttribute('aria-valuenow', '65');
    expect(section.querySelector('[data-slot="progress-indicator"]')).toBeInTheDocument();
    expect(ref.current).toBe(section);
  });

  it('forwards ref and custom className correctly', () => {
    const ref = React.createRef<HTMLDivElement>();
    const { container } = render(<Progress ref={ref} className="custom-progress" value={20} />);
    expect(ref.current).toBeInstanceOf(HTMLDivElement);
    expect(container.querySelector('.custom-progress')).toBeInTheDocument();
  });

  it('passes axe-core WCAG 2.2 AA audit for determinate and indeterminate progressbars', async () => {
    const { container } = render(
      <main>
        <Progress value={60} aria-label="Download progress" showLabel />
        <Progress value={null} aria-label="Indeterminate sync" />
      </main>
    );

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});
