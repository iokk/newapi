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
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApiKeys } from '@/features/keys'

vi.mock('@/features/keys/components/api-keys-primary-buttons', () => ({
  ApiKeysPrimaryButtons: () => (
    <div data-testid='api-keys-primary-buttons'>Primary Actions</div>
  ),
}))

vi.mock('@/features/keys/components/api-keys-table', () => ({
  ApiKeysTable: () => <div data-testid='api-keys-table'>Keys Table</div>,
}))

vi.mock('@/features/keys/components/api-keys-dialogs', () => ({
  ApiKeysDialogs: () => <div data-testid='api-keys-dialogs'>Keys Dialogs</div>,
}))

afterEach(() => {
  cleanup()
})

async function renderKeysPage(statusData: Record<string, unknown>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  queryClient.setQueryData(['status'], statusData)

  function KeysPageHarness() {
    return (
      <QueryClientProvider client={queryClient}>
        <ApiKeys />
      </QueryClientProvider>
    )
  }

  const router = createRouter({
    routeTree: createRootRoute({ component: KeysPageHarness }),
    history: createMemoryHistory({ initialEntries: ['/keys'] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

describe('BrandKeysPage', () => {
  it('renders API Keys title, primary API endpoint strip with copy button, client setup link, and upstream sections', async () => {
    await renderKeysPage({
      api_info_enabled: true,
      api_info: [
        {
          url: 'https://api.bozzii.com/v1/',
          route: 'Primary',
          description: 'Global route',
        },
      ],
      server_address: 'https://fallback.bozzii.com',
    })

    expect(
      screen.getByRole('heading', { name: 'API Keys' })
    ).toBeInTheDocument()
    expect(screen.getByText('API Endpoint')).toBeInTheDocument()
    expect(screen.getByText('OpenAI / Universal')).toBeInTheDocument()
    expect(screen.getByText('https://api.bozzii.com/v1')).toBeInTheDocument()

    const copyButton = screen.getByRole('button', {
      name: 'Copy API URL: https://api.bozzii.com/v1',
    })
    expect(copyButton).toBeInTheDocument()

    const clientSetupLink = screen.getByRole('link', { name: /Client Setup/ })
    expect(clientSetupLink).toHaveAttribute('href', '/client-config')

    expect(screen.getByTestId('api-keys-primary-buttons')).toBeInTheDocument()
    expect(screen.getByTestId('api-keys-table')).toBeInTheDocument()
    expect(screen.getByTestId('api-keys-dialogs')).toBeInTheDocument()
  })

  it('falls back to status.server_address when api_info is empty', async () => {
    await renderKeysPage({
      api_info_enabled: false,
      api_info: [],
      server_address: 'https://gateway.bozzii.com/v1/chat/completions',
    })

    expect(
      screen.getByText('https://gateway.bozzii.com/v1')
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Copy API URL: https://gateway.bozzii.com/v1',
      })
    ).toBeInTheDocument()
  })
})
