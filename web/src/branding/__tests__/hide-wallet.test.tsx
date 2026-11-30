import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import {
  useIsSidebarModuleVisible,
  useSidebarConfig,
} from '@/hooks/use-sidebar-config'
import {
  transformFormDataToPayload,
  transformUserToFormDefaults,
} from '@/features/users/lib/user-form'
import type { User } from '@/features/users/types'
import { useAuthStore } from '@/stores/auth-store'

function createWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  client.setQueryData(['status'], { SidebarModulesAdmin: '' })
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}

describe('per-user hide_wallet visibility and form mapping', () => {
  afterEach(() => {
    useAuthStore.getState().auth.reset()
  })

  it('hides /wallet in sidebar and visibility helper when permissions.hide_wallet is true', () => {
    useAuthStore.getState().auth.setUser({
      id: 42,
      username: 'xseek-client',
      role: 1,
      permissions: {
        sidebar_settings: true,
        hide_wallet: true,
      },
    })

    const wrapper = createWrapper()
    const { result: visibleResult } = renderHook(
      () => useIsSidebarModuleVisible('/wallet'),
      { wrapper }
    )
    expect(visibleResult.current).toBe(false)

    const { result: navResult } = renderHook(
      () =>
        useSidebarConfig([
          {
            id: 'personal',
            title: 'Personal',
            items: [
              { title: 'Wallet', url: '/wallet' },
              { title: 'Logs', url: '/logs' },
            ],
          },
        ]),
      { wrapper }
    )
    expect(navResult.current).toHaveLength(1)
    expect(navResult.current[0].items.map((item) => item.url)).toEqual([
      '/logs',
    ])
  })

  it('keeps /wallet visible by default when hide_wallet is false or omitted', () => {
    useAuthStore.getState().auth.setUser({
      id: 43,
      username: 'normal-user',
      role: 1,
      permissions: {
        sidebar_settings: true,
        hide_wallet: false,
      },
    })

    const wrapper = createWrapper()
    const { result } = renderHook(() => useIsSidebarModuleVisible('/wallet'), {
      wrapper,
    })
    expect(result.current).toBe(true)
  })

  it('round-trips hide_wallet in admin user form helpers', () => {
    const user: User = {
      id: 7,
      username: 'managed',
      display_name: 'Managed Client',
      quota: 0,
      used_quota: 0,
      request_count: 0,
      group: 'XSEEK官方',
      status: 1,
      role: 1,
      hide_wallet: true,
    }
    const defaults = transformUserToFormDefaults(user)
    expect(defaults.hide_wallet).toBe(true)

    const updatePayload = transformFormDataToPayload(defaults, user.id)
    expect(updatePayload.hide_wallet).toBe(true)

    const createPayload = transformFormDataToPayload({
      ...defaults,
      hide_wallet: false,
    })
    expect(createPayload.hide_wallet).toBe(false)
  })
})
