import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { BrandProfileHeader } from '@/branding/profile-header'
import type { UserProfile } from '@/features/profile/types'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

describe('BrandProfileHeader', () => {
  it('renders compact identity and tabular telemetry metrics', () => {
    const profile: UserProfile = {
      id: 7,
      username: 'eee',
      display_name: 'eee',
      email: 'user@example.com',
      role: 1,
      status: 1,
      quota: 50_000_000,
      used_quota: 0,
      request_count: 12,
      group: 'default',
      aff_count: 0,
      aff_quota: 0,
      aff_history_quota: 0,
      created_time: 0,
    }

    render(<BrandProfileHeader profile={profile} loading={false} />)

    expect(screen.getByText('eee')).toBeTruthy()
    expect(screen.getByText('UID 7')).toBeTruthy()
    expect(screen.getByText('@eee')).toBeTruthy()
    expect(screen.getByText('user@example.com')).toBeTruthy()
    expect(screen.getByText('Current Balance')).toBeTruthy()
    expect(screen.getByText('Total Usage')).toBeTruthy()
    expect(screen.getByText('API Requests')).toBeTruthy()
    expect(screen.getByText('12')).toBeTruthy()
  })
})
