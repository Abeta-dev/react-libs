import { describe, expect, it, vi } from 'vitest';
import { resolve } from 'node:path';
import {
  checkRscBoundary,
  createAbetaMcpHandler,
  listPackages,
  loadBundledKnowledge,
  loadRemoteKnowledge,
  lookupSymbol,
  searchRagChunks,
  traverseContextGraph,
} from '../index';

const PUBLIC_DIR = resolve(__dirname, '../../../../public');

describe('@abeta.dev/mcp knowledge & JSON-RPC server', () => {
  const bundle = loadBundledKnowledge(PUBLIC_DIR);
  const handle = createAbetaMcpHandler(bundle);

  it('loads bundled registry, context graph, rag chunks, and llms.txt cleanly', () => {
    expect(bundle.registry.packages.length).toBeGreaterThanOrEqual(5);
    expect(bundle.contextGraph.nodes.length).toBeGreaterThan(100);
    expect(bundle.ragChunks.length).toBeGreaterThan(20);
    expect(bundle.llmsTxt).toContain('@abeta.dev/ui');
  });

  it('responds to MCP initialize, ping, tools/list, and resources/list', () => {
    const init = handle({ jsonrpc: '2.0', id: 1, method: 'initialize' });
    expect(init?.result).toMatchObject({
      protocolVersion: '2024-11-05',
      serverInfo: { name: '@abeta.dev/mcp' },
    });

    expect(handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    expect(handle({ jsonrpc: '2.0', id: 2, method: 'ping' })?.result).toEqual({});

    const tools = handle({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    expect((tools?.result as { tools: unknown[] }).tools).toHaveLength(5);

    const resources = handle({ jsonrpc: '2.0', id: 4, method: 'resources/list' });
    expect((resources?.result as { resources: unknown[] }).resources).toHaveLength(4);
  });

  it('resolves symbols, RSC boundaries, RAG queries, and context graph traversals', () => {
    const pkgs = listPackages(bundle, false);
    expect(pkgs.some((p) => p.name === '@abeta.dev/ui')).toBe(true);
    expect(pkgs.some((p) => p.name === '@abeta.dev/react-libs')).toBe(false);

    const gst = lookupSymbol(bundle, 'calculateGSTSplit');
    expect(gst[0]).toMatchObject({
      symbol: 'calculateGSTSplit',
      package: '@abeta.dev/india',
      rscSafe: true,
    });

    const pdfCheck = checkRscBoundary(bundle, '@abeta.dev/ui/pdf');
    expect(pdfCheck).toMatchObject({
      found: true,
      runtime: 'browser-worker-client',
      rscSafe: false,
      useClientRequired: true,
    });

    const indiaCheck = checkRscBoundary(bundle, '@abeta.dev/india');
    expect(indiaCheck).toMatchObject({
      found: true,
      runtime: 'rsc-universal',
      rscSafe: true,
    });

    const ragHits = searchRagChunks(bundle, 'Tailwind v4 theme.css', { limit: 3 });
    expect(ragHits.length).toBeGreaterThan(0);

    const traversal = traverseContextGraph(bundle, 'urn:abeta:pkg:@abeta.dev/india', 1, 20);
    expect(traversal.found).toBe(true);
    expect(traversal.edgeCount).toBeGreaterThan(0);
  });

  it('executes tools/call and resources/read via JSON-RPC', () => {
    const callRes = handle({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'abeta_check_rsc_boundary', arguments: { importPath: '@abeta.dev/auth/core' } },
    });
    const payload = JSON.parse(
      ((callRes?.result as { content: Array<{ text: string }> }).content[0]).text
    );
    expect(payload).toMatchObject({ found: true, rscSafe: true, runtime: 'rsc-universal' });

    const resRead = handle({
      jsonrpc: '2.0',
      id: 11,
      method: 'resources/read',
      params: { uri: 'abeta://llms.txt' },
    });
    expect((resRead?.result as { contents: Array<{ text: string }> }).contents[0].text).toContain('@abeta.dev/ui');

    const unknown = handle({ jsonrpc: '2.0', id: 12, method: 'unknown/method' });
    expect(unknown?.error?.code).toBe(-32601);
  });

  it('guards NaN/Infinity numeric query limits across SDK + JSON-RPC tools/call and hardens remote knowledge URLs', async () => {
    expect(lookupSymbol(bundle, 'Button', Number.NaN).length).toBeGreaterThan(0);
    expect(searchRagChunks(bundle, 'Tailwind', { limit: Number.NaN }).length).toBeGreaterThan(0);
    const graphRes = traverseContextGraph(
      bundle,
      'urn:abeta:pkg:@abeta.dev/india',
      Number.NaN,
      Number.POSITIVE_INFINITY
    );
    expect(graphRes.found).toBe(true);
    expect(graphRes.depth).toBe(1);
    expect(graphRes.nodeCount).toBeGreaterThan(0);

    // Exercise createAbetaMcpHandler tools/call asNumber guard with NaN/Infinity inputs
    const symCall = handle({
      jsonrpc: '2.0',
      id: 20,
      method: 'tools/call',
      params: { name: 'abeta_lookup_symbol', arguments: { query: 'Button', limit: Number.NaN } },
    });
    const symData = JSON.parse(
      ((symCall?.result as { content: Array<{ text: string }> }).content[0]).text
    );
    expect(symData.length).toBeGreaterThan(0);

    const graphCall = handle({
      jsonrpc: '2.0',
      id: 21,
      method: 'tools/call',
      params: {
        name: 'abeta_traverse_context_graph',
        arguments: {
          startKey: 'urn:abeta:pkg:@abeta.dev/india',
          depth: Number.POSITIVE_INFINITY,
          maxNodes: Number.NaN,
        },
      },
    });
    const graphData = JSON.parse(
      ((graphCall?.result as { content: Array<{ text: string }> }).content[0]).text
    );
    expect(graphData.found).toBe(true);
    expect(graphData.depth).toBe(1);
    expect(graphData.rootNode?.id).toBe('urn:abeta:pkg:@abeta.dev/india');

    // Empty and whitespace startKey must never fall back to matching nodes with missing importPath/name
    expect(traverseContextGraph(bundle, '')).toMatchObject({ found: false, nodes: [], edges: [] });
    expect(traverseContextGraph(bundle, '   ')).toMatchObject({ found: false, nodes: [], edges: [] });
    const emptyGraphCall = handle({
      jsonrpc: '2.0',
      id: 22,
      method: 'tools/call',
      params: {
        name: 'abeta_traverse_context_graph',
        arguments: { startKey: '   ' },
      },
    });
    const emptyGraphData = JSON.parse(
      ((emptyGraphCall?.result as { content: Array<{ text: string }> }).content[0]).text
    );
    expect(emptyGraphData.found).toBe(false);

    // URL validation: reject unsupported protocols, credentials (without leaking secret), queries/fragments, control chars
    await expect(loadRemoteKnowledge('file:///etc/passwd')).rejects.toThrow(/Unsupported protocol/);
    await expect(loadRemoteKnowledge('not a url')).rejects.toThrow(/Invalid remote/);
    await expect(loadRemoteKnowledge('https://user:s3cr3t@example.com/docs')).rejects.toThrow(/credentials/);
    try {
      await loadRemoteKnowledge('https://user:s3cr3t@example.com/docs');
    } catch (err) {
      expect((err as Error).message).not.toContain('s3cr3t');
    }
    await expect(loadRemoteKnowledge('https://example.com/docs?v=1')).rejects.toThrow(/query parameters/);
    await expect(loadRemoteKnowledge('https://example.com/docs#top')).rejects.toThrow(/query parameters/);
    await expect(loadRemoteKnowledge('https://example.com/docs\n')).rejects.toThrow(/Invalid remote/);

    // Multi-slash normalization, AbortSignal timeout, and non-2xx response body cancellation
    const cancelSpy = vi.fn().mockResolvedValue(undefined);
    const seenUrls: string[] = [];
    const seenSignals: Array<AbortSignal | null | undefined> = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      seenUrls.push(String(input));
      seenSignals.push(init?.signal);
      return {
        ok: false,
        status: 503,
        body: { cancel: cancelSpy },
      } as unknown as Response;
    });
    try {
      await expect(loadRemoteKnowledge('https://example.com/docs///')).rejects.toThrow(
        'https://example.com/docs'
      );
      expect(seenUrls).toEqual([
        'https://example.com/docs/registry.json',
        'https://example.com/docs/context-graph.json',
        'https://example.com/docs/rag-chunks.jsonl',
        'https://example.com/docs/llms.txt',
      ]);
      expect(seenSignals.every((s) => s instanceof AbortSignal)).toBe(true);
      expect(cancelSpy).toHaveBeenCalledTimes(4);
    } finally {
      fetchSpy.mockRestore();
    }

    // Partial fetch rejection cancels all fulfilled response bodies before rethrowing
    const partialCancelSpy = vi.fn().mockResolvedValue(undefined);
    let partialCall = 0;
    const partialFetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      partialCall += 1;
      if (partialCall === 2) {
        throw new Error('network down');
      }
      return {
        ok: true,
        status: 200,
        bodyUsed: false,
        body: { cancel: partialCancelSpy },
      } as unknown as Response;
    });
    try {
      await expect(loadRemoteKnowledge('https://example.com/docs')).rejects.toThrow('network down');
      expect(partialCancelSpy).toHaveBeenCalledTimes(3);
    } finally {
      partialFetchSpy.mockRestore();
    }

    // Invalid JSON parse error cancels remaining unconsumed response bodies before rethrowing
    const parseCancelSpy = vi.fn().mockResolvedValue(undefined);
    let parseCall = 0;
    const parseFetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      parseCall += 1;
      if (parseCall === 1) {
        const badRes = {
          ok: true,
          status: 200,
          bodyUsed: false,
          body: { cancel: parseCancelSpy },
          json: async () => {
            badRes.bodyUsed = true;
            throw new SyntaxError('Unexpected token in JSON');
          },
        };
        return badRes as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        bodyUsed: false,
        body: { cancel: parseCancelSpy },
        json: async () => ({}),
        text: async () => '',
      } as unknown as Response;
    });
    try {
      await expect(loadRemoteKnowledge('https://example.com/docs')).rejects.toThrow(SyntaxError);
      expect(parseCancelSpy).toHaveBeenCalledTimes(3);
    } finally {
      parseFetchSpy.mockRestore();
    }
  });
});

describe('knowledge directory resolution', () => {
  it('never falls back to the caller\'s working directory', () => {
    const cwdSpy = vi.spyOn(process, 'cwd');
    try {
      const bundle = loadBundledKnowledge();
      expect(bundle.registry).toBeTruthy();
      expect(cwdSpy).not.toHaveBeenCalled();
    } finally {
      cwdSpy.mockRestore();
    }
  });
});
