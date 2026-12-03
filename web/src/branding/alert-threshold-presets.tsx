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
import { AlertTriangle } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { NotifyType } from '@/features/profile/types'
import { getCurrencyDisplay } from '@/lib/currency'
import { cn } from '@/lib/utils'
import { useSystemConfigStore } from '@/stores/system-config-store'

const CNY_ALERT_THRESHOLD_PRESETS = [20, 50, 200, 500] as const

const DEFAULT_CNY_PER_USD = 7.3

/**
 * Convert a CNY quick-select amount into the exact numeric string unit expected
 * by NotificationTab's threshold input (`parseQuotaFromDollars` / `quotaUnitsToDollars`).
 */
function cnyToThresholdInputValue(cnyAmount: number): string {
  const { config, meta } = getCurrencyDisplay()
  const cnyRate =
    config.usdExchangeRate > 1 ? config.usdExchangeRate : DEFAULT_CNY_PER_USD

  if (config.quotaDisplayType === 'CNY') {
    return String(cnyAmount)
  }

  if (meta.kind === 'tokens') {
    return String(Math.round((cnyAmount / cnyRate) * config.quotaPerUnit))
  }

  if (meta.kind === 'custom') {
    return String(Number(((cnyAmount / cnyRate) * meta.exchangeRate).toFixed(2)))
  }

  return String(Number((cnyAmount / cnyRate).toFixed(2)))
}

export interface BrandAlertThresholdPresetsProps {
  currentValue: string
  notifyType: NotifyType
  notifyEmail?: string
  accountEmail?: string
  onSelect: (value: string) => void
}

export function BrandAlertThresholdPresets({
  currentValue,
  notifyType,
  notifyEmail,
  accountEmail,
  onSelect,
}: BrandAlertThresholdPresetsProps) {
  const { t } = useTranslation()
  // Subscribe to currency config so chips update reactively when status loads
  useSystemConfigStore((s) => s.config.currency)

  const parsedCurrent =
    currentValue.trim() === '' ? Number.NaN : Number(currentValue)
  const showUnboundEmailTip =
    notifyType === 'email' &&
    !accountEmail?.trim() &&
    !notifyEmail?.trim()

  return (
    <div className='space-y-2 pt-1'>
      <div className='flex flex-wrap items-center gap-1.5'>
        <span className='text-muted-foreground text-xs'>
          {t('Quick select:')}
        </span>
        {CNY_ALERT_THRESHOLD_PRESETS.map((cny) => {
          const targetValue = cnyToThresholdInputValue(cny)
          const isSelected =
            Number.isFinite(parsedCurrent) &&
            Math.abs(parsedCurrent - Number(targetValue)) < 0.01

          return (
            <button
              key={cny}
              type='button'
              aria-pressed={isSelected}
              onClick={() => onSelect(targetValue)}
              className={cn(
                'rounded-md border px-2 py-0.5 font-mono text-xs tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isSelected
                  ? 'border-foreground bg-foreground text-background font-medium'
                  : 'border-border bg-background text-muted-foreground hover:border-foreground/40 hover:text-foreground'
              )}
            >
              ¥{cny}
            </button>
          )
        })}
      </div>

      {showUnboundEmailTip && (
        <div
          role='note'
          className='flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-700 dark:text-amber-300'
        >
          <AlertTriangle
            className='mt-0.5 size-3.5 shrink-0'
            aria-hidden='true'
          />
          <span>
            {t(
              'Your account has no bound email. Fill in a notification email above so low-balance alerts do not silently fail.'
            )}
          </span>
        </div>
      )}
    </div>
  )
}
