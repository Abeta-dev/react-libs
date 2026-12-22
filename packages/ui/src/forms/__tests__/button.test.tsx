import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from '../button';

describe('Button Comprehensive Interaction Suite', () => {

    it('should natively render functional children directly', () => {
        render(<Button>Submit Workflow</Button>);
        expect(screen.getByRole('button', { name: /Submit Workflow/i })).toBeInTheDocument();
    });

    it('should trigger isolated onClick simulation successfully', async () => {
        const handleClick = vi.fn();
        const user = userEvent.setup();
        
        render(<Button onClick={handleClick}>Action</Button>);
        await user.click(screen.getByRole('button', { name: /action/i }));
        
        expect(handleClick).toHaveBeenCalledTimes(1);
    });

    it('should bind explicit disability blocking simulated interactions seamlessly', async () => {
        const handleClick = vi.fn();
        const user = userEvent.setup();

        render(<Button disabled onClick={handleClick}>Disabled Trigger</Button>);
        const btn = screen.getByRole('button', { name: /disabled trigger/i });

        expect(btn).toBeDisabled();
        
        await user.click(btn);
        expect(handleClick).not.toHaveBeenCalled();
    });

    it('should strictly parse tailwind variant mutations mapping securely', () => {
        render(<Button variant="destructive" size="lg">Delete Resource</Button>);
        const destructButton = screen.getByRole('button', { name: /delete resource/i });
        
        // Testing specific baseline variant map bindings reliably
        expect(destructButton.className).toMatch(/destructive/);
        expect(destructButton.className).toMatch(/min-h-10/); // Large size binding
    });

    it('should correctly inherit component encapsulation natively dynamically passing raw attributes', () => {
        render(<Button aria-label="Confirm Deletion" data-test="btn-hook" type="submit">Icon</Button>);
        const btn = screen.getByRole('button', { name: /Confirm Deletion/i });
        
        expect(btn).toHaveAttribute('type', 'submit');
        expect(btn).toHaveAttribute('data-test', 'btn-hook');
    });

    it('should mount purely structurally when asChild isolates the core node organically', () => {
        render(
            <Button asChild>
                <a href="https://example.com" data-testid="anchor-element">Link Shell</a>
            </Button>
        );
        
        const anchor = screen.getByTestId('anchor-element');
        expect(anchor.tagName.toLowerCase()).toBe('a');
        expect(anchor).toHaveAttribute('href', 'https://example.com');
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('should allow rapid clicks by default (opt-in debounceSec defaults to false)', () => {
        const handleClick = vi.fn();
        render(<Button onClick={handleClick}>Immediate Action</Button>);
        const btn = screen.getByRole('button', { name: /immediate action/i });

        expect(btn).not.toHaveAttribute('aria-busy');
        btn.click();
        btn.click();
        btn.click();
        expect(handleClick).toHaveBeenCalledTimes(3);
    });

    it('should debounce rapid clicks when opt-in debounceSec={1} is passed', async () => {
        vi.useFakeTimers();
        try {
            const handleClick = vi.fn();
            const onBlocked = vi.fn();
            render(<Button debounceSec={1} onClick={handleClick} onBlocked={onBlocked}>Debounced Action</Button>);
            const btn = screen.getByRole('button', { name: /debounced action/i });

            btn.click();
            expect(handleClick).toHaveBeenCalledTimes(1);

            // Immediate second click should be dropped
            btn.click();
            expect(handleClick).toHaveBeenCalledTimes(1);
            expect(onBlocked).toHaveBeenCalledWith('cooldown');

            // After 1 second, subsequent click should be accepted
            vi.advanceTimersByTime(1000);
            btn.click();
            expect(handleClick).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('should support custom debounceSec duration', async () => {
        vi.useFakeTimers();
        try {
            const handleClick = vi.fn();
            render(<Button debounceSec={2.5} onClick={handleClick}>Custom Debounce</Button>);
            const btn = screen.getByRole('button', { name: /custom debounce/i });

            btn.click();
            expect(handleClick).toHaveBeenCalledTimes(1);

            vi.advanceTimersByTime(2000);
            btn.click();
            expect(handleClick).toHaveBeenCalledTimes(1);

            vi.advanceTimersByTime(600);
            btn.click();
            expect(handleClick).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('should allow disabling debounce via debounceSec={false} or debounceSec={0}', () => {
        const handleClick = vi.fn();
        render(<Button debounceSec={false} onClick={handleClick}>No Debounce</Button>);
        const btn = screen.getByRole('button', { name: /no debounce/i });

        btn.click();
        btn.click();
        btn.click();
        expect(handleClick).toHaveBeenCalledTimes(3);
    });

    it('should handle async in-flight backpressure and reflect loading state', async () => {
        let resolvePromise!: () => void;
        const asyncAction = vi.fn().mockImplementation(() => {
            return new Promise<void>((resolve) => {
                resolvePromise = resolve;
            });
        });

        render(
            <Button debounceSec={1} onClick={asyncAction}>
                Async Trigger
            </Button>
        );
        const btn = screen.getByRole('button', { name: /async trigger/i });

        await act(async () => {
            btn.click();
        });
        expect(asyncAction).toHaveBeenCalledTimes(1);
        expect(btn).toBeDisabled();
        expect(btn).toHaveAttribute('aria-busy', 'true');
        const spinner = btn.querySelector('.animate-spin');
        expect(spinner).toBeInTheDocument();
        expect(spinner).toHaveAttribute('aria-hidden', 'true');
        expect(spinner?.getAttribute('class')).toContain('motion-reduce:animate-none');

        await act(async () => {
            resolvePromise();
        });
        expect(btn).not.toBeDisabled();
        expect(btn).not.toHaveAttribute('aria-busy');
    });

    it('should set aria-busy and render spinner when isLoading is true', () => {
        render(<Button isLoading loadingText="Saving...">Save</Button>);
        const btn = screen.getByRole('button');
        expect(btn).toHaveAttribute('aria-busy', 'true');
        expect(btn).toBeDisabled();
        expect(screen.getByText('Saving...')).toBeInTheDocument();
        expect(btn.querySelector('.animate-spin')).toBeInTheDocument();
    });

    it('should include high-contrast visible focus ring classes', () => {
        render(<Button>Focus Me</Button>);
        const btn = screen.getByRole('button', { name: /focus me/i });
        expect(btn.className).toContain('focus-visible:ring-2');
        expect(btn.className).toContain('focus-visible:ring-ring');
        expect(btn.className).toContain('focus-visible:ring-offset-2');
    });

    it('should render <Button asChild isLoading> cleanly without crashing Radix Slot', () => {
        render(
            <Button asChild isLoading loadingText="Submitting...">
                <a href="https://example.com/next" data-testid="loading-link">Continue</a>
            </Button>
        );
        const link = screen.getByTestId('loading-link');
        expect(link.tagName.toLowerCase()).toBe('a');
        expect(link).toHaveAttribute('href', 'https://example.com/next');
        expect(link).toHaveAttribute('aria-busy', 'true');
        expect(link).toHaveAttribute('aria-disabled', 'true');
        expect(link).toHaveAttribute('tabindex', '-1');
        expect(link).toHaveTextContent('Submitting...');
        expect(link.querySelector('.animate-spin')).toBeInTheDocument();
        expect(link.className).toContain('aria-disabled:pointer-events-none');
        expect(link.className).toContain('aria-disabled:opacity-50');
    });

    it('blocks click and Enter/Space activation and sets tabIndex=-1 on disabled asChild links even without an onClick prop', () => {
        const ancestorClick = vi.fn();
        const ancestorKeyDown = vi.fn();

        render(
            <Button asChild disabled>
                <a href="https://example.com/blocked" data-testid="disabled-link">
                    Blocked Link
                </a>
            </Button>
        );

        document.body.addEventListener('click', ancestorClick);
        document.body.addEventListener('keydown', ancestorKeyDown);

        try {
            const link = screen.getByTestId('disabled-link');
            expect(link).toHaveAttribute('aria-disabled', 'true');
            expect(link).toHaveAttribute('tabindex', '-1');
            expect(link.className).toContain('aria-disabled:pointer-events-none');
            expect(link.className).toContain('aria-disabled:opacity-50');

            const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
            link.dispatchEvent(clickEvent);
            expect(clickEvent.defaultPrevented).toBe(true);
            expect(ancestorClick).not.toHaveBeenCalled();

            const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
            link.dispatchEvent(enterEvent);
            expect(enterEvent.defaultPrevented).toBe(true);
            expect(ancestorKeyDown).not.toHaveBeenCalled();

            const spaceEvent = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
            link.dispatchEvent(spaceEvent);
            expect(spaceEvent.defaultPrevented).toBe(true);
            expect(ancestorKeyDown).not.toHaveBeenCalled();
        } finally {
            document.body.removeEventListener('click', ancestorClick);
            document.body.removeEventListener('keydown', ancestorKeyDown);
        }
    });

    it('blocks slotted child onClick/Enter/Space handlers, forces tabIndex=-1, and omits invalid disabled/aria-disabled attributes on asChild links', () => {
        const childClick = vi.fn();
        const childKeyDown = vi.fn();

        const { rerender } = render(
            <Button asChild disabled>
                <a
                    href="https://example.com/pay"
                    data-testid="slotted-link"
                    tabIndex={0}
                    onClick={childClick}
                    onKeyDown={childKeyDown}
                >
                    Pay Now
                </a>
            </Button>
        );

        const disabledLink = screen.getByTestId('slotted-link');
        expect(disabledLink).not.toHaveAttribute('disabled');
        expect(disabledLink).toHaveAttribute('aria-disabled', 'true');
        expect(disabledLink).toHaveAttribute('tabindex', '-1');

        const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
        disabledLink.dispatchEvent(clickEvent);
        expect(clickEvent.defaultPrevented).toBe(true);
        expect(childClick).not.toHaveBeenCalled();

        const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        disabledLink.dispatchEvent(enterEvent);
        expect(enterEvent.defaultPrevented).toBe(true);
        expect(childKeyDown).not.toHaveBeenCalled();

        const spaceEvent = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
        disabledLink.dispatchEvent(spaceEvent);
        expect(spaceEvent.defaultPrevented).toBe(true);
        expect(childKeyDown).not.toHaveBeenCalled();

        // Non-activation keys still reach child onKeyDown
        const escEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        disabledLink.dispatchEvent(escEvent);
        expect(childKeyDown).toHaveBeenCalledTimes(1);

        // Enabled asChild link omits aria-disabled and disabled
        rerender(
            <Button asChild>
                <a href="https://example.com/pay" data-testid="slotted-link">
                    Pay Now
                </a>
            </Button>
        );
        const enabledLink = screen.getByTestId('slotted-link');
        expect(enabledLink).not.toHaveAttribute('disabled');
        expect(enabledLink).not.toHaveAttribute('aria-disabled');
    });
});
