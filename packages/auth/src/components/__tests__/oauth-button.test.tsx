import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OAuthButton } from '../oauth-button';
import { OAuthButtonGroup } from '../oauth-button-group';
import { AuthProvider } from '../../context/auth-context';
import { MockAuthAdapter } from '../../core/mock-adapter';
import {
  isValidRedirectUrl,
  generateCodeChallenge,
  generateCodeVerifier,
  generateOAuthState,
} from '../../core/pkce';

describe('OAuthButton & OAuthButtonGroup', () => {
  it('renders Google button with accessible label and responds to clicks', () => {
    const onClick = vi.fn();
    render(<OAuthButton provider="google" onClick={onClick} />);

    const button = screen.getByRole('button', { name: /continue with google/i });
    expect(button).toBeInTheDocument();

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('renders LinkedIn button with brand styling and icon', () => {
    render(<OAuthButton provider="linkedin" />);
    const button = screen.getByRole('button', { name: /continue with linkedin/i });
    expect(button).toBeInTheDocument();
  });

  it('displays spinner and sets aria-busy when loading', () => {
    render(<OAuthButton provider="google" isLoading={true} />);
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeDisabled();
  });

  it('OAuthButtonGroup integrates with AuthProvider to execute OAuth sign in with PKCE and state', async () => {
    const adapter = new MockAuthAdapter({ latencyMs: 10 });
    const signInSpy = vi.spyOn(adapter, 'signInWithOAuth');

    render(
      <AuthProvider adapter={adapter}>
        <OAuthButtonGroup providers={['google', 'linkedin']} />
      </AuthProvider>
    );

    const googleBtn = screen.getByRole('button', { name: /continue with google/i });
    const linkedInBtn = screen.getByRole('button', { name: /continue with linkedin/i });

    expect(googleBtn).toBeInTheDocument();
    expect(linkedInBtn).toBeInTheDocument();

    fireEvent.click(googleBtn);

    await waitFor(() => {
      expect(signInSpy).toHaveBeenCalledWith(
        'google',
        expect.objectContaining({
          state: expect.any(String),
          codeVerifier: expect.any(String),
          codeChallenge: expect.any(String),
          codeChallengeMethod: 'S256',
        })
      );
    });
  });

  it('rejects untrusted redirectUrl to prevent open redirect vulnerabilities', async () => {
    const adapter = new MockAuthAdapter({ latencyMs: 10 });
    const signInSpy = vi.spyOn(adapter, 'signInWithOAuth');

    render(
      <AuthProvider adapter={adapter}>
        <OAuthButtonGroup
          providers={['google']}
          options={{ redirectUrl: 'https://malicious-attacker.com/steal-token' }}
          allowedOrigins={['https://trustedapp.com']}
        />
      </AuthProvider>
    );

    const googleBtn = screen.getByRole('button', { name: /continue with google/i });
    fireEvent.click(googleBtn);

    expect(signInSpy).not.toHaveBeenCalled();
  });

  it('validates redirect URLs against dangerous protocols, control-char/backslash bypasses, and untrusted origins', async () => {
    expect(isValidRedirectUrl('/dashboard')).toBe(true);
    expect(isValidRedirectUrl('/dashboard?tab=billing#top')).toBe(true);
    expect(isValidRedirectUrl('https://trustedapp.com/callback', ['https://trustedapp.com'])).toBe(true);
    expect(isValidRedirectUrl('https://evil.com/callback', ['https://trustedapp.com'])).toBe(false);
    expect(isValidRedirectUrl('javascript:alert(document.cookie)')).toBe(false);
    expect(isValidRedirectUrl('//evil.com/callback')).toBe(false);
    expect(isValidRedirectUrl('data:text/html,<script>alert(1)</script>')).toBe(false);

    // WHATWG URL control-char open-redirect bypass vectors
    expect(isValidRedirectUrl('/\t/evil.com')).toBe(false);
    expect(isValidRedirectUrl('/\n/evil.com')).toBe(false);
    expect(isValidRedirectUrl('/\r/evil.com')).toBe(false);
    expect(isValidRedirectUrl('/\x00/evil.com')).toBe(false);
    expect(isValidRedirectUrl('/\x7f/evil.com')).toBe(false);
    expect(isValidRedirectUrl('\t//evil.com')).toBe(false);

    // Backslash smuggling anywhere in URL
    expect(isValidRedirectUrl('/\\evil.com')).toBe(false);
    expect(isValidRedirectUrl('/safe\\evil')).toBe(false);
    expect(isValidRedirectUrl('https://trustedapp.com\\@evil.com', ['https://trustedapp.com'])).toBe(false);

    // Empty allowedOrigins array must fail closed
    expect(isValidRedirectUrl('http://localhost/steal', [])).toBe(false);
    expect(isValidRedirectUrl('https://trustedapp.com/callback', [])).toBe(false);
    expect(isValidRedirectUrl('   ')).toBe(false);

    // Path-normalization protocol-relative smuggling, non-slash/malformed schemes, bidi/zero-width, C1 controls & userinfo
    expect(isValidRedirectUrl('/..//evil.com')).toBe(false);
    expect(isValidRedirectUrl('/./..//evil.com/path')).toBe(false);
    expect(isValidRedirectUrl('evil.com')).toBe(false);
    expect(isValidRedirectUrl('https:evil.com')).toBe(false);
    expect(isValidRedirectUrl('\u200bjavascript:alert(1)')).toBe(false);
    expect(isValidRedirectUrl('javascript\u200b:alert(1)')).toBe(false);
    expect(isValidRedirectUrl('/\u0085/evil.com')).toBe(false);
    expect(isValidRedirectUrl('https://evil.com@trustedapp.com/cb', ['https://trustedapp.com'])).toBe(false);

    // PKCE byteLength validation bounds
    expect(() => generateOAuthState(0)).toThrow(RangeError);
    expect(() => generateCodeVerifier(16)).toThrow(RangeError);
    expect(() => generateCodeVerifier(100)).toThrow(RangeError);
    expect(generateCodeVerifier(32).length).toBe(43);

    // RFC 7636 S256 PKCE works via Web Crypto without node:crypto dynamic import
    // RFC 7636 Appendix B test vector: SHA256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")
    const challenge = await generateCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('debounces rapid multiple clicks with default 1s cooldown', () => {
    vi.useFakeTimers();
    try {
      const onClick = vi.fn();
      const onBlocked = vi.fn();
      render(<OAuthButton provider="google" onClick={onClick} onBlocked={onBlocked} />);

      const button = screen.getByRole('button', { name: /continue with google/i });
      fireEvent.click(button);
      expect(onClick).toHaveBeenCalledTimes(1);

      // Immediate second click dropped
      fireEvent.click(button);
      expect(onClick).toHaveBeenCalledTimes(1);
      expect(onBlocked).toHaveBeenCalledWith('cooldown');

      // After 1 second cooldown
      vi.advanceTimersByTime(1000);
      fireEvent.click(button);
      expect(onClick).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('allows disabling debounce when debounceSec is false or 0', () => {
    const onClick = vi.fn();
    render(<OAuthButton provider="google" debounceSec={false} onClick={onClick} />);

    const button = screen.getByRole('button', { name: /continue with google/i });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it('renders GitHub, Apple, and Microsoft buttons with dedicated icons and styling', () => {
    const { rerender } = render(<OAuthButton provider="github" variant="brand" />);
    const githubBtn = screen.getByRole('button', { name: /continue with github/i });
    expect(githubBtn).toBeInTheDocument();
    expect(githubBtn.className).toContain('bg-[#24292F]');

    rerender(<OAuthButton provider="apple" variant="brand" />);
    const appleBtn = screen.getByRole('button', { name: /continue with apple/i });
    expect(appleBtn).toBeInTheDocument();
    expect(appleBtn.className).toContain('bg-black');

    rerender(<OAuthButton provider="microsoft" variant="outline" />);
    const msBtn = screen.getByRole('button', { name: /continue with microsoft/i });
    expect(msBtn).toBeInTheDocument();
    // Microsoft icon has 4 color rects
    expect(msBtn.querySelector('rect[fill="#F25022"]')).toBeInTheDocument();
    expect(msBtn.querySelector('rect[fill="#7FBA00"]')).toBeInTheDocument();
    expect(msBtn.querySelector('rect[fill="#00A4EF"]')).toBeInTheDocument();
    expect(msBtn.querySelector('rect[fill="#FFB900"]')).toBeInTheDocument();
  });

  describe('browser-runtime safety when globalThis.process is undefined', () => {
    const drainPendingNextTicks = (proc: NodeJS.Process) =>
      new Promise<void>((resolve) => {
        proc.nextTick(resolve);
      });

    it('handles redirect rejection, normal state generation, and error catch without ReferenceError', async () => {
      const realProcess = globalThis.process;
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});

      const adapter = new MockAuthAdapter({ latencyMs: 5 });
      const signInSpy = vi.spyOn(adapter, 'signInWithOAuth');

      // Drain Vitest worker RPC withSafeTimers() nextTick callback before stubbing process
      await drainPendingNextTicks(realProcess);
      vi.stubGlobal('process', undefined);
      try {
        // 1. Redirect rejection path
        const { rerender } = render(
          <AuthProvider adapter={adapter}>
            <OAuthButtonGroup
              providers={['google']}
              debounceSec={false}
              options={{ redirectUrl: 'https://evil-attacker.example/steal' }}
              allowedOrigins={['https://trustedapp.example']}
            />
          </AuthProvider>
        );

        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
        });
        expect(signInSpy).not.toHaveBeenCalled();
        expect(errorSpy).not.toHaveBeenCalled();

        // 2. Normal state generation & PKCE path
        rerender(
          <AuthProvider adapter={adapter}>
            <OAuthButtonGroup
              providers={['google']}
              debounceSec={false}
              options={{ redirectUrl: 'https://trustedapp.example/callback' }}
              allowedOrigins={['https://trustedapp.example']}
            />
          </AuthProvider>
        );

        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
        });
        await waitFor(() => {
          expect(signInSpy).toHaveBeenCalledTimes(1);
        });
        await waitFor(() => {
          expect(screen.getByRole('button', { name: /continue with google/i })).not.toBeDisabled();
        });
        expect(signInSpy).toHaveBeenCalledWith(
          'google',
          expect.objectContaining({
            state: expect.any(String),
            codeVerifier: expect.any(String),
            codeChallenge: expect.any(String),
            codeChallengeMethod: 'S256',
          })
        );
        expect(debugSpy).not.toHaveBeenCalled();

        // 3. Error catch path when signInWithOAuth rejects: shown inline, never an unhandled rejection
        const upstreamError = new Error('OAuth provider unavailable');
        signInSpy.mockRejectedValueOnce(upstreamError);

        const capturedRejections: unknown[] = [];
        const onUnhandledRejection = (reason: unknown) => {
          capturedRejections.push(reason);
        };
        realProcess.on('unhandledRejection', onUnhandledRejection);
        try {
          await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
          });
          expect(await screen.findByRole('alert')).toHaveTextContent(/sign-in could not start/i);
          expect(capturedRejections).toHaveLength(0);
                    expect(errorSpy).not.toHaveBeenCalled();
        } finally {
          realProcess.off('unhandledRejection', onUnhandledRejection);
        }
      } finally {
        vi.unstubAllGlobals();
        errorSpy.mockRestore();
        debugSpy.mockRestore();
      }
    });

    it('silences all dev console logs when process is null, process.env is null/undefined, or NODE_ENV is production', async () => {
      const realProcess = globalThis.process;
      const scenarios: Array<{ label: string; stubbedProcess: unknown }> = [
        { label: 'process = null', stubbedProcess: null },
        { label: 'process.env = null', stubbedProcess: { env: null } },
        { label: 'process.env = undefined', stubbedProcess: { env: undefined } },
        { label: 'NODE_ENV = production', stubbedProcess: { env: { NODE_ENV: 'production' } } },
      ];

      for (const { label, stubbedProcess } of scenarios) {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
        const adapter = new MockAuthAdapter({ latencyMs: 5 });
        const signInSpy = vi.spyOn(adapter, 'signInWithOAuth');

        await drainPendingNextTicks(realProcess);
        vi.stubGlobal('process', stubbedProcess);
        try {
          const { rerender, unmount } = render(
            <AuthProvider adapter={adapter}>
              <OAuthButtonGroup
                providers={['google']}
                debounceSec={false}
                options={{ redirectUrl: 'https://evil-attacker.example/steal' }}
                allowedOrigins={['https://trustedapp.example']}
              />
            </AuthProvider>
          );

          // 1. Untrusted redirect rejection logs 0 errors
          await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
          });
          expect(errorSpy, `${label}: untrusted redirect`).not.toHaveBeenCalled();

          // 2. Successful sign-in logs 0 debug messages
          rerender(
            <AuthProvider adapter={adapter}>
              <OAuthButtonGroup
                providers={['google']}
                debounceSec={false}
                options={{ redirectUrl: 'https://trustedapp.example/callback' }}
                allowedOrigins={['https://trustedapp.example']}
              />
            </AuthProvider>
          );
          await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
          });
          await waitFor(() => {
            expect(signInSpy).toHaveBeenCalledTimes(1);
          });
          await waitFor(() => {
            expect(screen.getByRole('button', { name: /continue with google/i })).not.toBeDisabled();
          });
          expect(debugSpy, `${label}: state generation`).not.toHaveBeenCalled();

          // 3. Rejected sign-in logs 0 catch errors
          const upstreamError = new Error(`OAuth failed (${label})`);
          signInSpy.mockRejectedValueOnce(upstreamError);
          const capturedRejections: unknown[] = [];
          const onUnhandledRejection = (reason: unknown) => {
            capturedRejections.push(reason);
          };
          realProcess.on('unhandledRejection', onUnhandledRejection);
          try {
            await act(async () => {
              fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
            });
            expect(await screen.findByRole('alert')).toHaveTextContent(/sign-in could not start/i);
            expect(capturedRejections).toHaveLength(0);
                        expect(errorSpy, `${label}: catch logging`).not.toHaveBeenCalled();
          } finally {
            realProcess.off('unhandledRejection', onUnhandledRejection);
          }

          unmount();
        } finally {
          vi.unstubAllGlobals();
          errorSpy.mockRestore();
          debugSpy.mockRestore();
        }
      }
    });

    it('logs console.error in dev mode when signInWithOAuth rejects and shows the error instead of an unhandled rejection', async () => {
      const realProcess = globalThis.process;
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
      const adapter = new MockAuthAdapter({ latencyMs: 5 });
      const upstreamError = new Error('Dev-mode OAuth provider failure');
      const signInSpy = vi.spyOn(adapter, 'signInWithOAuth').mockRejectedValueOnce(upstreamError);

      await drainPendingNextTicks(realProcess);
      vi.stubGlobal('process', { env: { NODE_ENV: 'development' } });
      const capturedRejections: unknown[] = [];
      const onUnhandledRejection = (reason: unknown) => {
        capturedRejections.push(reason);
      };
      realProcess.on('unhandledRejection', onUnhandledRejection);
      try {
        render(
          <AuthProvider adapter={adapter}>
            <OAuthButtonGroup
              providers={['google']}
              debounceSec={false}
              options={{ redirectUrl: 'https://trustedapp.example/callback' }}
              allowedOrigins={['https://trustedapp.example']}
            />
          </AuthProvider>
        );

        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
        });
        expect(await screen.findByRole('alert')).toHaveTextContent(/sign-in could not start/i);
        expect(capturedRejections).toHaveLength(0);

        expect(signInSpy).toHaveBeenCalledTimes(1);
                expect(debugSpy).toHaveBeenCalledWith(
          '[OAuthButtonGroup] Generated verified state nonce for provider: google'
        );
        expect(errorSpy).toHaveBeenCalledWith(
          '[OAuthButtonGroup] OAuth sign in error:',
          upstreamError
        );
      } finally {
        realProcess.off('unhandledRejection', onUnhandledRejection);
        vi.unstubAllGlobals();
        errorSpy.mockRestore();
        debugSpy.mockRestore();
      }
    });
  });
});
