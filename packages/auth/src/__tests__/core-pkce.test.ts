// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  generateCodeChallenge,
  generateCodeVerifier,
  generateOAuthState,
  isValidRedirectUrl,
} from '@abeta.dev/auth/core';

const __dirname = dirname(fileURLToPath(import.meta.url));
const AUTH_DIST_DIR = join(__dirname, '../../dist');
const requireFromTest = createRequire(import.meta.url);

describe('@abeta.dev/auth/core PKCE & OAuth URL helpers (pure Node, zero React)', () => {
  it('runs in a pure Node / SSR environment without window or DOM', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  });

  it('generates cryptographically random OAuth state nonces and enforces byteLength bounds', () => {
    const stateA = generateOAuthState();
    const stateB = generateOAuthState();

    expect(stateA).toMatch(/^[0-9a-f]{64}$/);
    expect(stateB).toMatch(/^[0-9a-f]{64}$/);
    expect(stateA).not.toBe(stateB);

    expect(generateOAuthState(16)).toMatch(/^[0-9a-f]{32}$/);
    expect(() => generateOAuthState(0)).toThrow(RangeError);
    expect(() => generateOAuthState(-4)).toThrow(RangeError);
    expect(() => generateOAuthState(1.5)).toThrow(RangeError);
    expect(() => generateOAuthState(65537)).toThrow(RangeError);
  });

  it('generates RFC 7636 PKCE code verifiers within 32..96 byte bounds', () => {
    const verifier = generateCodeVerifier();
    const minVerifier = generateCodeVerifier(32);
    const maxVerifier = generateCodeVerifier(96);

    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(minVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(maxVerifier).toMatch(/^[A-Za-z0-9_-]{128}$/);
    expect(verifier).not.toBe(minVerifier);

    expect(() => generateCodeVerifier(31)).toThrow(RangeError);
    expect(() => generateCodeVerifier(97)).toThrow(RangeError);
    expect(() => generateCodeVerifier(32.5)).toThrow(RangeError);
  });

  it('computes RFC 7636 Appendix B S256 code challenges via Web Crypto', async () => {
    const vectorVerifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const expectedChallenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

    await expect(generateCodeChallenge(vectorVerifier)).resolves.toBe(expectedChallenge);

    const dynamicVerifier = generateCodeVerifier(48);
    const dynamicChallenge = await generateCodeChallenge(dynamicVerifier);
    expect(dynamicChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // RFC 7636 §4.1 verifier validation (43..128 unreserved ASCII characters)
    await expect(generateCodeChallenge('')).rejects.toThrow(RangeError);
    await expect(generateCodeChallenge('too-short')).rejects.toThrow(RangeError);
    await expect(generateCodeChallenge('a'.repeat(42))).rejects.toThrow(RangeError);
    await expect(generateCodeChallenge('a'.repeat(129))).rejects.toThrow(RangeError);
    await expect(generateCodeChallenge(`${'a'.repeat(42)} `)).rejects.toThrow(RangeError);
    await expect(generateCodeChallenge(`${'a'.repeat(42)}/`)).rejects.toThrow(RangeError);
  });

  it('validates redirect URLs safely in SSR and against open-redirect smuggling', () => {
    expect(isValidRedirectUrl('/dashboard')).toBe(true);
    expect(isValidRedirectUrl('/oauth/callback?code=abc#done')).toBe(true);
    expect(isValidRedirectUrl('https://app.example.com/callback', ['https://app.example.com'])).toBe(true);
    // Normalizes valid origin casing and default ports while rejecting malformed allowlist entries
    expect(isValidRedirectUrl('https://app.example.com/callback', ['HTTPS://APP.EXAMPLE.COM:443'])).toBe(true);
    expect(isValidRedirectUrl('https://app.example.com/callback', ['https://app.example.com/path'])).toBe(false);
    expect(isValidRedirectUrl('https://app.example.com/callback', ['https://user@app.example.com'])).toBe(false);

    // SSR without allowedOrigins fails closed for absolute URLs
    expect(isValidRedirectUrl('https://app.example.com/callback')).toBe(false);
    // Empty allowedOrigins fails closed
    expect(isValidRedirectUrl('https://app.example.com/callback', [])).toBe(false);
    expect(isValidRedirectUrl('https://evil.example/callback', ['https://app.example.com'])).toBe(false);

    // Protocol smuggling, control characters, Unicode line separators, backslashes, userinfo, and path-normalized protocol-relative URLs
    expect(isValidRedirectUrl('//evil.example/cb')).toBe(false);
    expect(isValidRedirectUrl('/..//evil.example/cb')).toBe(false);
    expect(isValidRedirectUrl('/\\evil.example')).toBe(false);
    expect(isValidRedirectUrl('/\t/evil.example')).toBe(false);
    expect(isValidRedirectUrl('/foo\u2028bar')).toBe(false);
    expect(isValidRedirectUrl('/foo\u2029bar')).toBe(false);
    expect(isValidRedirectUrl('javascript:alert(1)')).toBe(false);
    expect(isValidRedirectUrl('data:text/html,hi')).toBe(false);
    expect(isValidRedirectUrl('https://evil.example@app.example.com/cb', ['https://app.example.com'])).toBe(false);
    expect(isValidRedirectUrl('')).toBe(false);
  });

  const hasCompiledAuthCore = existsSync(join(AUTH_DIST_DIR, 'core.js'));

  it.skipIf(!hasCompiledAuthCore)(
    'ships compiled dist/core.{js,cjs} with PKCE helpers, zero React, zero Radix, and zero client directives',
    async () => {
    const esmPath = join(AUTH_DIST_DIR, 'core.js');
    const cjsPath = join(AUTH_DIST_DIR, 'core.cjs');

    expect(existsSync(esmPath), `Expected compiled artifact: ${esmPath}`).toBe(true);
    expect(existsSync(cjsPath), `Expected compiled artifact: ${cjsPath}`).toBe(true);

    for (const artifactPath of [esmPath, cjsPath]) {
      const code = readFileSync(artifactPath, 'utf8');
      expect(code).not.toMatch(/['"]use client['"]/);
      expect(code).not.toMatch(/(?:from\s+|require\()['"]react(?:-dom)?['"/]/);
      expect(code).not.toMatch(/(?:from\s+|require\()['"]@radix-ui\//);
      expect(code).not.toMatch(/(?:from\s+|require\()['"]@abeta\.dev\/ui['"/]/);
    }

    const compiledEsm = (await import(pathToFileURL(esmPath).href)) as Record<string, unknown>;
    expect(typeof compiledEsm.generateOAuthState).toBe('function');
    expect(typeof compiledEsm.generateCodeVerifier).toBe('function');
    expect(typeof compiledEsm.generateCodeChallenge).toBe('function');
    expect(typeof compiledEsm.isValidRedirectUrl).toBe('function');

    const compiledCjs = requireFromTest(cjsPath) as Record<string, unknown>;
    expect(typeof compiledCjs.generateOAuthState).toBe('function');
    expect(typeof compiledCjs.generateCodeVerifier).toBe('function');
    expect(typeof compiledCjs.generateCodeChallenge).toBe('function');
    expect(typeof compiledCjs.isValidRedirectUrl).toBe('function');
    }
  );
});
