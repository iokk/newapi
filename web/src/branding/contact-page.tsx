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
import { Link, useLocation } from '@tanstack/react-router'
import {
  Bell,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Gift,
  HelpCircle,
  Mail,
  MessageSquare,
  Search,
} from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Markdown } from '@/components/ui/markdown'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AnnouncementDetailModal } from '@/features/dashboard/components/overview/announcement-detail-dialog'
import {
  useAnnouncements,
  useFAQ,
} from '@/features/dashboard/hooks/use-status-data'
import { getPreviewText } from '@/features/dashboard/lib'
import type { AnnouncementItem, FAQItem } from '@/features/dashboard/types'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { getAnnouncementColorClass } from '@/lib/colors'
import { formatDateTimeObject } from '@/lib/time'
import { cn } from '@/lib/utils'

import { FEISHU_SUPPORT_URL, SUPPORT_EMAIL } from './brand-links'

type SupportTab = 'contact' | 'faq' | 'announcements'

function resolveSupportTab(searchStr: string): SupportTab {
  const params = new URLSearchParams(searchStr)
  const raw = params.get('tab')
  if (raw === 'faq' || raw === 'announcements') return raw
  return 'contact'
}

interface SupportMember {
  nameKey: string
  roleKey: string
  scopeKey: string
  avatar: string
}

const SUPPORT_TEAM: readonly SupportMember[] = [
  {
    nameKey: 'Jerry',
    roleKey: 'Enterprise Sales',
    scopeKey:
      'Enterprise procurement, custom plans, corporate transfers & invoicing',
    avatar: '/brand/contact/jerry.webp',
  },
  {
    nameKey: 'Ming',
    roleKey: 'User Operations',
    scopeKey:
      'Product updates, feedback collection & credit reward distribution',
    avatar: '/brand/contact/ming.webp',
  },
  {
    nameKey: 'Xiaobai',
    roleKey: 'Customer Support',
    scopeKey:
      'API integration guidance, error troubleshooting & daily usage support',
    avatar: '/brand/contact/xiaobai.webp',
  },
]

export function ContactSupportPage() {
  const { t } = useTranslation()
  const location = useLocation()
  const { copiedText, copyToClipboard } = useCopyToClipboard({ notify: true })
  const emailCopied = copiedText === SUPPORT_EMAIL

  const { items: faqItems, loading: faqLoading } = useFAQ()
  const { items: announcementItems, loading: announcementsLoading } =
    useAnnouncements()

  const [activeTab, setActiveTab] = useState<SupportTab>(() =>
    resolveSupportTab(location.searchStr)
  )
  const [faqQuery, setFaqQuery] = useState('')
  const [selectedAnnouncement, setSelectedAnnouncement] =
    useState<AnnouncementItem | null>(null)
  const [announcementDialogOpen, setAnnouncementDialogOpen] = useState(false)

  useEffect(() => {
    setActiveTab(resolveSupportTab(location.searchStr))
  }, [location.searchStr])

  const filteredFaq = useMemo(() => {
    const q = faqQuery.trim().toLowerCase()
    if (!q) return faqItems
    return faqItems.filter(
      (item: FAQItem) =>
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q)
    )
  }, [faqItems, faqQuery])

  const handleTabChange = (next: string) => {
    if (next !== 'contact' && next !== 'faq' && next !== 'announcements') return
    setActiveTab(next)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      if (next === 'contact') {
        url.searchParams.delete('tab')
      } else {
        url.searchParams.set('tab', next)
      }
      window.history.replaceState({}, '', url.toString())
    }
  }

  let faqBody: ReactNode
  if (faqLoading) {
    faqBody = (
      <div className='space-y-3 p-5'>
        {['f1', 'f2', 'f3', 'f4'].map((k) => (
          <Skeleton key={k} className='h-10 w-full rounded-lg' />
        ))}
      </div>
    )
  } else if (filteredFaq.length === 0) {
    faqBody = (
      <div className='text-muted-foreground py-12 text-center text-sm'>
        {faqQuery.trim()
          ? t(
              'No matching FAQ entries found. Switch to Contact Support for direct assistance.'
            )
          : t('No FAQ entries available')}
      </div>
    )
  } else {
    faqBody = (
      <Accordion className='w-full px-5'>
        {filteredFaq.map((item: FAQItem, idx: number) => {
          const key = item.id ?? `faq-${idx}`
          return (
            <AccordionItem
              key={key}
              value={`item-${key}`}
              className='border-border/60'
            >
              <AccordionTrigger className='text-start hover:no-underline'>
                <Markdown className='text-sm leading-relaxed font-semibold'>
                  {item.question}
                </Markdown>
              </AccordionTrigger>
              <AccordionContent>
                <Markdown className='text-muted-foreground text-sm leading-relaxed'>
                  {item.answer}
                </Markdown>
              </AccordionContent>
            </AccordionItem>
          )
        })}
      </Accordion>
    )
  }

  let announcementsBody: ReactNode
  if (announcementsLoading) {
    announcementsBody = (
      <div className='space-y-3 p-5'>
        {['a1', 'a2', 'a3'].map((k) => (
          <Skeleton key={k} className='h-12 w-full rounded-lg' />
        ))}
      </div>
    )
  } else if (announcementItems.length === 0) {
    announcementsBody = (
      <div className='text-muted-foreground py-12 text-center text-sm'>
        {t('No announcements at this time')}
      </div>
    )
  } else {
    announcementsBody = (
      <div className='divide-y'>
        {announcementItems.map((item: AnnouncementItem, idx: number) => (
          <button
            key={item.id ?? `ann-${idx}`}
            type='button'
            onClick={() => {
              setSelectedAnnouncement(item)
              setAnnouncementDialogOpen(true)
            }}
            className='group hover:bg-muted/35 flex w-full items-start justify-between gap-3 px-5 py-4 text-left transition-colors'
          >
            <div className='flex min-w-0 items-start gap-2.5'>
              <span
                className={cn(
                  'mt-1.5 inline-block size-2 shrink-0 rounded-full',
                  getAnnouncementColorClass(item.type)
                )}
              />
              <div className='min-w-0 space-y-1'>
                <p className='text-foreground text-sm font-medium'>
                  {getPreviewText(item.content)}
                </p>
                {item.publishDate && (
                  <time className='text-muted-foreground block font-mono text-xs tabular-nums'>
                    {formatDateTimeObject(new Date(item.publishDate))}
                  </time>
                )}
              </div>
            </div>
            <span className='text-muted-foreground group-hover:text-foreground shrink-0 text-xs transition-colors'>
              {t('View details →')}
            </span>
          </button>
        ))}
      </div>
    )
  }

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Contact Support')}</SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList className='h-8'>
            <TabsTrigger value='contact' className='h-7 px-3 text-xs'>
              {t('Contact Support')}
            </TabsTrigger>
            <TabsTrigger value='faq' className='h-7 px-3 text-xs'>
              {t('FAQ')}
              {faqItems.length > 0 ? ` (${faqItems.length})` : ''}
            </TabsTrigger>
            <TabsTrigger value='announcements' className='h-7 px-3 text-xs'>
              {t('Platform Announcements')}
              {announcementItems.length > 0
                ? ` (${announcementItems.length})`
                : ''}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className='mx-auto flex w-full max-w-5xl flex-col gap-6'>
          {activeTab === 'contact' && (
            <>
              {/* Quick Self-Service FAQ Deflection Strip */}
              {faqItems.length > 0 && (
                <div className='bg-card rounded-xl border p-4'>
                  <div className='flex items-center justify-between gap-2'>
                    <div className='flex items-center gap-1.5 text-xs font-semibold'>
                      <HelpCircle
                        className='text-muted-foreground size-3.5'
                        aria-hidden='true'
                      />
                      <span>{t('Quick Self-Service FAQ')}</span>
                    </div>
                    <button
                      type='button'
                      onClick={() => handleTabChange('faq')}
                      className='text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 text-xs transition-colors'
                    >
                      {t('View all {{count}} FAQs', {
                        count: faqItems.length,
                      })}
                      <ChevronRight className='size-3.5' />
                    </button>
                  </div>
                  <div className='mt-2.5 grid gap-2 sm:grid-cols-3'>
                    {faqItems.slice(0, 3).map((item, idx) => (
                      <button
                        key={item.id ?? `top-faq-${idx}`}
                        type='button'
                        onClick={() => handleTabChange('faq')}
                        className='bg-muted/30 hover:bg-muted/60 text-foreground line-clamp-2 rounded-lg border px-3 py-2 text-left text-xs leading-snug transition-colors'
                      >
                        {item.question}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Notice & Feedback Reward Banner */}
              <div className='bg-card flex flex-col gap-3 rounded-xl border p-5 sm:flex-row sm:items-start sm:justify-between'>
                <div className='space-y-1.5'>
                  <div className='flex items-center gap-2 text-sm font-semibold'>
                    <Bell
                      className='text-muted-foreground size-4 shrink-0'
                      aria-hidden='true'
                    />
                    <span>{t('Service notices and feedback rewards')}</span>
                  </div>
                  <p className='text-muted-foreground max-w-2xl text-sm leading-relaxed'>
                    {t(
                      'We publish service updates and maintenance notices across official channels and Platform Announcements. Reach out anytime via any channel below for questions or feedback.'
                    )}
                  </p>
                  <p className='text-foreground flex items-center gap-1.5 text-sm font-medium'>
                    <Gift
                      className='text-primary size-4 shrink-0'
                      aria-hidden='true'
                    />
                    <span>
                      {t(
                        'Verified customer feedback is rewarded with account credits.'
                      )}
                    </span>
                  </p>
                </div>
                <Link
                  to='/usage-logs/$section'
                  params={{ section: 'common' }}
                  className={cn(
                    buttonVariants({ variant: 'outline', size: 'sm' }),
                    'shrink-0 self-start'
                  )}
                >
                  <FileText className='size-4' aria-hidden='true' />
                  {t('Usage Logs')}
                </Link>
              </div>

              {/* Support Team */}
              <section
                aria-labelledby='contact-team-heading'
                className='space-y-3'
              >
                <div className='space-y-0.5'>
                  <h2
                    id='contact-team-heading'
                    className='text-base font-semibold tracking-tight text-balance'
                  >
                    {t('Support Team')}
                  </h2>
                  <p className='text-muted-foreground text-sm'>
                    {t(
                      'Dedicated specialists for sales, operations, and technical troubleshooting'
                    )}
                  </p>
                </div>

                <div className='grid gap-4 sm:grid-cols-3'>
                  {SUPPORT_TEAM.map((member) => {
                    const memberName = t(member.nameKey)
                    const memberRole = t(member.roleKey)
                    return (
                      <div
                        key={member.nameKey}
                        className='bg-card flex items-start gap-3.5 rounded-xl border p-4'
                      >
                        <img
                          src={member.avatar}
                          alt={`${memberName} - ${memberRole}`}
                          width={52}
                          height={52}
                          decoding='async'
                          className='bg-muted size-[52px] shrink-0 rounded-full border object-cover'
                        />
                        <div className='min-w-0 space-y-1'>
                          <div className='flex flex-wrap items-center gap-2'>
                            <h3 className='text-sm font-semibold'>
                              {memberName}
                            </h3>
                            <span className='bg-muted text-muted-foreground rounded-md px-2 py-0.5 text-xs font-medium'>
                              {memberRole}
                            </span>
                          </div>
                          <p className='text-muted-foreground text-xs leading-relaxed'>
                            {t(member.scopeKey)}
                          </p>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>

              {/* Channels: WeChat QR + Feishu QR + Email */}
              <section
                aria-labelledby='contact-channels-heading'
                className='space-y-3'
              >
                <div className='space-y-0.5'>
                  <h2
                    id='contact-channels-heading'
                    className='text-base font-semibold tracking-tight text-balance'
                  >
                    {t('Contact Channels')}
                  </h2>
                  <p className='text-muted-foreground text-sm'>
                    {t(
                      'Scan to connect on WeChat or Feishu, or email us for inquiries, troubleshooting, and feedback'
                    )}
                  </p>
                </div>

                <div className='grid gap-4 md:grid-cols-2'>
                  {/* WeChat QR Card */}
                  <div className='bg-card flex flex-col justify-between gap-4 rounded-xl border p-5 sm:flex-row sm:items-center'>
                    <div className='space-y-1.5'>
                      <h3 className='flex items-center gap-2 text-sm font-semibold'>
                        <MessageSquare
                          className='text-muted-foreground size-4 shrink-0'
                          aria-hidden='true'
                        />
                        <span>{t('WeChat Usage & Troubleshooting')}</span>
                      </h3>
                      <p className='text-muted-foreground text-xs leading-relaxed'>
                        {t(
                          'Scan to add our dedicated WeChat support for onboarding help, rapid troubleshooting, and product feedback.'
                        )}
                      </p>
                    </div>
                    <img
                      src='/brand/contact/wechat-qr.webp'
                      alt={t('Bozzii AI WeChat Support QR Code')}
                      width={136}
                      height={202}
                      loading='lazy'
                      decoding='async'
                      className='h-auto w-[136px] shrink-0 self-center rounded-lg border bg-white object-contain p-1.5'
                    />
                  </div>

                  {/* Feishu QR + Direct Link Card */}
                  <div className='bg-card flex flex-col justify-between gap-4 rounded-xl border p-5 sm:flex-row sm:items-center'>
                    <div className='space-y-3'>
                      <div className='space-y-1.5'>
                        <h3 className='text-sm font-semibold'>
                          {t('Feishu Sales & Enterprise Support')}
                        </h3>
                        <p className='text-muted-foreground text-xs leading-relaxed'>
                          {t(
                            'For enterprise onboarding, corporate billing, invoicing, and priority troubleshooting, scan or open Feishu directly.'
                          )}
                        </p>
                      </div>
                      <a
                        href={FEISHU_SUPPORT_URL}
                        target='_blank'
                        rel='noopener noreferrer'
                        className={cn(
                          buttonVariants({ variant: 'default', size: 'sm' }),
                          'w-fit'
                        )}
                      >
                        {t('Open Feishu Support')}
                        <ExternalLink className='size-3.5' aria-hidden='true' />
                      </a>
                    </div>
                    <img
                      src='/brand/contact/feishu-qr.webp'
                      alt={t('Bozzii AI Feishu Contact QR Code')}
                      width={136}
                      height={167}
                      loading='lazy'
                      decoding='async'
                      className='h-auto w-[136px] shrink-0 self-center rounded-lg border bg-white object-contain p-1.5'
                    />
                  </div>
                </div>

                {/* Email & Complaint Row */}
                <div className='bg-card flex flex-col justify-between gap-4 rounded-xl border p-5 sm:flex-row sm:items-center'>
                  <div className='space-y-1'>
                    <h3 className='flex items-center gap-2 text-sm font-semibold'>
                      <Mail
                        className='text-muted-foreground size-4 shrink-0'
                        aria-hidden='true'
                      />
                      <span>
                        {t('Official Email (Sales · Feedback · Complaints)')}
                      </span>
                    </h3>
                    <p className='text-muted-foreground text-xs leading-relaxed'>
                      {t(
                        'General inquiries and complaints are answered within 2 business days; attaching a sanitized log report speeds up resolution.'
                      )}
                    </p>
                  </div>
                  <div className='flex flex-wrap items-center gap-2'>
                    <a
                      href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t('[Bozzii AI Feedback & Support] '))}`}
                      className={cn(
                        buttonVariants({ variant: 'outline', size: 'sm' }),
                        'font-mono text-xs'
                      )}
                    >
                      <Mail className='size-3.5' aria-hidden='true' />
                      {SUPPORT_EMAIL}
                    </a>
                    <Button
                      type='button'
                      variant='ghost'
                      size='sm'
                      onClick={() => copyToClipboard(SUPPORT_EMAIL)}
                    >
                      {emailCopied ? (
                        <Check
                          className='size-3.5 text-green-600 dark:text-green-400'
                          aria-hidden='true'
                        />
                      ) : (
                        <Copy className='size-3.5' aria-hidden='true' />
                      )}
                      <span aria-live='polite'>
                        {emailCopied ? t('Copied') : t('Copy')}
                      </span>
                    </Button>
                  </div>
                </div>
              </section>

              {/* 3-Step Troubleshooting Checklist */}
              <section
                aria-labelledby='contact-checklist-heading'
                className='bg-muted/30 rounded-xl border p-5'
              >
                <h2
                  id='contact-checklist-heading'
                  className='text-sm font-semibold text-balance'
                >
                  {t('Helpful Details for Troubleshooting')}
                </h2>
                <p className='text-muted-foreground mt-1 text-xs'>
                  {t(
                    'Click any failed entry in Usage Logs to copy a sanitized diagnostic summary (never includes your API Key or message content):'
                  )}
                </p>
                <ol className='text-muted-foreground mt-3 grid gap-2 text-xs sm:grid-cols-3'>
                  <li className='bg-card rounded-lg border px-3 py-2.5'>
                    <span className='text-foreground font-medium'>
                      1. Request ID
                    </span>
                    <p className='mt-0.5'>
                      {t('Used to locate gateway routing and upstream logs')}
                    </p>
                  </li>
                  <li className='bg-card rounded-lg border px-3 py-2.5'>
                    <span className='text-foreground font-medium'>
                      {t('2. Time & Model Name')}
                    </span>
                    <p className='mt-0.5'>
                      {t('Error timestamp and invoked Model ID')}
                    </p>
                  </li>
                  <li className='bg-card rounded-lg border px-3 py-2.5'>
                    <span className='text-foreground font-medium'>
                      {t('3. Error Summary & Client')}
                    </span>
                    <p className='mt-0.5'>
                      {t('HTTP status code, error message, and SDK/tool used')}
                    </p>
                  </li>
                </ol>
              </section>
            </>
          )}

          {activeTab === 'faq' && (
            <section className='space-y-4'>
              <div className='flex flex-col justify-between gap-3 sm:flex-row sm:items-center'>
                <div className='space-y-0.5'>
                  <h2 className='text-base font-semibold tracking-tight'>
                    {t('FAQ')}
                  </h2>
                  <p className='text-muted-foreground text-xs'>
                    {t(
                      'Billing rules, credit validity, protocol setup, rate limits, and troubleshooting'
                    )}
                  </p>
                </div>
                <div className='relative w-full sm:w-64'>
                  <Search
                    className='text-muted-foreground pointer-events-none absolute top-2.5 left-2.5 size-3.5'
                    aria-hidden='true'
                  />
                  <Input
                    value={faqQuery}
                    onChange={(e) => setFaqQuery(e.target.value)}
                    placeholder={t(
                      'Search keywords (e.g. 429, refund, cache)'
                    )}
                    className='h-8 pl-8 text-xs'
                  />
                </div>
              </div>

              <div className='bg-card rounded-xl border'>{faqBody}</div>
            </section>
          )}

          {activeTab === 'announcements' && (
            <section className='space-y-4'>
              <div className='space-y-0.5'>
                <h2 className='text-base font-semibold tracking-tight'>
                  {t('Platform Announcements')}
                </h2>
                <p className='text-muted-foreground text-xs'>
                  {t(
                    'Archive of new model launches, route maintenance, product updates, and promotions'
                  )}
                </p>
              </div>

              <div className='bg-card overflow-hidden rounded-xl border'>
                {announcementsBody}
              </div>
            </section>
          )}
        </div>

        <AnnouncementDetailModal
          open={announcementDialogOpen}
          onOpenChange={setAnnouncementDialogOpen}
          announcement={selectedAnnouncement}
        />
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
