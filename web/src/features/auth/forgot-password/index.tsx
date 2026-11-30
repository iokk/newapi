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
import { Link } from '@tanstack/react-router'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { UnifiedAccountSecurityNotice } from '@/branding/unified-auth'
import { useStatus } from '@/hooks/use-status'

import { AuthLayout } from '../auth-layout'
import { ForgotPasswordForm } from './components/forgot-password-form'

export function ForgotPassword() {
  const { t } = useTranslation()
  // CUSTOM(brand): hide signup link when disabled and collapse legacy password reset when OIDC is enabled
  const { status } = useStatus()
  const oidcEnabled = Boolean(status?.oidc_enabled)
  const [legacyExpanded, setLegacyExpanded] = useState(false)

  return (
    <AuthLayout>
      <div className='w-full space-y-8'>
        <div className='space-y-3'>
          <h2 className='text-center text-2xl font-semibold tracking-tight sm:text-left'>
            {t('Forgot password')}
          </h2>
          <p className='text-muted-foreground text-left text-sm sm:text-base'>
            {t(
              'Enter your registered email and we will send you a link to reset your password.'
            )}
          </p>
          {!status?.self_use_mode_enabled &&
            status?.register_enabled !== false && (
              <p className='text-muted-foreground text-left text-sm sm:text-base'>
                {t("Don't have an account?")}{' '}
                <Link
                  to='/sign-up'
                  className='hover:text-primary font-medium underline underline-offset-4'
                >
                  {t('Sign up')}
                </Link>
              </p>
            )}
        </div>

        {/* CUSTOM(brand): direct Unified Auth users to Casdoor password reset */}
        <UnifiedAccountSecurityNotice variant='forgot-password' />

        {oidcEnabled ? (
          <div className='space-y-4'>
            <button
              type='button'
              onClick={() => setLegacyExpanded((prev) => !prev)}
              aria-expanded={legacyExpanded}
              className='text-muted-foreground hover:text-foreground border-border/70 flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition-colors'
            >
              <span>{t('Legacy local account password reset')}</span>
              {legacyExpanded ? (
                <ChevronUp className='size-4' />
              ) : (
                <ChevronDown className='size-4' />
              )}
            </button>
            {legacyExpanded && <ForgotPasswordForm className='space-y-0' />}
          </div>
        ) : (
          <ForgotPasswordForm className='space-y-0' />
        )}
      </div>
    </AuthLayout>
  )
}
