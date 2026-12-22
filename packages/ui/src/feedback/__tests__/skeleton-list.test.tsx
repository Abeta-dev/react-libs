import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { SkeletonList } from '../skeleton-list';
import { SkeletonList as SkeletonListFromLeaf } from '../skeleton';

describe('SkeletonList component', () => {
  it('renders default 5 skeleton items', () => {
    const { container } = render(<SkeletonList />);
    const rows = container.querySelectorAll('.border-b');
    expect(rows).toHaveLength(5);
  });

  it('renders custom count of skeleton items', () => {
    const { container } = render(<SkeletonList count={3} />);
    const rows = container.querySelectorAll('.border-b');
    expect(rows).toHaveLength(3);
  });

  it('is exported from @abeta.dev/ui/skeleton leaf and uses semantic dark-mode-safe tokens', () => {
    expect(SkeletonListFromLeaf).toBe(SkeletonList);
    const { container } = render(<SkeletonListFromLeaf count={2} />);
    const html = container.innerHTML;
    expect(html).toContain('bg-card');
    expect(html).toContain('border-border');
    expect(html).toContain('bg-muted');
    expect(html).not.toContain('bg-white');
    expect(html).not.toContain('border-slate-200');
    expect(html).not.toContain('bg-slate-100');
    expect(html).not.toContain('bg-slate-50');
  });
});
