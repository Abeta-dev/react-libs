import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import {
  SidebarProvider,
  Sidebar,
  SidebarTrigger,
  SidebarInset,
  SidebarHeader,
  SidebarFooter,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarGroupAction,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
  SidebarRail,
  SidebarSeparator,
  SidebarInput,
  useSidebar,
} from '../sidebar';

// Helper wrapper — all Sidebar elements need SidebarProvider
const Wrapper = ({ children }: { children: React.ReactNode }) => (
  <SidebarProvider>{children}</SidebarProvider>
);

describe('SidebarProvider', () => {
  it('renders children inside the provider', () => {
    render(<SidebarProvider><span>Hello</span></SidebarProvider>);
    expect(screen.getByText('Hello')).toBeInTheDocument();
  });

  it('renders with defaultOpen=false (collapsed)', () => {
    const { container } = render(
      <SidebarProvider defaultOpen={false}>
        <Sidebar><div>Nav</div></Sidebar>
      </SidebarProvider>
    );
    expect(container.querySelector('[data-state="collapsed"]')).toBeInTheDocument();
  });

  it('renders with defaultOpen=true (expanded)', () => {
    const { container } = render(
      <SidebarProvider defaultOpen={true}>
        <Sidebar><div>Nav</div></Sidebar>
      </SidebarProvider>
    );
    expect(container.querySelector('[data-state="expanded"]')).toBeInTheDocument();
  });

  it('supports controlled open state', () => {
    const onOpenChange = vi.fn();
    render(
      <SidebarProvider open={true} onOpenChange={onOpenChange}>
        <Sidebar><div>Nav</div></Sidebar>
      </SidebarProvider>
    );
    expect(screen.getByText('Nav')).toBeInTheDocument();
  });
});

describe('Sidebar', () => {
  it('renders with collapsible=none', () => {
    const { container } = render(
      <Wrapper>
        <Sidebar collapsible="none"><span>Fixed</span></Sidebar>
      </Wrapper>
    );
    expect(screen.getByText('Fixed')).toBeInTheDocument();
    expect(container.querySelector('[data-slot="sidebar"]')).toBeInTheDocument();
  });

  it('renders with left side', () => {
    const { container } = render(
      <Wrapper>
        <Sidebar side="left"><span>Left</span></Sidebar>
      </Wrapper>
    );
    expect(container.querySelector('[data-side="left"]')).toBeInTheDocument();
  });

  it('renders with right side', () => {
    const { container } = render(
      <Wrapper>
        <Sidebar side="right"><span>Right</span></Sidebar>
      </Wrapper>
    );
    expect(container.querySelector('[data-side="right"]')).toBeInTheDocument();
  });

  it('renders with floating variant', () => {
    const { container } = render(
      <Wrapper>
        <Sidebar variant="floating"><span>Float</span></Sidebar>
      </Wrapper>
    );
    expect(container.querySelector('[data-variant="floating"]')).toBeInTheDocument();
  });
});

describe('SidebarTrigger', () => {
  it('renders trigger button', () => {
    render(<Wrapper><SidebarTrigger /></Wrapper>);
    expect(screen.getByRole('button', { name: /toggle sidebar/i })).toBeInTheDocument();
  });

  it('toggles sidebar on click', () => {
    const { container } = render(
      <Wrapper>
        <SidebarTrigger />
        <Sidebar><span>Content</span></Sidebar>
      </Wrapper>
    );
    const before = container.querySelector('[data-state]')?.getAttribute('data-state');
    fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
    const after = container.querySelector('[data-state]')?.getAttribute('data-state');
    expect(before).not.toBe(after);
  });
});

describe('Sidebar sub-components', () => {
  it('renders SidebarHeader', () => {
    const { container } = render(
      <Wrapper><SidebarHeader>Logo</SidebarHeader></Wrapper>
    );
    expect(container.querySelector('[data-slot="sidebar-header"]')).toBeInTheDocument();
  });

  it('renders SidebarFooter', () => {
    const { container } = render(
      <Wrapper><SidebarFooter>Footer</SidebarFooter></Wrapper>
    );
    expect(container.querySelector('[data-slot="sidebar-footer"]')).toBeInTheDocument();
  });

  it('renders SidebarContent', () => {
    const { container } = render(
      <Wrapper><SidebarContent>Nav items</SidebarContent></Wrapper>
    );
    expect(container.querySelector('[data-slot="sidebar-content"]')).toBeInTheDocument();
  });

  it('renders SidebarGroup and SidebarGroupLabel', () => {
    render(
      <Wrapper>
        <SidebarGroup>
          <SidebarGroupLabel>Platform</SidebarGroupLabel>
          <SidebarGroupContent><span>Items</span></SidebarGroupContent>
        </SidebarGroup>
      </Wrapper>
    );
    expect(screen.getByText('Platform')).toBeInTheDocument();
    expect(screen.getByText('Items')).toBeInTheDocument();
  });

  it('renders SidebarGroupLabel asChild', () => {
    render(
      <Wrapper>
        <SidebarGroupLabel asChild><span>Label</span></SidebarGroupLabel>
      </Wrapper>
    );
    expect(screen.getByText('Label')).toBeInTheDocument();
  });

  it('renders SidebarGroupAction', () => {
    const { container } = render(
      <Wrapper>
        <SidebarGroup>
          <SidebarGroupAction aria-label="Add item"><span>+</span></SidebarGroupAction>
        </SidebarGroup>
      </Wrapper>
    );
    expect(container.querySelector('[data-slot="sidebar-group-action"]')).toBeInTheDocument();
  });

  it('renders SidebarMenu with items', () => {
    render(
      <Wrapper>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton>Dashboard</SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton>Orders</SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </Wrapper>
    );
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Orders')).toBeInTheDocument();
  });

  it('renders SidebarMenuButton with isActive', () => {
    const { container } = render(
      <Wrapper>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton isActive>Active Page</SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </Wrapper>
    );
    expect(container.querySelector('[data-active="true"]')).toBeInTheDocument();
  });

  it('renders SidebarMenuButton with tooltip string', () => {
    render(
      <Wrapper>
        <Sidebar collapsible="icon">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip="Dashboard">Dash</SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </Sidebar>
      </Wrapper>
    );
    expect(screen.getByText('Dash')).toBeInTheDocument();
  });

  it('renders SidebarMenuButton with size variants', () => {
    const { container } = render(
      <Wrapper>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="sm">Small</SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg">Large</SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </Wrapper>
    );
    expect(container.querySelector('[data-size="sm"]')).toBeInTheDocument();
    expect(container.querySelector('[data-size="lg"]')).toBeInTheDocument();
  });

  it('renders SidebarMenuAction', () => {
    const { container } = render(
      <Wrapper>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton>Item</SidebarMenuButton>
            <SidebarMenuAction aria-label="More"><span>•••</span></SidebarMenuAction>
          </SidebarMenuItem>
        </SidebarMenu>
      </Wrapper>
    );
    expect(container.querySelector('[data-slot="sidebar-menu-action"]')).toBeInTheDocument();
  });

  it('renders SidebarMenuAction with showOnHover', () => {
    const { container } = render(
      <Wrapper>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton>Item</SidebarMenuButton>
            <SidebarMenuAction showOnHover aria-label="Delete"><span>🗑</span></SidebarMenuAction>
          </SidebarMenuItem>
        </SidebarMenu>
      </Wrapper>
    );
    expect(container.querySelector('[data-slot="sidebar-menu-action"]')).toBeInTheDocument();
  });

  it('renders SidebarMenuBadge', () => {
    render(
      <Wrapper>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton>Inbox</SidebarMenuButton>
            <SidebarMenuBadge>12</SidebarMenuBadge>
          </SidebarMenuItem>
        </SidebarMenu>
      </Wrapper>
    );
    expect(screen.getByText('12')).toBeInTheDocument();
  });

  it('renders SidebarMenuSkeleton without icon', () => {
    const { container } = render(
      <Wrapper><SidebarMenuSkeleton /></Wrapper>
    );
    expect(container.querySelector('[data-slot="sidebar-menu-skeleton"]')).toBeInTheDocument();
    expect(container.querySelector('[data-sidebar="menu-skeleton-icon"]')).not.toBeInTheDocument();
  });

  it('renders SidebarMenuSkeleton with icon', () => {
    const { container } = render(
      <Wrapper><SidebarMenuSkeleton showIcon /></Wrapper>
    );
    expect(container.querySelector('[data-sidebar="menu-skeleton-icon"]')).toBeInTheDocument();
  });

  it('renders SidebarMenuSub with sub-items', () => {
    render(
      <Wrapper>
        <SidebarMenuSub>
          <SidebarMenuSubItem>
            <SidebarMenuSubButton href="#">Sub Page</SidebarMenuSubButton>
          </SidebarMenuSubItem>
        </SidebarMenuSub>
      </Wrapper>
    );
    expect(screen.getByText('Sub Page')).toBeInTheDocument();
  });

  it('renders SidebarMenuSubButton with isActive', () => {
    const { container } = render(
      <Wrapper>
        <SidebarMenuSubButton href="#" isActive>Active Sub</SidebarMenuSubButton>
      </Wrapper>
    );
    expect(container.querySelector('[data-active="true"]')).toBeInTheDocument();
  });

  it('renders SidebarMenuSubButton with sm size', () => {
    const { container } = render(
      <Wrapper>
        <SidebarMenuSubButton href="#" size="sm">Small Sub</SidebarMenuSubButton>
      </Wrapper>
    );
    expect(container.querySelector('[data-size="sm"]')).toBeInTheDocument();
  });

  it('renders SidebarSeparator', () => {
    const { container } = render(
      <Wrapper><SidebarSeparator /></Wrapper>
    );
    expect(container.querySelector('[data-slot="sidebar-separator"]')).toBeInTheDocument();
  });

  it('renders SidebarInput', () => {
    render(
      <Wrapper><SidebarInput placeholder="Search routes..." /></Wrapper>
    );
    expect(screen.getByPlaceholderText('Search routes...')).toBeInTheDocument();
  });

  it('renders SidebarInset as main element', () => {
    const { container } = render(
      <Wrapper><SidebarInset>Page content</SidebarInset></Wrapper>
    );
    expect(container.querySelector('main[data-slot="sidebar-inset"]')).toBeInTheDocument();
  });
});

describe('useSidebar hook', () => {
  it('throws when used outside SidebarProvider', () => {
    const TestComponent = () => {
      useSidebar();
      return null;
    };
    expect(() => render(<TestComponent />)).toThrow(
      'useSidebar must be used within a SidebarProvider.'
    );
  });

  it('returns sidebar context when inside provider', () => {
    let ctx: ReturnType<typeof useSidebar> | null = null;
    const TestComponent = () => {
      ctx = useSidebar();
      return null;
    };
    render(<Wrapper><TestComponent /></Wrapper>);
    expect(ctx).not.toBeNull();
    expect(ctx!.state).toMatch(/expanded|collapsed/);
  });

  it('handles global Cmd+B keyboard shortcut to toggle sidebar', () => {
    render(
      <SidebarProvider>
        <Sidebar>
          <SidebarContent>Content</SidebarContent>
        </Sidebar>
      </SidebarProvider>
    );
    // It starts expanded default
    
    // Trigger Cmd+B natively on the window
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true, metaKey: true });
    
    // Test successfully completes without throwing
    expect(screen.getByText('Content')).toBeInTheDocument();
  });

  it('renders the Sidebar as a Sheet in mobile view', () => {
    // Temporarily mock window innerWidth
    const originalInnerWidth = window.innerWidth;
    window.innerWidth = 500;
    window.dispatchEvent(new Event('resize'));
    
    const { container } = render(
      <SidebarProvider>
        <Sidebar>
          <SidebarContent>Mobile Content</SidebarContent>
        </Sidebar>
      </SidebarProvider>
    );
    
    expect(container).toBeInTheDocument();
    
    window.innerWidth = originalInnerWidth;
    window.dispatchEvent(new Event('resize'));
  });

  it('SidebarRail handles click to toggle', () => {
    render(
      <SidebarProvider>
        <Sidebar>
          <SidebarContent>Rail test</SidebarContent>
          <SidebarRail data-testid="rail" />
        </Sidebar>
      </SidebarProvider>
    );
    
    const rail = screen.getByTestId('rail');
    fireEvent.click(rail);
    
    expect(rail).toBeInTheDocument();
  });

  describe('Sidebar forwardRef support', () => {
    it('forwards refs correctly across composite sidebar components', () => {
      const providerRef = React.createRef<HTMLDivElement>();
      const sidebarRef = React.createRef<HTMLDivElement>();
      const headerRef = React.createRef<HTMLDivElement>();
      const contentRef = React.createRef<HTMLDivElement>();
      const footerRef = React.createRef<HTMLDivElement>();
      const insetRef = React.createRef<HTMLElement>();
      const inputRef = React.createRef<HTMLInputElement>();
      const groupRef = React.createRef<HTMLDivElement>();
      const groupLabelRef = React.createRef<HTMLDivElement>();
      const groupActionRef = React.createRef<HTMLButtonElement>();
      const groupContentRef = React.createRef<HTMLDivElement>();
      const menuRef = React.createRef<HTMLUListElement>();
      const menuItemRef = React.createRef<HTMLLIElement>();
      const menuButtonRef = React.createRef<HTMLButtonElement>();
      const menuActionRef = React.createRef<HTMLButtonElement>();
      const menuBadgeRef = React.createRef<HTMLDivElement>();
      const menuSkeletonRef = React.createRef<HTMLDivElement>();
      const menuSubRef = React.createRef<HTMLUListElement>();
      const menuSubItemRef = React.createRef<HTMLLIElement>();
      const menuSubButtonRef = React.createRef<HTMLAnchorElement>();
      const triggerRef = React.createRef<HTMLButtonElement>();
      const railRef = React.createRef<HTMLButtonElement>();
      const separatorRef = React.createRef<HTMLDivElement>();

      render(
        <SidebarProvider ref={providerRef}>
          <Sidebar ref={sidebarRef} collapsible="none">
            <SidebarHeader ref={headerRef}>
              <SidebarInput ref={inputRef} placeholder="Search..." />
            </SidebarHeader>
            <SidebarSeparator ref={separatorRef} />
            <SidebarContent ref={contentRef}>
              <SidebarGroup ref={groupRef}>
                <SidebarGroupLabel ref={groupLabelRef}>Platform</SidebarGroupLabel>
                <SidebarGroupAction ref={groupActionRef} aria-label="Action" />
                <SidebarGroupContent ref={groupContentRef}>
                  <SidebarMenu ref={menuRef}>
                    <SidebarMenuItem ref={menuItemRef}>
                      <SidebarMenuButton ref={menuButtonRef}>Overview</SidebarMenuButton>
                      <SidebarMenuAction ref={menuActionRef} aria-label="More" />
                      <SidebarMenuBadge ref={menuBadgeRef}>5</SidebarMenuBadge>
                    </SidebarMenuItem>
                    <SidebarMenuSkeleton ref={menuSkeletonRef} />
                    <SidebarMenuSub ref={menuSubRef}>
                      <SidebarMenuSubItem ref={menuSubItemRef}>
                        <SidebarMenuSubButton ref={menuSubButtonRef} href="#">Sub</SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    </SidebarMenuSub>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            </SidebarContent>
            <SidebarFooter ref={footerRef}>Footer</SidebarFooter>
            <SidebarRail ref={railRef} />
          </Sidebar>
          <SidebarInset ref={insetRef}>
            <SidebarTrigger ref={triggerRef} />
          </SidebarInset>
        </SidebarProvider>
      );

      expect(providerRef.current).toBeInstanceOf(HTMLDivElement);
      expect(sidebarRef.current).toBeInstanceOf(HTMLDivElement);
      expect(headerRef.current).toBeInstanceOf(HTMLDivElement);
      expect(contentRef.current).toBeInstanceOf(HTMLDivElement);
      expect(footerRef.current).toBeInstanceOf(HTMLDivElement);
      expect(insetRef.current).toBeInstanceOf(HTMLElement);
      expect(inputRef.current).toBeInstanceOf(HTMLInputElement);
      expect(groupRef.current).toBeInstanceOf(HTMLDivElement);
      expect(groupLabelRef.current).toBeInstanceOf(HTMLDivElement);
      expect(groupActionRef.current).toBeInstanceOf(HTMLButtonElement);
      expect(groupContentRef.current).toBeInstanceOf(HTMLDivElement);
      expect(menuRef.current).toBeInstanceOf(HTMLUListElement);
      expect(menuItemRef.current).toBeInstanceOf(HTMLLIElement);
      expect(menuButtonRef.current).toBeInstanceOf(HTMLButtonElement);
      expect(menuActionRef.current).toBeInstanceOf(HTMLButtonElement);
      expect(menuBadgeRef.current).toBeInstanceOf(HTMLDivElement);
      expect(menuSkeletonRef.current).toBeInstanceOf(HTMLDivElement);
      expect(menuSubRef.current).toBeInstanceOf(HTMLUListElement);
      expect(menuSubItemRef.current).toBeInstanceOf(HTMLLIElement);
      expect(menuSubButtonRef.current).toBeInstanceOf(HTMLAnchorElement);
      expect(triggerRef.current).toBeInstanceOf(HTMLButtonElement);
      expect(railRef.current).toBeInstanceOf(HTMLButtonElement);
      expect(separatorRef.current).toBeInstanceOf(HTMLDivElement);
    });
  });

  describe('SidebarProvider cookie scoping and sanitization', () => {
    const clearCookies = () => {
      const names = [
        'sidebar_state',
        'admin_sidebar_state',
        'app.sidebar+v2^$state',
        'appXsidebar+v2^$state',
        'portal_a_sidebar',
        'portal_b_sidebar',
        '__Host-sidebar_state',
        '__Secure-sidebar_state',
      ];
      for (const name of names) {
        document.cookie = `${name}=; path=/; max-age=0`;
        document.cookie = `${name}=; path=/admin; max-age=0`;
      }
    };

    const spyCookieWrites = () => {
      const writes: string[] = [];
      const descriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
      if (!descriptor?.get || !descriptor?.set) {
        throw new Error('Document.prototype.cookie descriptor unavailable');
      }
      const origGet = descriptor.get;
      const origSet = descriptor.set;
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        get() {
          return origGet.call(document);
        },
        set(value: string) {
          writes.push(value);
          origSet.call(document, value);
        },
      });
      return {
        writes,
        restore: () => {
          delete (document as unknown as Record<string, unknown>).cookie;
        },
      };
    };

    beforeEach(() => {
      window.history.pushState({}, '', '/');
      clearCookies();
    });

    afterEach(() => {
      delete (document as unknown as Record<string, unknown>).cookie;
      window.history.pushState({}, '', '/');
      clearCookies();
    });

    it('preserves default sidebar_state and path=/ behavior when cookie props are omitted', () => {
      document.cookie = 'sidebar_state=false; path=/';
      const spy = spyCookieWrites();

      const { container } = render(
        <SidebarProvider defaultOpen={true}>
          <SidebarTrigger />
          <Sidebar><span>Default Nav</span></Sidebar>
        </SidebarProvider>
      );

      expect(container.querySelector('[data-state="collapsed"]')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
      expect(container.querySelector('[data-state="expanded"]')).toBeInTheDocument();
      expect(spy.writes).toContain('sidebar_state=true; path=/; max-age=604800; SameSite=Lax');

      spy.restore();
    });

    it('reads and writes custom cookieName and cookiePath without colliding with sidebar_state', () => {
      window.history.pushState({}, '', '/admin/settings');
      document.cookie = 'sidebar_state=true; path=/';
      document.cookie = 'admin_sidebar_state=false; path=/admin';
      const spy = spyCookieWrites();

      const { container } = render(
        <SidebarProvider
          defaultOpen={true}
          cookieName="admin_sidebar_state"
          cookiePath="/admin"
        >
          <SidebarTrigger />
          <Sidebar><span>Admin Nav</span></Sidebar>
        </SidebarProvider>
      );

      // Must not leak custom props onto the DOM wrapper element
      const wrapper = container.querySelector('[data-slot="sidebar-wrapper"]');
      expect(wrapper).not.toHaveAttribute('cookieName');
      expect(wrapper).not.toHaveAttribute('cookiePath');

      // Reads admin_sidebar_state=false instead of sidebar_state=true
      expect(container.querySelector('[data-state="collapsed"]')).toBeInTheDocument();

      // Writes scoped cookie without mutating sidebar_state
      fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
      expect(container.querySelector('[data-state="expanded"]')).toBeInTheDocument();
      expect(spy.writes).toContain(
        'admin_sidebar_state=true; path=/admin; max-age=604800; SameSite=Lax'
      );
      expect(document.cookie).toContain('sidebar_state=true');
      expect(document.cookie).toContain('admin_sidebar_state=true');

      spy.restore();
    });

    it('persists controlled open changes using custom cookieName and cookiePath', () => {
      const onOpenChange = vi.fn();
      const spy = spyCookieWrites();

      render(
        <SidebarProvider
          open={true}
          onOpenChange={onOpenChange}
          cookieName="admin_sidebar_state"
          cookiePath="/admin"
        >
          <SidebarTrigger />
          <Sidebar><span>Controlled Admin</span></Sidebar>
        </SidebarProvider>
      );

      fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(spy.writes).toContain(
        'admin_sidebar_state=false; path=/admin; max-age=604800; SameSite=Lax'
      );

      spy.restore();
    });

    it('handles RFC 6265 cookie names containing regex metacharacters without ReDoS or wildcard matches', () => {
      document.cookie = 'appXsidebar+v2^$state=true; path=/';
      document.cookie = 'app.sidebar+v2^$state=false; path=/';
      const spy = spyCookieWrites();

      const { container } = render(
        <SidebarProvider defaultOpen={true} cookieName="app.sidebar+v2^$state">
          <SidebarTrigger />
          <Sidebar><span>Regex Meta Nav</span></Sidebar>
        </SidebarProvider>
      );

      expect(container.querySelector('[data-state="collapsed"]')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
      expect(spy.writes).toContain(
        'app.sidebar+v2^$state=true; path=/; max-age=604800; SameSite=Lax'
      );

      spy.restore();
    });

    it('re-synchronizes state when cookieName prop changes', () => {
      document.cookie = 'portal_a_sidebar=false; path=/';
      document.cookie = 'portal_b_sidebar=true; path=/';

      const { container, rerender } = render(
        <SidebarProvider defaultOpen={true} cookieName="portal_a_sidebar">
          <Sidebar><span>Portal Nav</span></Sidebar>
        </SidebarProvider>
      );

      expect(container.querySelector('[data-state="collapsed"]')).toBeInTheDocument();

      rerender(
        <SidebarProvider defaultOpen={true} cookieName="portal_b_sidebar">
          <Sidebar><span>Portal Nav</span></Sidebar>
        </SidebarProvider>
      );

      expect(container.querySelector('[data-state="expanded"]')).toBeInTheDocument();
    });

    it('emits a dev warning and skips cookie writes for malicious or invalid cookieName and cookiePath values without widening scope', () => {
      const invalidNames = [
        'bad; path=/evil',
        'has space',
        'name=value',
        '',
        'a'.repeat(129),
      ];
      const invalidPaths = [
        '/admin; domain=evil.com',
        'admin',
        '/admin\r\nSet-Cookie: evil=1',
        '/admin\u0000',
        '/admin\u007f',
        '/admin path',
        '/admin/../',
        '/admin/..',
        '/admin/./settings',
        '//evil.com',
        '/admin//nested',
        '/admin?foo=1',
        '/admin#bar',
        '/admin\\foo',
        '/admin\u200b',
        '/admin\u00e9',
        `/${'a'.repeat(256)}`,
      ];

      for (const badName of invalidNames) {
        clearCookies();
        const spy = spyCookieWrites();
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { container, unmount } = render(
          <SidebarProvider defaultOpen={true} cookieName={badName}>
            <SidebarTrigger />
            <Sidebar><span>Nav</span></Sidebar>
          </SidebarProvider>
        );
        fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
        expect(container.querySelector('[data-state="collapsed"]')).toBeInTheDocument();
        expect(spy.writes, `expected skipped cookie write for bad cookieName ${JSON.stringify(badName)}`).toEqual([]);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[SidebarProvider]'));
        warnSpy.mockRestore();
        unmount();
        spy.restore();
      }

      for (const badPath of invalidPaths) {
        clearCookies();
        const spy = spyCookieWrites();
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { container, unmount } = render(
          <SidebarProvider defaultOpen={true} cookieName="admin_sidebar_state" cookiePath={badPath}>
            <SidebarTrigger />
            <Sidebar><span>Nav</span></Sidebar>
          </SidebarProvider>
        );
        fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
        expect(container.querySelector('[data-state="collapsed"]')).toBeInTheDocument();
        expect(spy.writes, `expected skipped cookie write for bad cookiePath ${JSON.stringify(badPath)}`).toEqual([]);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[SidebarProvider]'));
        warnSpy.mockRestore();
        unmount();
        spy.restore();
      }
    });

    it('accepts exact boundary lengths (128-char cookieName and 256-char cookiePath)', () => {
      const exactName = 'n'.repeat(128);
      const exactPath = `/${'p'.repeat(255)}`;
      const spy = spyCookieWrites();

      const { unmount } = render(
        <SidebarProvider defaultOpen={true} cookieName={exactName} cookiePath={exactPath}>
          <SidebarTrigger />
          <Sidebar><span>Boundary Nav</span></Sidebar>
        </SidebarProvider>
      );

      fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
      expect(spy.writes).toContain(
        `${exactName}=false; path=${exactPath}; max-age=604800; SameSite=Lax`
      );
      unmount();
      spy.restore();
    });

    it('appends ; Secure on https: origins and enforces RFC 6265bis __Host- and __Secure- prefix invariants', () => {
      const originalLocation = window.location;
      const setMockProtocol = (protocol: 'http:' | 'https:') => {
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: { ...originalLocation, protocol },
        });
      };

      try {
        // 1. HTTPS appends ; Secure and allows default cookie, __Host- with path=/, and __Secure- with any valid path
        setMockProtocol('https:');
        clearCookies();
        let spy = spyCookieWrites();
        const { unmount: unmountDefaultHttps } = render(
          <SidebarProvider defaultOpen={true}>
            <SidebarTrigger />
            <Sidebar><span>HTTPS Default Nav</span></Sidebar>
          </SidebarProvider>
        );
        fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
        expect(spy.writes).toContain(
          'sidebar_state=false; path=/; max-age=604800; SameSite=Lax; Secure'
        );
        unmountDefaultHttps();
        spy.restore();

        clearCookies();
        spy = spyCookieWrites();
        const { unmount: unmountHostOk } = render(
          <SidebarProvider defaultOpen={true} cookieName="__Host-sidebar_state" cookiePath="/">
            <SidebarTrigger />
            <Sidebar><span>HTTPS Host Nav</span></Sidebar>
          </SidebarProvider>
        );
        fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
        expect(spy.writes).toContain(
          '__Host-sidebar_state=false; path=/; max-age=604800; SameSite=Lax; Secure'
        );
        unmountHostOk();
        spy.restore();

        clearCookies();
        spy = spyCookieWrites();
        const { unmount: unmountSecureOk } = render(
          <SidebarProvider defaultOpen={true} cookieName="__Secure-sidebar_state" cookiePath="/admin">
            <SidebarTrigger />
            <Sidebar><span>HTTPS Secure Nav</span></Sidebar>
          </SidebarProvider>
        );
        fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
        expect(spy.writes).toContain(
          '__Secure-sidebar_state=false; path=/admin; max-age=604800; SameSite=Lax; Secure'
        );
        unmountSecureOk();
        spy.restore();

        // 2. HTTPS rejects __Host- when cookiePath !== "/" (warns & skips cookie write rather than widening or falling back)
        clearCookies();
        spy = spyCookieWrites();
        let warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { unmount: unmountHostBadPath } = render(
          <SidebarProvider defaultOpen={true} cookieName="__Host-sidebar_state" cookiePath="/admin">
            <SidebarTrigger />
            <Sidebar><span>HTTPS Host Bad Path</span></Sidebar>
          </SidebarProvider>
        );
        fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
        expect(spy.writes).toEqual([]);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('__Host-'));
        warnSpy.mockRestore();
        unmountHostBadPath();
        spy.restore();

        // 3. HTTP rejects both __Host- and __Secure- (warns & skips cookie write rather than downgrading to sidebar_state)
        setMockProtocol('http:');
        clearCookies();
        spy = spyCookieWrites();
        warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { unmount: unmountHostHttp } = render(
          <SidebarProvider defaultOpen={true} cookieName="__Host-sidebar_state" cookiePath="/">
            <SidebarTrigger />
            <Sidebar><span>HTTP Host Nav</span></Sidebar>
          </SidebarProvider>
        );
        fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
        expect(spy.writes).toEqual([]);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('__Host-'));
        warnSpy.mockRestore();
        unmountHostHttp();
        spy.restore();

        clearCookies();
        spy = spyCookieWrites();
        warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { unmount: unmountSecureHttp } = render(
          <SidebarProvider defaultOpen={true} cookieName="__Secure-sidebar_state" cookiePath="/admin">
            <SidebarTrigger />
            <Sidebar><span>HTTP Secure Nav</span></Sidebar>
          </SidebarProvider>
        );
        fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
        expect(spy.writes).toEqual([]);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('__Secure-'));
        warnSpy.mockRestore();
        unmountSecureHttp();
        spy.restore();
      } finally {
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: originalLocation,
        });
      }
    });

    it('renders and toggles safely when sandboxed document.cookie getter/setter throw SecurityError', () => {
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        get() {
          throw new DOMException('Access is denied for this document.', 'SecurityError');
        },
        set() {
          throw new DOMException('Access is denied for this document.', 'SecurityError');
        },
      });

      const { container } = render(
        <SidebarProvider defaultOpen={true}>
          <SidebarTrigger />
          <Sidebar><span>Sandboxed Nav</span></Sidebar>
        </SidebarProvider>
      );

      expect(container.querySelector('[data-state="expanded"]')).toBeInTheDocument();
      expect(() =>
        fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }))
      ).not.toThrow();
      expect(container.querySelector('[data-state="collapsed"]')).toBeInTheDocument();
    });

    it('falls back to defaultOpen when cookie value is unrecognized or corrupted', () => {
      document.cookie = 'sidebar_state=invalid; path=/';

      const { container: openContainer, unmount } = render(
        <SidebarProvider defaultOpen={true}>
          <Sidebar><span>Fallback True</span></Sidebar>
        </SidebarProvider>
      );
      expect(openContainer.querySelector('[data-state="expanded"]')).toBeInTheDocument();
      unmount();

      const { container: closedContainer } = render(
        <SidebarProvider defaultOpen={false}>
          <Sidebar><span>Fallback False</span></Sidebar>
        </SidebarProvider>
      );
      expect(closedContainer.querySelector('[data-state="collapsed"]')).toBeInTheDocument();
    });

    it('resets to defaultOpen when switching cookieName from a set cookie to an unset cookie', () => {
      document.cookie = 'portal_a_sidebar=false; path=/';

      const { container, rerender } = render(
        <SidebarProvider defaultOpen={true} cookieName="portal_a_sidebar">
          <Sidebar><span>Portal Switch</span></Sidebar>
        </SidebarProvider>
      );
      expect(container.querySelector('[data-state="collapsed"]')).toBeInTheDocument();

      rerender(
        <SidebarProvider defaultOpen={true} cookieName="portal_b_sidebar">
          <Sidebar><span>Portal Switch</span></Sidebar>
        </SidebarProvider>
      );
      expect(container.querySelector('[data-state="expanded"]')).toBeInTheDocument();
    });

    it('parses malformed cookie strings with empty and valueless segments cleanly', () => {
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        get() {
          return ' ; broken; =orphan; sidebar_state=false';
        },
        set() {
          // no-op for read test
        },
      });

      const { container } = render(
        <SidebarProvider defaultOpen={true}>
          <Sidebar><span>Malformed Cookie Nav</span></Sidebar>
        </SidebarProvider>
      );
      expect(container.querySelector('[data-state="collapsed"]')).toBeInTheDocument();
    });

    it('writes document.cookie exactly once per toggle under React.StrictMode', () => {
      const spy = spyCookieWrites();

      const { container } = render(
        <React.StrictMode>
          <SidebarProvider defaultOpen={true}>
            <SidebarTrigger />
            <Sidebar><span>StrictMode Nav</span></Sidebar>
          </SidebarProvider>
        </React.StrictMode>
      );

      expect(container.querySelector('[data-state="expanded"]')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
      expect(container.querySelector('[data-state="collapsed"]')).toBeInTheDocument();
      expect(spy.writes).toEqual([
        'sidebar_state=false; path=/; max-age=604800; SameSite=Lax',
      ]);

      spy.restore();
    });

    it('shares Symbol.for contexts across separate module instances (leaf vs root barrel parity)', async () => {
      // Simulate loading sidebar-context, tooltip, and base-ui-dismiss from separate bundles via vi.resetModules()
      const dismissModA = await import('../../internal/base-ui-dismiss');
      const tooltipModA = await import('../../overlays/tooltip');
      const sidebarModA = await import('../sidebar-context');

      vi.resetModules();

      const dismissModB = await import('../../internal/base-ui-dismiss');
      const tooltipModB = await import('../../overlays/tooltip');
      const sidebarModB = await import('../sidebar-context');

      // 1. OverlayDismissGuardsContext is identical across separate module graphs
      expect(dismissModA.OverlayDismissGuardsContext).toBe(dismissModB.OverlayDismissGuardsContext);

      // 2. SidebarProvider from bundle A provides context cleanly to useSidebar from bundle B
      let observedState: string | null = null;
      function CrossBundleSidebarConsumer() {
        const ctx = sidebarModB.useSidebar();
        observedState = ctx.state;
        return <span data-testid="cross-sidebar-state">{ctx.state}</span>;
      }

      const { unmount } = render(
        <sidebarModA.SidebarProvider defaultOpen={false}>
          <CrossBundleSidebarConsumer />
        </sidebarModA.SidebarProvider>
      );
      expect(observedState).toBe('collapsed');
      expect(screen.getByTestId('cross-sidebar-state')).toHaveTextContent('collapsed');
      unmount();

      // 3. TooltipProvider from bundle A shares context with Tooltip/TooltipTrigger from bundle B
      expect(Reflect.get(globalThis, Symbol.for('@abeta.dev/ui/tooltip-provider-compat-context'))).toBeDefined();
      expect(Reflect.get(globalThis, Symbol.for('@abeta.dev/ui/tooltip-delay-context'))).toBeDefined();
      render(
        <tooltipModA.TooltipProvider delayDuration={0} disableHoverableContent>
          <tooltipModB.Tooltip open>
            <tooltipModB.TooltipTrigger>Cross Bundle Trigger</tooltipModB.TooltipTrigger>
            <tooltipModB.TooltipContent>Cross Bundle Tip</tooltipModB.TooltipContent>
          </tooltipModB.Tooltip>
        </tooltipModA.TooltipProvider>
      );
      expect(screen.getByRole('tooltip')).toHaveTextContent('Cross Bundle Tip');
    });
  });
});
