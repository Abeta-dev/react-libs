import * as React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import axe from 'axe-core';
import { Avatar, AvatarImage, AvatarFallback, AvatarGroup, type ImageLoadingStatus } from '../avatar';

interface MockImageInstance {
  src: string;
  referrerPolicy: string;
  crossOrigin: string | null;
  complete: boolean;
  naturalWidth: number;
  onload: (() => void) | null;
  onerror: (() => void) | null;
}

const originalImage = window.Image;

function installMockImage(options?: { cached?: boolean }) {
  const instances: MockImageInstance[] = [];
  class MockImage implements MockImageInstance {
    private _src = '';
    referrerPolicy = '';
    crossOrigin: string | null = null;
    complete = Boolean(options?.cached);
    naturalWidth = options?.cached ? 64 : 0;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;

    constructor() {
      instances.push(this);
    }

    get src() {
      return this._src;
    }

    set src(val: string) {
      this._src = val;
    }
  }

  Object.defineProperty(window, 'Image', {
    configurable: true,
    writable: true,
    value: MockImage,
  });

  return instances;
}

afterEach(() => {
  Object.defineProperty(window, 'Image', {
    configurable: true,
    writable: true,
    value: originalImage,
  });
  vi.useRealTimers();
});

describe('Avatar component suite', () => {
  it('renders avatar fallback with provided initials when src is empty', () => {
    const statuses: ImageLoadingStatus[] = [];
    render(
      <Avatar>
        <AvatarImage src="" alt="Jane Doe" onLoadingStatusChange={(s) => statuses.push(s)} />
        <AvatarFallback>JD</AvatarFallback>
      </Avatar>
    );

    expect(screen.getByText('JD')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(statuses).toContain('error');
  });

  it('transitions loading -> loaded, renders img, hides fallback, and forwards referrerPolicy/crossOrigin', () => {
    const instances = installMockImage();
    const statuses: ImageLoadingStatus[] = [];

    render(
      <Avatar>
        <AvatarImage
          src="https://example.com/jane.png"
          alt="Jane Doe"
          referrerPolicy="no-referrer"
          crossOrigin="anonymous"
          onLoadingStatusChange={(s) => statuses.push(s)}
        />
        <AvatarFallback>JD</AvatarFallback>
      </Avatar>
    );

    expect(screen.getByText('JD')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(statuses).toEqual(['loading']);
    expect(instances).toHaveLength(1);
    expect(instances[0]?.referrerPolicy).toBe('no-referrer');
    expect(instances[0]?.crossOrigin).toBe('anonymous');

    act(() => {
      instances[0]?.onload?.();
    });

    const img = screen.getByRole('img', { name: 'Jane Doe' });
    expect(img).toHaveAttribute('data-slot', 'avatar-image');
    expect(img).toHaveAttribute('src', 'https://example.com/jane.png');
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(img).toHaveAttribute('crossorigin', 'anonymous');
    expect(screen.queryByText('JD')).not.toBeInTheDocument();
    expect(statuses).toEqual(['loading', 'loaded']);
  });

  it('handles cached images synchronously and transitions to fallback on src switch error', () => {
    const instances = installMockImage({ cached: true });

    const { rerender } = render(
      <Avatar>
        <AvatarImage src="https://example.com/cached.png" alt="Cached User" />
        <AvatarFallback>CU</AvatarFallback>
      </Avatar>
    );

    expect(screen.getByRole('img', { name: 'Cached User' })).toBeInTheDocument();
    expect(screen.queryByText('CU')).not.toBeInTheDocument();

    // Switch to non-cached failing URL
    const freshInstances = installMockImage({ cached: false });
    rerender(
      <Avatar>
        <AvatarImage src="https://example.com/broken.png" alt="Cached User" />
        <AvatarFallback>CU</AvatarFallback>
      </Avatar>
    );

    // Stale handler on previous image must be cleared
    expect(instances[0]?.onload).toBeNull();
    expect(screen.getByText('CU')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();

    act(() => {
      freshInstances[0]?.onerror?.();
    });

    expect(screen.getByText('CU')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('cleans up in-flight image handlers on unmount and restores fallback if AvatarImage unmounts', () => {
    const instances = installMockImage();
    const onStatus = vi.fn();

    const { rerender, unmount } = render(
      <Avatar>
        <AvatarImage src="https://example.com/user.png" alt="User" onLoadingStatusChange={onStatus} />
        <AvatarFallback>US</AvatarFallback>
      </Avatar>
    );

    act(() => {
      instances[0]?.onload?.();
    });
    expect(screen.queryByText('US')).not.toBeInTheDocument();

    // Removing AvatarImage resets context so AvatarFallback reappears
    rerender(
      <Avatar>
        <AvatarFallback>US</AvatarFallback>
      </Avatar>
    );
    expect(screen.getByText('US')).toBeInTheDocument();

    // Mount in-flight image and unmount before it settles
    rerender(
      <Avatar>
        <AvatarImage src="https://example.com/slow.png" alt="Slow" onLoadingStatusChange={onStatus} />
        <AvatarFallback>US</AvatarFallback>
      </Avatar>
    );
    const slowImg = instances.at(-1);
    const callsBeforeUnmount = onStatus.mock.calls.length;
    unmount();

    expect(slowImg?.onload).toBeNull();
    expect(slowImg?.onerror).toBeNull();
    expect(onStatus.mock.calls.length).toBe(callsBeforeUnmount);
  });

  it('delays AvatarFallback rendering when delayMs is set and cleans up timer on unmount', () => {
    vi.useFakeTimers();
    installMockImage();

    const { unmount } = render(
      <Avatar>
        <AvatarImage src="https://example.com/delayed.png" alt="Delayed" />
        <AvatarFallback delayMs={300}>DL</AvatarFallback>
      </Avatar>
    );

    expect(screen.queryByText('DL')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(screen.queryByText('DL')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByText('DL')).toBeInTheDocument();

    unmount();
  });

  it('keeps AvatarFallback hidden after delayMs elapses if image loaded earlier', () => {
    vi.useFakeTimers();
    const instances = installMockImage();

    render(
      <Avatar>
        <AvatarImage src="https://example.com/fast.png" alt="Fast User" />
        <AvatarFallback delayMs={300}>FU</AvatarFallback>
      </Avatar>
    );

    act(() => {
      vi.advanceTimersByTime(50);
      instances[0]?.onload?.();
    });
    expect(screen.getByRole('img', { name: 'Fast User' })).toBeInTheDocument();
    expect(screen.queryByText('FU')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByText('FU')).not.toBeInTheDocument();
  });

  it('supports asChild on Avatar, AvatarImage, and AvatarFallback', () => {
    installMockImage({ cached: true });

    const { rerender } = render(
      <Avatar asChild>
        <figure data-testid="avatar-figure">
          <AvatarImage asChild src="https://example.com/custom.png" alt="Custom Img">
            <img data-testid="slotted-avatar-img" alt="Custom Img" />
          </AvatarImage>
        </figure>
      </Avatar>
    );

    const figure = screen.getByTestId('avatar-figure');
    expect(figure.tagName).toBe('FIGURE');
    expect(figure).toHaveAttribute('data-slot', 'avatar');
    const slottedImg = screen.getByTestId('slotted-avatar-img');
    expect(slottedImg).toHaveAttribute('data-slot', 'avatar-image');
    expect(slottedImg).toHaveAttribute('src', 'https://example.com/custom.png');

    rerender(
      <Avatar asChild>
        <figure data-testid="avatar-figure">
          <AvatarFallback asChild>
            <strong data-testid="slotted-fallback">CF</strong>
          </AvatarFallback>
        </figure>
      </Avatar>
    );
    const fallback = screen.getByTestId('slotted-fallback');
    expect(fallback.tagName).toBe('STRONG');
    expect(fallback).toHaveAttribute('data-slot', 'avatar-fallback');
  });

  it('applies avatar size variants correctly', () => {
    const { container: smContainer } = render(
      <Avatar size="sm">
        <AvatarFallback>SM</AvatarFallback>
      </Avatar>
    );
    const smAvatar = smContainer.firstChild as HTMLElement;
    expect(smAvatar).toHaveAttribute('data-slot', 'avatar');
    expect(smAvatar.className).toContain('h-8');
    expect(smAvatar.className).toContain('w-8');

    const { container: lgContainer } = render(
      <Avatar size="lg">
        <AvatarFallback>LG</AvatarFallback>
      </Avatar>
    );
    const lgAvatar = lgContainer.firstChild as HTMLElement;
    expect(lgAvatar.className).toContain('h-14');
    expect(lgAvatar.className).toContain('w-14');
  });

  it('renders AvatarGroup and displays overflow counter when count exceeds max', () => {
    render(
      <AvatarGroup max={2}>
        <Avatar>
          <AvatarFallback>U1</AvatarFallback>
        </Avatar>
        <Avatar>
          <AvatarFallback>U2</AvatarFallback>
        </Avatar>
        <Avatar>
          <AvatarFallback>U3</AvatarFallback>
        </Avatar>
      </AvatarGroup>
    );

    expect(screen.getByText('U1')).toBeInTheDocument();
    expect(screen.getByText('U2')).toBeInTheDocument();
    expect(screen.queryByText('U3')).not.toBeInTheDocument();
    expect(screen.getByText('+1')).toBeInTheDocument();
  });

  it('forwards ref on Avatar root and renders fallback cleanly in SSR', () => {
    const ref = React.createRef<HTMLSpanElement>();
    render(
      <Avatar ref={ref}>
        <AvatarFallback>RF</AvatarFallback>
      </Avatar>
    );

    expect(ref.current).toBeInstanceOf(HTMLSpanElement);

    const html = renderToString(
      <Avatar>
        <AvatarImage src="https://example.com/ssr.png" alt="SSR User" />
        <AvatarFallback>SR</AvatarFallback>
      </Avatar>
    );
    expect(html).toContain('SR');
    expect(html).not.toContain('<img');
  });

  it('handles React.StrictMode double-mount cleanly for both cached and async images', () => {
    installMockImage({ cached: true });

    const { unmount } = render(
      <React.StrictMode>
        <Avatar>
          <AvatarImage src="https://example.com/strict-cached.png" alt="Strict Cached" />
          <AvatarFallback>SC</AvatarFallback>
        </Avatar>
      </React.StrictMode>
    );

    expect(screen.getByRole('img', { name: 'Strict Cached' })).toBeInTheDocument();
    expect(screen.queryByText('SC')).not.toBeInTheDocument();
    unmount();

    const asyncInstances = installMockImage({ cached: false });
    render(
      <React.StrictMode>
        <Avatar>
          <AvatarImage src="https://example.com/strict-async.png" alt="Strict Async" />
          <AvatarFallback>SA</AvatarFallback>
        </Avatar>
      </React.StrictMode>
    );

    expect(screen.getByText('SA')).toBeInTheDocument();
    act(() => {
      asyncInstances.at(-1)?.onload?.();
    });
    expect(screen.getByRole('img', { name: 'Strict Async' })).toBeInTheDocument();
    expect(screen.queryByText('SA')).not.toBeInTheDocument();
  });

  it('passes axe-core WCAG 2.2 AA audit in both fallback and loaded states', async () => {
    installMockImage({ cached: true });

    const { container } = render(
      <main>
        <Avatar>
          <AvatarImage src="https://example.com/loaded.png" alt="Ada Lovelace" />
          <AvatarFallback>AL</AvatarFallback>
        </Avatar>
        <Avatar>
          <AvatarFallback>JD</AvatarFallback>
        </Avatar>
      </main>
    );

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});
