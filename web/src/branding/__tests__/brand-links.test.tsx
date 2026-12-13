/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, renderHook, screen } from '@testing-library/react'
import { Image, Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { NavGroup } from '@/components/layout/components/nav-group'
import { checkIsActive } from '@/components/layout/lib/url-utils'
import { SidebarProvider } from '@/components/ui/sidebar'
import { useSidebarData } from '@/hooks/use-sidebar-data'
import { useTopNavLinks } from '@/hooks/use-top-nav-links'

import {
  BOZZII_IMAGE_URL,
  ClientConfigGuideCard,
  QUICK_CONNECT_URL,
  XSEEK_AGENT_URL,
} from '../brand-links'

afterEach(() => {
  cleanup()
})

describe('brand navigation links', () => {
  it('exposes Quick Connect, Bozzii Image, and XSEEK Agent in top nav links', () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(['status'], {
      HeaderNavModules: JSON.stringify({
        home: true,
        console: true,
        pricing: { enabled: true, requireAuth: false },
        docs: true,
        about: true,
      }),
    })
    function Wrapper({ children }: { children: ReactNode }) {
      return (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      )
    }

    const { result } = renderHook(() => useTopNavLinks(), { wrapper: Wrapper })
    expect(result.current).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: 'Quick Connect',
          href: QUICK_CONNECT_URL,
          external: true,
        }),
        expect.objectContaining({
          title: 'Bozzii Image',
          href: BOZZII_IMAGE_URL,
          external: true,
        }),
        expect.objectContaining({
          title: 'XSEEK Agent',
          href: XSEEK_AGENT_URL,
          external: true,
        }),
      ])
    )
  })

  it('exposes Bozzii Image and XSEEK Agent in root sidebar chat group', () => {
    const { result } = renderHook(() => useSidebarData())
    const chatGroup = result.current.navGroups.find((g) => g.id === 'chat')
    expect(chatGroup?.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: 'Bozzii Image',
          url: BOZZII_IMAGE_URL,
          external: true,
        }),
        expect.objectContaining({
          title: 'XSEEK Agent',
          url: XSEEK_AGENT_URL,
          external: true,
        }),
      ])
    )
  })

  it('renders streamlined ClientConfigGuideCard pointing to Quick Connect guide', () => {
    render(<ClientConfigGuideCard />)

    const guideLink = screen.getByRole('link', {
      name: /Full Quick Connect Guide/,
    })
    expect(guideLink).toHaveAttribute('href', QUICK_CONNECT_URL)
    expect(guideLink).toHaveAttribute('target', '_blank')
  })

  it('renders external sidebar links as new-tab anchors and never marks them active', async () => {
    const xseekItem = {
      title: 'XSEEK Agent',
      url: XSEEK_AGENT_URL,
      external: true,
      icon: Sparkles,
    }
    const imageItem = {
      title: 'Bozzii Image',
      url: BOZZII_IMAGE_URL,
      external: true,
      icon: Image,
    }
    expect(checkIsActive('/dashboard/overview', xseekItem)).toBe(false)
    expect(checkIsActive('/dashboard/overview', imageItem)).toBe(false)

    function ExternalSidebarTest() {
      return (
        <SidebarProvider>
          <NavGroup title='Chat' items={[xseekItem, imageItem]} />
        </SidebarProvider>
      )
    }

    const router = createRouter({
      routeTree: createRootRoute({ component: ExternalSidebarTest }),
      history: createMemoryHistory({ initialEntries: ['/dashboard/overview'] }),
    })
    await router.load()
    render(<RouterProvider router={router} />)

    const xseekLink = screen.getByRole('link', { name: 'XSEEK Agent' })
    expect(xseekLink).toHaveAttribute('href', XSEEK_AGENT_URL)
    expect(xseekLink).toHaveAttribute('target', '_blank')
    expect(xseekLink).toHaveAttribute('rel', 'noopener noreferrer')

    const imageLink = screen.getByRole('link', { name: 'Bozzii Image' })
    expect(imageLink).toHaveAttribute('href', BOZZII_IMAGE_URL)
    expect(imageLink).toHaveAttribute('target', '_blank')
    expect(imageLink).toHaveAttribute('rel', 'noopener noreferrer')
  })
})
