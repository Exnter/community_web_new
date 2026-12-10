import { avatarUidUrl, coverUrl } from './formatters'
import { parsePositiveIntId } from './security'
import type { RespWikiTemplate } from '../network/api'
import type { WikiTemplate } from './wiki'

type TranslateFn = (
  key: string,
  vars?: Record<string, string | number>
) => string

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')

export const renderTemplateHtml = (
  t: TranslateFn,
  tmpl: WikiTemplate,
  resp: RespWikiTemplate
) => {
  if (resp.message) {
    return `<div class="wiki-template-placeholder wiki-template-warning">${escapeHtml(
      String(resp.message)
    )}</div>`
  }

  const name = tmpl.name
  const data = resp.data as Record<string, unknown> | Array<unknown> | undefined

  const asChart = (payload?: unknown) =>
    payload as {
      id?: number
      title?: string
      artist?: string
      version?: string
      cover?: string
      mode?: number
      finish?: boolean
      condition?: string
    }

  const asUser = (payload?: unknown) =>
    payload as { uid?: number; username?: string; avatar?: string }

  if (name === '_login') {
    return `<div class="wiki-template-card wiki-template-login">${escapeHtml(
      t('wiki.template.login')
    )}</div>`
  }

  if (name === '_user') {
    const u = asUser(data)
    if (!u) return ''
    const safeUid = parsePositiveIntId(u.uid)
    const avatar = safeUid
      ? `<img class="wiki-template-user-avatar" src="${escapeHtml(
          avatarUidUrl(safeUid)
        )}" alt="${escapeHtml(
          String(u.username ?? '')
        )}" data-fallback-uid="${safeUid}" loading="lazy" referrerpolicy="no-referrer">`
      : `<span class="avatar-img" aria-hidden="true"></span>`
    const hrefAttr = safeUid ? ` href="/player/${safeUid}"` : ''
    return `<a class="wiki-template-card"${hrefAttr}>${avatar}<strong style="font-size:14px">${escapeHtml(
      String(u.username ?? '')
    )}</strong></a>`
  }

  if (name === '_chart' || name === '_activity' || name === '_event') {
    const c = asChart(data)
    if (!c) return ''
    const finish = c.finish
      ? `<span class="pill-tag is-ink">${escapeHtml(t('wiki.template.finish'))}</span>`
      : ''
    const condition = tmpl.params.condition
      ? `<div style="font-size:12px;color:var(--ink-500);margin-block-start:3px">${escapeHtml(
          tmpl.params.condition
        )}</div>`
      : ''
    const cover = coverUrl(c.cover ? String(c.cover) : undefined)
    const safeChartId = parsePositiveIntId(c.id)
    const link = safeChartId ? ` href="/chart/${safeChartId}"` : ''
    return `<a class="wiki-template-card"${link}><img class="wiki-template-chart-cover" src="${escapeHtml(
      cover
    )}" alt="${escapeHtml(
      String(c.title ?? '')
    )}" loading="lazy" referrerpolicy="no-referrer" /><div style="min-inline-size:0;flex:1"><strong style="display:block;font-size:14.5px;color:var(--ink-900)">${escapeHtml(
      String(c.title ?? '')
    )}</strong><div style="font-size:12.5px;color:var(--ink-500)">${escapeHtml(
      String(c.artist ?? '')
    )} · ${escapeHtml(String(c.version ?? ''))}</div>${condition}</div>${finish}</a>`
  }

  if (name === '_grouplist') {
    const group = data as {
      groupId?: number
      users?: Array<{ uid?: number; username?: string }>
    }
    if (!group || !Array.isArray(group.users) || !group.users.length) {
      return `<div class="wiki-template-placeholder wiki-template-warning">${escapeHtml(
        t('wiki.template.empty')
      )}</div>`
    }
    const items = group.users
      .map((u) => {
        const safeUid = parsePositiveIntId(u.uid)
        return `<li>${escapeHtml(String(u.username ?? ''))}${safeUid ? ` (UID ${safeUid})` : ''}</li>`
      })
      .join('')
    const safeGroupId = parsePositiveIntId(group.groupId)
    return `<div class="wiki-template-card" style="flex-direction:column;align-items:flex-start;gap:8px"><strong style="font-size:14px">${escapeHtml(
      t('wiki.template.group', { id: safeGroupId ?? '' })
    )}</strong><ul style="margin:0;padding-inline-start:18px;font-size:13px;color:var(--ink-700)">${items}</ul></div>`
  }

  if (name === '_eventsum') {
    const list = Array.isArray(data)
      ? (data as Array<{ uid?: number; username?: string; total?: number }>)
      : []
    if (!list.length) {
      return `<div class="wiki-template-placeholder wiki-template-warning">${escapeHtml(
        t('wiki.template.empty')
      )}</div>`
    }
    let max = 1
    for (const entry of list) {
      const val = Number(entry.total)
      if (Number.isFinite(val) && val > max) max = val
    }
    const rows = list
      .map((item, index) => {
        const numericTotal = Number(item.total)
        const safeTotal = Number.isFinite(numericTotal) ? numericTotal : 0
        const percent = Math.min(100, Math.max(0, Math.round((safeTotal / max) * 100)))
        const safeUid = parsePositiveIntId(item.uid)
        const displayName = escapeHtml(
          String(item.username ?? (safeUid ? `#${safeUid}` : '-'))
        )
        const rank = index + 1
        const avatar = safeUid
          ? `<img class="avatar-img avatar-sm" style="margin:0" src="${escapeHtml(
              avatarUidUrl(safeUid)
            )}" alt="${displayName}" data-fallback-uid="${safeUid}" loading="lazy" referrerpolicy="no-referrer">`
          : `<span class="avatar-img avatar-sm" aria-hidden="true"></span>`
        const label = safeUid
          ? `<a href="/player/${safeUid}" style="text-decoration:none;color:var(--ink-900);font-weight:500">${displayName}</a>`
          : `<span>${displayName}</span>`
        return `<div class="ranking-bar-row" style="box-shadow:none;background:var(--surface)"><span class="rank-circle${
          rank === 1 ? ' is-top' : ''
        }">${rank}</span><div class="table-player-cell">${avatar}${label}</div><div class="ranking-bar-track"><div class="ranking-bar-fill" style="inline-size:${percent}%"></div></div><strong class="num" style="text-align:right">${escapeHtml(
          String(safeTotal)
        )}</strong></div>`
      })
      .join('')
    return `<div style="display:flex;flex-direction:column;gap:10px;padding:16px;border-radius:18px;background:var(--canvas)"><strong style="font-size:14.5px;color:var(--ink-900)">${escapeHtml(
      t('wiki.template.eventsum')
    )}</strong><div class="ranking-bars-list">${rows}</div></div>`
  }

  if (
    name === '_event3' ||
    name === '_vote' ||
    name === '_voted' ||
    name === '_level'
  ) {
    return `<div class="wiki-template-placeholder wiki-template-warning">${escapeHtml(
      t('wiki.template.unsupported')
    )}</div>`
  }

  return `<div class="wiki-template-placeholder wiki-template-warning">${escapeHtml(
    t('wiki.template.unknown')
  )}</div>`
}

export const applyTemplateHtml = (
  html: string,
  templateBlocks: Array<string | undefined>
) => {
  if (!templateBlocks.length) return html
  if (typeof DOMParser === 'undefined') return html
  const parser = new DOMParser()
  const doc = parser.parseFromString(html, 'text/html')
  templateBlocks.forEach((fragment, idx) => {
    if (!fragment) return
    const target = doc.querySelector(`[data-template-idx="${idx}"]`)
    if (target) {
      const fragDoc = parser.parseFromString(fragment, 'text/html')
      target.textContent = ''
      Array.from(fragDoc.body.childNodes).forEach((child) => {
        target.appendChild(doc.importNode(child, true))
      })
      target.classList.add('wiki-template-loaded')
    }
  })
  return doc.body.innerHTML
}
