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
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
  type CurrencyConfig,
} from '@/stores/system-config-store'

import { BrandAlertThresholdPresets } from '../alert-threshold-presets'

function setCurrency(overrides: Partial<CurrencyConfig>) {
  useSystemConfigStore.setState((state) => ({
    config: {
      ...state.config,
      currency: {
        ...DEFAULT_CURRENCY_CONFIG,
        ...overrides,
      },
    },
  }))
}

afterEach(() => {
  setCurrency({})
})

describe('BrandAlertThresholdPresets', () => {
  it('converts CNY chips to USD values in USD display mode and calls onSelect', () => {
    setCurrency({ quotaDisplayType: 'USD', usdExchangeRate: 7.3 })
    const onSelect = vi.fn()

    render(
      <BrandAlertThresholdPresets
        currentValue='6.85'
        notifyType='webhook'
        onSelect={onSelect}
      />
    )

    expect(screen.getByRole('button', { name: '¥20' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.getByRole('button', { name: '¥50' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )

    fireEvent.click(screen.getByRole('button', { name: '¥20' }))
    expect(onSelect).toHaveBeenCalledWith('2.74')

    fireEvent.click(screen.getByRole('button', { name: '¥200' }))
    expect(onSelect).toHaveBeenCalledWith('27.4')

    fireEvent.click(screen.getByRole('button', { name: '¥500' }))
    expect(onSelect).toHaveBeenCalledWith('68.49')
  })

  it('passes direct CNY strings in CNY display mode to match NotificationTab input units', () => {
    setCurrency({ quotaDisplayType: 'CNY', usdExchangeRate: 7.3 })
    const onSelect = vi.fn()

    render(
      <BrandAlertThresholdPresets
        currentValue='50'
        notifyType='email'
        accountEmail='user@example.com'
        onSelect={onSelect}
      />
    )

    expect(screen.getByRole('button', { name: '¥50' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )

    fireEvent.click(screen.getByRole('button', { name: '¥200' }))
    expect(onSelect).toHaveBeenCalledWith('200')
  })

  it('converts CNY presets to quota units in TOKENS display mode', () => {
    setCurrency({
      quotaDisplayType: 'TOKENS',
      quotaPerUnit: 500000,
      usdExchangeRate: 7.3,
    })
    const onSelect = vi.fn()

    render(
      <BrandAlertThresholdPresets
        currentValue=''
        notifyType='webhook'
        onSelect={onSelect}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '¥20' }))
    expect(onSelect).toHaveBeenCalledWith(
      String(Math.round((20 / 7.3) * 500000))
    )
  })

  it('shows amber unbound email tip only when notifyType is email and both account and notify emails are empty', () => {
    const { rerender } = render(
      <BrandAlertThresholdPresets
        currentValue=''
        notifyType='email'
        notifyEmail=''
        accountEmail=''
        onSelect={vi.fn()}
      />
    )

    expect(screen.getByRole('note')).toHaveTextContent(
      'Your account has no bound email. Fill in a notification email above so low-balance alerts do not silently fail.'
    )

    rerender(
      <BrandAlertThresholdPresets
        currentValue=''
        notifyType='email'
        notifyEmail='alerts@example.com'
        accountEmail=''
        onSelect={vi.fn()}
      />
    )
    expect(screen.queryByRole('note')).not.toBeInTheDocument()

    rerender(
      <BrandAlertThresholdPresets
        currentValue=''
        notifyType='email'
        notifyEmail=''
        accountEmail='bound@example.com'
        onSelect={vi.fn()}
      />
    )
    expect(screen.queryByRole('note')).not.toBeInTheDocument()

    rerender(
      <BrandAlertThresholdPresets
        currentValue=''
        notifyType='webhook'
        notifyEmail=''
        accountEmail=''
        onSelect={vi.fn()}
      />
    )
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })
})
