/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { useRouter } from '@tanstack/react-router'
import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import type { NavGroup } from '@/components/layout/types'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { DashboardSectionId } from '@/features/dashboard/section-registry'
import { useSidebarConfig } from '@/hooks/use-sidebar-config'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

interface DashboardTabItem {
  id: DashboardSectionId
  titleKey: string
  url: string
  configUrls?: string[]
  adminOnly?: boolean
}

const DASHBOARD_TABS: readonly DashboardTabItem[] = [
  {
    id: 'overview',
    titleKey: 'Overview',
    url: '/dashboard/overview',
  },
  {
    id: 'models',
    titleKey: 'Model Call Analytics',
    url: '/dashboard/models',
  },
  {
    id: 'flow',
    titleKey: 'Flow',
    url: '/dashboard/flow',
    configUrls: ['/dashboard/models'],
  },
  {
    id: 'users',
    titleKey: 'User Analytics',
    url: '/dashboard/users',
    adminOnly: true,
  },
]

const URL_TO_SECTION_ID = new Map<string, DashboardSectionId>(
  DASHBOARD_TABS.map((tab) => [tab.url, tab.id])
)

export function BrandDashboardTabs({
  activeSection,
}: {
  activeSection: DashboardSectionId
}) {
  const { t } = useTranslation()
  const router = useRouter({ warn: false })
  const userRole = useAuthStore((state) => state.auth.user?.role)
  const isAdmin = Boolean(userRole && userRole >= ROLE.ADMIN)

  const navGroups = useMemo<NavGroup[]>(
    () => [
      {
        title: 'Dashboard',
        items: DASHBOARD_TABS.filter((tab) => !tab.adminOnly || isAdmin).map(
          (tab) => ({
            title: tab.titleKey,
            url: tab.url,
            configUrls: tab.configUrls,
          })
        ),
      },
    ],
    [isAdmin]
  )

  const filteredGroups = useSidebarConfig(navGroups)
  const visibleTabs = useMemo(() => {
    const allowedIds = new Set<DashboardSectionId>()
    for (const item of filteredGroups[0]?.items ?? []) {
      if ('url' in item && typeof item.url === 'string') {
        const id = URL_TO_SECTION_ID.get(item.url)
        if (id) allowedIds.add(id)
      }
    }
    return DASHBOARD_TABS.filter((tab) => allowedIds.has(tab.id))
  }, [filteredGroups])

  const handleSectionChange = useCallback(
    (section: string) => {
      if (!router || section === activeSection) return
      void router.navigate({
        to: '/dashboard/$section',
        params: { section: section as DashboardSectionId },
      })
    },
    [router, activeSection]
  )

  if (visibleTabs.length <= 1) return null

  return (
    <div
      data-slot='brand-dashboard-tabs'
      className='border-border/60 w-full border-b pb-1'
    >
      <Tabs value={activeSection} onValueChange={handleSectionChange}>
        <TabsList
          variant='line'
          className='max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto'
        >
          {visibleTabs.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id}>
              {t(tab.titleKey)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  )
}
