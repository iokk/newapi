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
import { useSidebarConfig } from '@/hooks/use-sidebar-config'

export type UsageLogsTopTab = 'common' | 'task' | 'audit'

interface UsageLogsTabItem {
  id: UsageLogsTopTab
  titleKey: string
  url: string
  configUrls?: string[]
}

const USAGE_LOGS_TABS: readonly UsageLogsTabItem[] = [
  {
    id: 'common',
    titleKey: 'Usage Logs',
    url: '/usage-logs/common',
  },
  {
    id: 'task',
    titleKey: 'Task Logs',
    url: '/usage-logs/task',
    configUrls: ['/usage-logs/drawing', '/usage-logs/task'],
  },
  {
    id: 'audit',
    titleKey: 'Audit Logs',
    url: '/usage-logs/audit',
  },
]

const URL_TO_TAB_ID = new Map<string, UsageLogsTopTab>(
  USAGE_LOGS_TABS.map((tab) => [tab.url, tab.id])
)

export function BrandUsageLogsTabs({
  activeTab,
}: {
  activeTab: UsageLogsTopTab
}) {
  const { t } = useTranslation()
  const router = useRouter({ warn: false })

  const navGroups = useMemo<NavGroup[]>(
    () => [
      {
        title: 'Usage Logs',
        items: USAGE_LOGS_TABS.map((tab) => ({
          title: tab.titleKey,
          url: tab.url,
          configUrls: tab.configUrls,
        })),
      },
    ],
    []
  )

  const filteredGroups = useSidebarConfig(navGroups)
  const visibleTabs = useMemo(() => {
    const allowedIds = new Set<UsageLogsTopTab>()
    for (const item of filteredGroups[0]?.items ?? []) {
      if ('url' in item && typeof item.url === 'string') {
        const id = URL_TO_TAB_ID.get(item.url)
        if (id) allowedIds.add(id)
      }
    }
    return USAGE_LOGS_TABS.filter((tab) => allowedIds.has(tab.id))
  }, [filteredGroups])

  const handleTabChange = useCallback(
    (nextTab: string) => {
      if (!router || nextTab === activeTab) return
      if (nextTab === 'audit') {
        void router.navigate({ to: '/usage-logs/audit' })
        return
      }
      if (nextTab === 'common' || nextTab === 'task') {
        void router.navigate({
          to: '/usage-logs/$section',
          params: { section: nextTab },
        })
      }
    },
    [router, activeTab]
  )

  if (visibleTabs.length <= 1) return null

  return (
    <div
      data-slot='brand-usage-logs-tabs'
      className='border-border/60 w-full shrink-0 border-b pb-1'
    >
      <Tabs value={activeTab} onValueChange={handleTabChange}>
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
