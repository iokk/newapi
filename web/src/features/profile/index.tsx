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
import { BrandProfileHeader } from '@/branding/profile-header' // CUSTOM(brand)
import { Main } from '@/components/layout'
import {
  CardStaggerContainer,
  CardStaggerItem,
} from '@/components/page-transition'
import { useStatus } from '@/hooks/use-status'
import { ROLE } from '@/lib/roles' // CUSTOM(brand)
import { useAuthStore } from '@/stores/auth-store'

import { CheckinCalendarCard } from './components/checkin-calendar-card'
import { LanguagePreferencesCard } from './components/language-preferences-card'
import { ProfileHeader } from './components/profile-header'
import { ProfileSettingsCard } from './components/profile-settings-card'
import { SidebarModulesCard } from './components/sidebar-modules-card'
import { useProfile } from './hooks'

export function Profile() {
  const { profile, loading, refreshProfile } = useProfile()
  const { status } = useStatus()
  const user = useAuthStore((s) => s.auth.user) // CUSTOM(brand)
  const permissions = user?.permissions
  const isAdmin = (user?.role ?? 0) >= ROLE.ADMIN // CUSTOM(brand)

  const checkinEnabled = status?.checkin_enabled === true
  const turnstileEnabled = !!(
    status?.turnstile_check && status?.turnstile_site_key
  )
  const turnstileSiteKey = status?.turnstile_site_key || ''
  // CUSTOM(brand): stock sidebar module toggles only apply to admins; regular users use the unified brand workspace rail.
  const canConfigureSidebar = isAdmin && permissions?.sidebar_settings !== false
  const hasRightRail = checkinEnabled || canConfigureSidebar
  // Older cached status payloads lack these fields; the site default is on.
  const quotaRemindEnabled = status?.quota_remind_enabled !== false
  const quotaRemindThreshold = status?.quota_remind_threshold ?? 0

  return (
    <Main>
      <div className='min-h-0 flex-1 overflow-auto px-3 py-3 sm:px-5 sm:py-4'>
        <CardStaggerContainer className='flex w-full flex-col gap-3.5'>
          <CardStaggerItem>
            {isAdmin ? (
              <ProfileHeader profile={profile} loading={loading} />
            ) : (
              <BrandProfileHeader profile={profile} loading={loading} />
            )}
          </CardStaggerItem>

          <CardStaggerItem>
            {hasRightRail ? (
              <div className='grid gap-3.5 xl:grid-cols-[minmax(0,1fr)_minmax(340px,0.44fr)] xl:items-start'>
                <div className='space-y-3.5'>
                  <ProfileSettingsCard
                    profile={profile}
                    loading={loading}
                    onProfileUpdate={refreshProfile}
                    quotaRemindEnabled={quotaRemindEnabled}
                    quotaRemindThreshold={quotaRemindThreshold}
                  />
                  <LanguagePreferencesCard
                    profile={profile}
                    onProfileUpdate={refreshProfile}
                  />
                </div>

                <div className='space-y-3.5 xl:sticky xl:top-4'>
                  {checkinEnabled && (
                    <CheckinCalendarCard
                      checkinEnabled={checkinEnabled}
                      turnstileEnabled={turnstileEnabled}
                      turnstileSiteKey={turnstileSiteKey}
                    />
                  )}
                  {canConfigureSidebar && <SidebarModulesCard />}
                </div>
              </div>
            ) : (
              <div className='grid gap-3.5 xl:grid-cols-[minmax(0,1.45fr)_minmax(300px,0.55fr)] xl:items-start'>
                <ProfileSettingsCard
                  profile={profile}
                  loading={loading}
                  onProfileUpdate={refreshProfile}
                  quotaRemindEnabled={quotaRemindEnabled}
                  quotaRemindThreshold={quotaRemindThreshold}
                />
                <LanguagePreferencesCard
                  profile={profile}
                  onProfileUpdate={refreshProfile}
                />
              </div>
            )}
          </CardStaggerItem>
        </CardStaggerContainer>
      </div>
    </Main>
  )
}
