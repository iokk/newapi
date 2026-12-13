/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Command, CommandList } from '@/components/ui/command'
import { getUserModels } from '@/lib/api'
import { copyToClipboard } from '@/lib/copy-to-clipboard'
import { STATUS_QUERY_KEY } from '@/lib/status-query'

import { BrandClientConfigExtra } from '../client-config-extra'
import { BrandCommandMenuExtensions } from '../command-menu-extensions'

vi.mock('@/lib/copy-to-clipboard', () => ({
  copyToClipboard: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...actual,
    getUserModels: vi.fn(),
  }
})

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

beforeEach(() => {
  vi.mocked(copyToClipboard).mockResolvedValue(true)
  vi.mocked(getUserModels).mockResolvedValue({ success: true, data: [] })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('BrandClientConfigExtra', () => {
  it('renders Cursor 3-step setup with /v1 Base URL, placeholder key, /keys link, and switches to Cherry Studio', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    queryClient.setQueryData(STATUS_QUERY_KEY, {
      api_info_enabled: true,
      api_info: [{ url: 'https://api.bozzii.com/' }],
    })

    render(
      <QueryClientProvider client={queryClient}>
        <BrandClientConfigExtra tokenId={0} />
      </QueryClientProvider>
    )

    expect(screen.getByText('https://api.bozzii.com/v1')).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Copy OpenAI Base URL: https://api.bozzii.com/v1',
      })
    ).toBeInTheDocument()
    expect(screen.getByText('sk-your-api-key')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: /Manage API Keys/ })
    ).toHaveAttribute('href', '/keys')
    expect(screen.getByText(/Override OpenAI Base URL/)).toBeInTheDocument()

    // Flagship fallback models
    expect(
      screen.getByRole('button', {
        name: 'Copy model ID: deepseek-v4.1-flash',
      })
    ).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(
      screen.getByRole('button', { name: 'Cherry Studio / Universal' })
    )
    expect(screen.getByText(/Add OpenAI-compatible provider/)).toBeInTheDocument()
    expect(screen.getByText('https://api.bozzii.com/v1')).toBeInTheDocument()
  })

  it('reuses selected API key and available user models when present', async () => {
    vi.mocked(getUserModels).mockResolvedValue({
      success: true,
      data: ['gpt-5.4', 'claude-opus-5-5', 'custom-model-1', 'custom-model-2'],
    })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    queryClient.setQueryData(STATUS_QUERY_KEY, {
      api_info_enabled: false,
      server_address: 'https://gateway.bozzii.com/v1',
    })
    queryClient.setQueryData(['client-link', 'api-keys'], [
      {
        id: 42,
        name: 'Cursor Key',
        key: 'sk-bozzii****42',
        status: 1,
        expired_time: -1,
      },
    ])

    render(
      <QueryClientProvider client={queryClient}>
        <BrandClientConfigExtra tokenId={42} />
      </QueryClientProvider>
    )

    expect(
      screen.getByText('https://gateway.bozzii.com/v1')
    ).toBeInTheDocument()
    expect(screen.getByText('Cursor Key')).toBeInTheDocument()
    expect(screen.getByText('sk-bozzii****42')).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: /Manage API Keys/ })
    ).not.toBeInTheDocument()

    expect(
      await screen.findByRole('button', {
        name: 'Copy model ID: custom-model-1',
      })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Copy model ID: gpt-5.4' })
    ).toBeInTheDocument()
  })

  it('hides duplicate client switcher and placeholder key copy when embedded in unified Cursor tab', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    queryClient.setQueryData(STATUS_QUERY_KEY, {
      api_info_enabled: true,
      api_info: [{ url: 'https://api.bozzii.com/' }],
    })

    render(
      <QueryClientProvider client={queryClient}>
        <BrandClientConfigExtra tokenId={0} client='cursor' />
      </QueryClientProvider>
    )

    expect(screen.getByText('Quick connect Cursor')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Cherry Studio / Universal' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Copy API Key/ })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Generate & copy dedicated key/ })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Copy all settings/ })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: /Manage API Keys/ })
    ).toHaveAttribute('href', '/keys')
  })
})

describe('BrandCommandMenuExtensions', () => {
  async function renderCommandExtensions(models: string[]) {
    vi.mocked(getUserModels).mockResolvedValue({ success: true, data: models })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    queryClient.setQueryData(STATUS_QUERY_KEY, {
      api_info_enabled: true,
      api_info: [{ url: 'https://api.bozzii.com' }],
    })

    const runCommand = vi.fn((fn: () => unknown) => fn())

    const rootRoute = createRootRoute({
      component: () => (
        <Command>
          <CommandList>
            <BrandCommandMenuExtensions open runCommand={runCommand} />
          </CommandList>
        </Command>
      ),
    })
    const keysRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/keys',
      component: () => <div>Keys</div>,
    })
    const clientConfigRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/client-config',
      component: () => <div>Client Config</div>,
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([keysRoute, clientConfigRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    })
    await router.load()

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    )

    return { router, runCommand }
  }

  it('copies /v1 Base URL, copies model ID with toast, caps models at 20, and navigates on quick actions', async () => {
    const manyModels = Array.from({ length: 25 }, (_, i) => `model-${i + 1}`)
    const { router } = await renderCommandExtensions(manyModels)
    const user = userEvent.setup()

    // Wait for models to load and verify 20-item cap
    expect(
      await screen.findByRole('option', { name: 'model-1' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('option', { name: 'model-20' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('option', { name: 'model-21' })
    ).not.toBeInTheDocument()

    // Copy OpenAI Base URL (/v1)
    await user.click(
      screen.getByRole('option', { name: 'Copy OpenAI Base URL (/v1)' })
    )
    await waitFor(() => {
      expect(copyToClipboard).toHaveBeenCalledWith('https://api.bozzii.com/v1')
      expect(toast.success).toHaveBeenCalledWith(
        'Copied Base URL: https://api.bozzii.com/v1'
      )
    })

    // Copy model ID
    await user.click(screen.getByRole('option', { name: 'model-1' }))
    await waitFor(() => {
      expect(copyToClipboard).toHaveBeenCalledWith('model-1')
      expect(toast.success).toHaveBeenCalledWith('Copied model ID: model-1')
    })

    // Navigate to /keys
    await user.click(screen.getByRole('option', { name: 'Create API Key' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/keys')
    })

    // Navigate to /client-config
    await user.click(
      screen.getByRole('option', { name: '1-Click Client Setup' })
    )
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/client-config')
    })
  })
})
