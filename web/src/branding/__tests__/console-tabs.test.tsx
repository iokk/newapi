import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import { BrandDashboardTabs } from '../dashboard-tabs'
import { BrandUsageLogsTabs } from '../usage-logs-tabs'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useRouter: () => ({ navigate: navigateMock }),
  }
})

function renderWithStatus(
  ui: ReactNode,
  sidebarModulesAdmin: Record<string, Record<string, boolean>> | '' = ''
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  client.setQueryData(['status'], {
    SidebarModulesAdmin:
      typeof sidebarModulesAdmin === 'string'
        ? sidebarModulesAdmin
        : JSON.stringify(sidebarModulesAdmin),
  })
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>
  )
}

describe('BrandDashboardTabs', () => {
  afterEach(() => {
    cleanup()
    navigateMock.mockReset()
    useAuthStore.getState().auth.reset()
  })

  it('renders Overview, Dashboard, and Flow for standard users and navigates on click', async () => {
    useAuthStore.getState().auth.setUser({
      id: 1,
      username: 'member',
      role: ROLE.USER,
    })

    renderWithStatus(<BrandDashboardTabs activeSection='overview' />)

    const overviewTab = screen.getByRole('tab', { name: 'Overview' })
    const dashboardTab = screen.getByRole('tab', {
      name: 'Model Call Analytics',
    })
    const flowTab = screen.getByRole('tab', { name: 'Flow' })

    expect(overviewTab).toHaveAttribute('aria-selected', 'true')
    expect(dashboardTab).toHaveAttribute('aria-selected', 'false')
    expect(flowTab).toHaveAttribute('aria-selected', 'false')
    expect(
      screen.queryByRole('tab', { name: 'User Analytics' })
    ).not.toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(dashboardTab)
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/dashboard/$section',
      params: { section: 'models' },
    })

    await user.click(flowTab)
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/dashboard/$section',
      params: { section: 'flow' },
    })
  })

  it('includes the Users tab for admin users', async () => {
    useAuthStore.getState().auth.setUser({
      id: 2,
      username: 'admin',
      role: ROLE.ADMIN,
    })

    renderWithStatus(<BrandDashboardTabs activeSection='models' />)

    const usersTab = screen.getByRole('tab', { name: 'User Analytics' })
    expect(usersTab).toBeVisible()
    expect(
      screen.getByRole('tab', { name: 'Model Call Analytics' })
    ).toHaveAttribute('aria-selected', 'true')

    await userEvent.click(usersTab)
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/dashboard/$section',
      params: { section: 'users' },
    })
  })

  it('returns null when dashboard detail module is disabled by sidebar config', () => {
    useAuthStore.getState().auth.setUser({
      id: 3,
      username: 'member',
      role: ROLE.USER,
    })

    const { container } = renderWithStatus(
      <BrandDashboardTabs activeSection='overview' />,
      {
        console: { enabled: true, detail: false },
      }
    )

    expect(container).toBeEmptyDOMElement()
  })
})

describe('BrandUsageLogsTabs', () => {
  afterEach(() => {
    cleanup()
    navigateMock.mockReset()
    useAuthStore.getState().auth.reset()
  })

  it('renders all 3 top-level log tabs with active state and navigates between them', async () => {
    renderWithStatus(<BrandUsageLogsTabs activeTab='common' />)

    const commonTab = screen.getByRole('tab', { name: 'Usage Logs' })
    const taskTab = screen.getByRole('tab', { name: 'Task Logs' })
    const auditTab = screen.getByRole('tab', { name: 'Audit Logs' })

    expect(commonTab).toHaveAttribute('aria-selected', 'true')
    expect(taskTab).toHaveAttribute('aria-selected', 'false')
    expect(auditTab).toHaveAttribute('aria-selected', 'false')

    const user = userEvent.setup()
    await user.click(taskTab)
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/usage-logs/$section',
      params: { section: 'task' },
    })

    await user.click(auditTab)
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/usage-logs/audit',
    })
  })

  it('navigates back to common logs from audit tab', async () => {
    renderWithStatus(<BrandUsageLogsTabs activeTab='audit' />)

    expect(screen.getByRole('tab', { name: 'Audit Logs' })).toHaveAttribute(
      'aria-selected',
      'true'
    )

    await userEvent.click(screen.getByRole('tab', { name: 'Usage Logs' }))
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/usage-logs/$section',
      params: { section: 'common' },
    })
  })

  it('keeps Task Logs visible when only drawing logs (midjourney) are enabled', () => {
    renderWithStatus(<BrandUsageLogsTabs activeTab='task' />, {
      console: {
        enabled: true,
        log: true,
        task: false,
        midjourney: true,
        audit: true,
      },
    })

    expect(screen.getByRole('tab', { name: 'Task Logs' })).toBeVisible()
  })

  it('hides Task Logs when both drawing and task modules are disabled', () => {
    renderWithStatus(<BrandUsageLogsTabs activeTab='common' />, {
      console: {
        enabled: true,
        log: true,
        task: false,
        midjourney: false,
        audit: true,
      },
    })

    expect(screen.getByRole('tab', { name: 'Usage Logs' })).toBeVisible()
    expect(screen.getByRole('tab', { name: 'Audit Logs' })).toBeVisible()
    expect(
      screen.queryByRole('tab', { name: 'Task Logs' })
    ).not.toBeInTheDocument()
  })

  it('returns null when only one log tab remains visible', () => {
    const { container } = renderWithStatus(
      <BrandUsageLogsTabs activeTab='common' />,
      {
        console: {
          enabled: true,
          log: true,
          task: false,
          midjourney: false,
          audit: false,
        },
      }
    )

    expect(container).toBeEmptyDOMElement()
  })
})
