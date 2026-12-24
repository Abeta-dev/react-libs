import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Input } from '../input';

describe('Input Component Interaction Suite', () => {

    it('should natively render functional placeholder parsing safely', () => {
        render(<Input placeholder="Enter username..." />);
        expect(screen.getByPlaceholderText(/enter username/i)).toBeInTheDocument();
    });

    it('should capture strictly bound simulated typing loops dynamically accurately', async () => {
        const user = userEvent.setup();
        render(<Input data-testid="demo-input" />);
        
        const inputField = screen.getByTestId('demo-input');
        await user.type(inputField, 'demo@test.com');
        
        expect(inputField).toHaveValue('demo@test.com');
    });

    it('should isolate focus boundaries natively natively parsing tab indexing correctly', async () => {
        const user = userEvent.setup();
        render(<Input aria-label="Search" />);
        
        const inputField = screen.getByRole('textbox', { name: /search/i });
        await user.click(inputField);
        
        expect(inputField).toHaveFocus();
        
        await user.tab();
        expect(inputField).not.toHaveFocus();
    });

    it('should bind explicit disability mapping CSS opacity drops strictly safely', () => {
        render(<Input disabled defaultValue="Frozen text" />);
        
        const inputField = screen.getByRole('textbox');
        expect(inputField).toBeDisabled();
        expect(inputField.className).toMatch(/disabled:opacity-50/);
        expect(inputField).toHaveValue('Frozen text');
    });

    it('should forward custom classname overlays inherently bridging tailwind combinations safely', () => {
        render(<Input data-testid="styled-input" className="bg-red-500 max-w-sm" />);
        
        const styledInput = screen.getByTestId('styled-input');
        expect(styledInput.className).toContain('bg-red-500');
        expect(styledInput.className).toContain('max-w-sm');
    });

    it('renders a bare <input> without an empty adornment wrapper when unitPrefix/unitSuffix are empty, whitespace, boolean, or empty/nested arrays', () => {
        const { container } = render(
            <div>
                <Input data-testid="empty-prefix" unitPrefix="" />
                <Input data-testid="empty-suffix" unitSuffix="" />
                <Input data-testid="whitespace-prefix" unitPrefix="   " unitSuffix={'\t\n'} />
                <Input data-testid="false-adornments" unitPrefix={false} unitSuffix={false} />
                <Input data-testid="empty-array-adornments" unitPrefix={[]} unitSuffix={[false, null, '  ', [null, '']]} />
            </div>
        );

        expect(container.querySelector('[data-slot="input-adorned-wrapper"]')).toBeNull();
        expect(container.querySelector('[data-slot="input-prefix"]')).toBeNull();
        expect(container.querySelector('[data-slot="input-suffix"]')).toBeNull();

        for (const testId of ['empty-prefix', 'empty-suffix', 'whitespace-prefix', 'false-adornments', 'empty-array-adornments']) {
            const el = screen.getByTestId(testId);
            expect(el.tagName).toBe('INPUT');
            expect(el).not.toHaveAttribute('aria-describedby');
            expect(el.className).toContain('focus-visible:outline-2');
            expect(el.className).toContain('focus-visible:outline-transparent');
            expect(el.className).not.toContain('focus-visible:outline-none');
        }
    });

    it('renders the adorned wrapper for non-empty strings, numbers (0), and renderable arrays, and disables focus ring on readOnly', () => {
        const { container } = render(
            <div>
                <Input data-testid="adorned-input" unitPrefix="₹" unitSuffix="INR" readOnly />
                <Input data-testid="array-adorned-input" unitPrefix={[false, '₹']} unitSuffix={0} />
            </div>
        );

        const wrappers = container.querySelectorAll('[data-slot="input-adorned-wrapper"]');
        expect(wrappers).toHaveLength(2);
        expect(wrappers[0]?.className).toContain('has-[:read-only]:focus-within:ring-0');
        expect(container.querySelectorAll('[data-slot="input-prefix"]')[0]).toHaveTextContent('₹');
        expect(container.querySelectorAll('[data-slot="input-suffix"]')[0]).toHaveTextContent('INR');
        expect(container.querySelectorAll('[data-slot="input-prefix"]')[1]).toHaveTextContent('₹');
        expect(container.querySelectorAll('[data-slot="input-suffix"]')[1]).toHaveTextContent('0');
        const input = screen.getByTestId('adorned-input');
        expect(input).toHaveAttribute('aria-describedby');
        expect(input.className).toContain('focus-visible:outline-2');
        expect(input.className).toContain('focus-visible:outline-transparent');
    });
});
