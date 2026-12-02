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
import { Link, useSearch } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { useStatus } from '@/hooks/use-status'

import { AuthLayout } from '../auth-layout'
import { TermsFooter } from '../components/terms-footer'
import { UserAuthForm } from './components/user-auth-form'

export function SignIn() {
  const { t } = useTranslation()
  // CUSTOM(brand): preserve redirect to /sign-up and support legacy=1 auto-expand
  const { redirect, legacy } = useSearch({ from: '/(auth)/sign-in' })
  const { status } = useStatus()

  const hasLegalConsent = Boolean(
    status?.user_agreement_enabled || status?.privacy_policy_enabled
  )

  return (
    <AuthLayout>
      <div className='w-full space-y-6'>
        <div className='space-y-2'>
          <h2 className='text-center text-2xl font-semibold tracking-tight sm:text-left'>
            {t('Sign in')}
          </h2>
          {!status?.self_use_mode_enabled &&
            status?.register_enabled !== false && (
              <p className='text-muted-foreground text-left text-sm sm:text-base'>
                {t("Don't have an account?")}{' '}
                <Link
                  to='/sign-up'
                  search={redirect ? { redirect } : undefined}
                  className='hover:text-primary font-medium underline underline-offset-4'
                >
                  {t('Sign up')}
                </Link>
              </p>
            )}
        </div>

        <UserAuthForm
          redirectTo={redirect}
          defaultExpandLegacy={legacy === '1' || legacy === 'true'} // CUSTOM(brand): accept legacy=1 and legacy=true
        />

        {/* CUSTOM(brand): show passive TermsFooter when OIDC owns primary consent */}
        {hasLegalConsent && Boolean(status?.oidc_enabled) && (
          <TermsFooter
            variant='sign-in'
            status={status}
            className='text-center'
          />
        )}
      </div>
    </AuthLayout>
  )
}
