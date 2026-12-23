import * as React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { Label } from '../label';

describe('Label component', () => {
  it('renders label text content correctly with data-slot="label"', () => {
    render(<Label>Email Address</Label>);
    const label = screen.getByText('Email Address');
    expect(label).toBeInTheDocument();
    expect(label).toHaveAttribute('data-slot', 'label');
  });

  it('associates with an input via htmlFor', () => {
    render(
      <div>
        <Label htmlFor="email-input">Email Address</Label>
        <input id="email-input" type="email" />
      </div>
    );
    const label = screen.getByText('Email Address');
    expect(label).toHaveAttribute('for', 'email-input');
  });

  it('focuses the associated input when clicked', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <Label htmlFor="username-input">Username</Label>
        <input id="username-input" type="text" />
      </div>
    );

    const input = screen.getByRole('textbox');
    expect(input).not.toHaveFocus();

    await user.click(screen.getByText('Username'));
    expect(input).toHaveFocus();
  });

  it('prevents text selection on double-click of label text without blocking clicks inside interactive controls', () => {
    const onMouseDown = vi.fn();
    render(
      <Label onMouseDown={onMouseDown}>
        <span>Field Title</span>
        <input type="text" aria-label="Nested input" />
        <button type="button">Nested button</button>
      </Label>
    );

    const titleSpan = screen.getByText('Field Title');
    const singleClick = new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 1 });
    titleSpan.dispatchEvent(singleClick);
    expect(singleClick.defaultPrevented).toBe(false);

    const doubleClickLabel = new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 2 });
    titleSpan.dispatchEvent(doubleClickLabel);
    expect(doubleClickLabel.defaultPrevented).toBe(true);

    // Double-clicking inside nested input or button must NOT prevent default text selection / activation
    const nestedInput = screen.getByRole('textbox', { name: 'Nested input' });
    const doubleClickInput = new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 2 });
    nestedInput.dispatchEvent(doubleClickInput);
    expect(doubleClickInput.defaultPrevented).toBe(false);

    const nestedButton = screen.getByRole('button', { name: 'Nested button' });
    const doubleClickButton = new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 2 });
    nestedButton.dispatchEvent(doubleClickButton);
    expect(doubleClickButton.defaultPrevented).toBe(false);

    // Double-clicking a direct Text node target also resolves via parentElement without throwing
    const textNode = titleSpan.firstChild;
    expect(textNode).toBeTruthy();
    const doubleClickTextNode = new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 2 });
    textNode?.dispatchEvent(doubleClickTextNode);
    expect(doubleClickTextNode.defaultPrevented).toBe(true);

    expect(onMouseDown).toHaveBeenCalledTimes(5);
  });

  it('supports asChild via internal Slot', () => {
    const ref = React.createRef<HTMLLabelElement>();
    const onMouseDown = vi.fn();
    render(
      <Label ref={ref} asChild className="extra-label" onMouseDown={onMouseDown}>
        <span data-testid="slotted-label">Slotted Label</span>
      </Label>
    );

    const el = screen.getByTestId('slotted-label');
    expect(el.tagName).toBe('SPAN');
    expect(el).toHaveAttribute('data-slot', 'label');
    expect(el.className).toContain('extra-label');
    expect(ref.current).toBe(el);

    fireEvent.mouseDown(el, { detail: 2 });
    expect(onMouseDown).toHaveBeenCalledTimes(1);
  });

  it('applies default classes and merges custom className', () => {
    render(<Label className="custom-label-class">Password</Label>);
    const label = screen.getByText('Password');
    expect(label.className).toContain('text-sm');
    expect(label.className).toContain('font-medium');
    expect(label.className).toContain('custom-label-class');
  });

  it('forwards ref correctly', () => {
    const ref = React.createRef<HTMLLabelElement>();
    render(<Label ref={ref}>Ref Label</Label>);
    expect(ref.current).toBeInstanceOf(HTMLLabelElement);
  });

  it('passes axe-core WCAG 2.2 AA audit', async () => {
    const { container } = render(
      <main>
        <Label htmlFor="a11y-email">Work Email</Label>
        <input id="a11y-email" type="email" />
      </main>
    );

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});
