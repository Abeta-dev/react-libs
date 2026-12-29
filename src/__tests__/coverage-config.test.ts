import { describe, expect, it } from 'vitest';
import config, { isPackageReexportShim, listLegacyUiShims } from '../../vitest.config';

describe('coverage config for the legacy src/components/ui tree', () => {
  const shims = listLegacyUiShims();

  it('excludes only pure re-exports of packages/* and keeps own implementations measured', () => {
    expect(shims).toContain('src/components/ui/overlays/drawer.tsx');
    expect(shims).toContain('src/components/ui/data-display/pipeline-kanban.tsx');
    expect(shims).not.toContain('src/components/ui/forms/file-upload.tsx');
    expect(shims).not.toContain('src/components/ui/navigation/pagination.tsx');

    const coverage = config.test?.coverage as { include?: string[]; exclude?: string[] } | undefined;
    expect(coverage?.include).toContain('src/components/ui/**');
    expect(coverage?.exclude).toEqual(expect.arrayContaining([...shims, 'src/**/__tests__/**']));
  });

  it('classifies a file with its own code as an implementation even if it imports from packages/*', () => {
    const reexport = `"use client";\nimport { X as Scoped } from "../../../../packages/ui/src/x";\n/** @deprecated */\nconst X = Scoped;\nexport { X };\n`;
    const wrapper = `import { X as Scoped } from "../../../../packages/ui/src/x";\nexport function X() { return null; }\n`;
    const local = `export const y = 1;\n`;
    expect(isPackageReexportShim(reexport)).toBe(true);
    expect(isPackageReexportShim(wrapper)).toBe(false);
    expect(isPackageReexportShim(local)).toBe(false);
  });
});
