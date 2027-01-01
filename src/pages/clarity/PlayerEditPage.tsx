import '../../styles/dan.css'
import '../../styles/profile-edit.css'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react'
import {
  deletePlayerBanner,
  fetchPlayerAchievements,
  fetchPlayerActivity,
  fetchPlayerCharts,
  fetchPlayerImageUpload,
  fetchPlayerInfo,
  fetchPlayerLabels,
  fetchPlayerRecentScores,
  finishImageUpload,
  getSession,
  savePlayerInfo,
  type RespPlayerAchieveItem,
  type RespPlayerActivityItem,
  type RespPlayerChartItem,
  type RespPlayerInfoData,
  type RespPlayerLabelItem,
  type RespPlayerRecentScoreItem,
} from '../../network/api'
import { buyStoreItem, fetchMyItems } from '../../network/pageContent'
import { fetchUserPageWiki, saveUserPageWiki } from '../../network/pageWeb'
import { useI18n } from '../../i18n'
import { Link, useRouter } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { useFeatureFlag } from '../../config/features'
import { avatarUrl, playerBannerUrl, playerRingUrl } from '../../utils/formatters'
import { chartStatsForMode, regionMap } from '../../utils/profile'
import { asArray, num } from '../../utils/data'
import { payloadOf } from '../../utils/response'
import { localizeStoreItem } from '../../utils/serverText'
import {
  applyServerDanVisibility,
  areProfileLayoutsEqual,
  createDefaultProfileLayout,
  inferBackendTabFromLayout,
  resetProfileLayout,
  saveProfileLayout,
  type ProfileModuleItem,
} from '../../utils/profileLayout'
import { useProfileLayout } from '../../hooks/useProfileLayout'
import { useDanSets } from '../../components/useDanSets'
import {
  CUSTOM_BANNER_ITEM_ID,
  resolveBannerEntitlement,
  resolveRenameCostInfo,
  type StoreItemLike,
} from '../../utils/storeItems'
import {
  decodeUploadSaveKey,
  isSafeUploadUrl,
  MAX_AVATAR_COVER_BYTES,
  MAX_BANNER_BYTES,
  sanitizeHtml,
  validateUploadImage,
} from '../../utils/security'
import { wikiToHtml } from '../../utils/wikiRender'
import { invalidatePlayerBanner, seedPlayerRing } from '../../hooks/usePlayerBanners'
import { postFileToOSS } from '../../lib/ossUpload'
import { ct } from '../../utils/clarityText'
import { vt } from '../../utils/v3Text'
import AvatarImage from '../../components/AvatarImage'
import ClarityDialog from '../../components/ClarityDialog'
import ProfileModuleManager, {
  type PreviewAchieveItem,
  type ProfileModulePreviewData,
} from '../../components/ProfileModuleManager'
import {
  ClarityDatePicker,
  ClaritySegmented,
  ClaritySelect,
} from '../../components/ClarityFormControls'

type EditTab = 'general' | 'media' | 'bio' | 'modules'

const BIO_TOOLBAR: Array<[string, string]> = [
  ['bold', 'B'],
  ['italic', 'I'],
  ['h1', 'H1'],
  ['h2', 'H2'],
  ['h3', 'H3'],
  ['list', 'List'],
  ['img', 'Img'],
  ['link', 'Link'],
  ['table', 'Table'],
]

const parseTabParam = (search: string, allowModules: boolean): EditTab => {
  const raw = (new URLSearchParams(search).get('tab') ?? '').trim().toLowerCase()
  if (raw === 'privacy') return allowModules ? 'modules' : 'general'
  if (raw === 'media' || raw === 'bio' || raw === 'general') return raw
  if (raw === 'modules') return allowModules ? 'modules' : 'general'
  return 'general'
}

const formatBirthInput = (raw?: number): string => {
  if (!raw || !Number.isFinite(raw)) return ''
  const ms = raw <= 10_000_000_000 ? raw * 1000 : raw
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const formatBirthPayload = (val: string): string | undefined => {
  const trimmed = val.trim()
  if (!trimmed) return undefined
  const [y, m, d] = trimmed.split('-').map((p) => Number(p))
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return undefined
  return `${y}-${m}-${d}`
}

const formatShortDate = (raw?: string): string => {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return ''
  const m = trimmed.match(/^(\d{4}-\d{1,2}-\d{1,2})/)
  return m ? m[1] : trimmed
}

const fillTemplate = (tpl: string, vars: Record<string, string | number>): string =>
  tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) =>
    vars[k] !== undefined ? String(vars[k]) : `{{${k}}}`,
  )

const extractRecentList = (
  data?: RespPlayerRecentScoreItem[] | { data?: RespPlayerRecentScoreItem[]; list?: RespPlayerRecentScoreItem[] },
): RespPlayerRecentScoreItem[] => {
  if (!data) return []
  if (Array.isArray(data)) return data
  return data.data ?? data.list ?? []
}

const normalizePreviewAchieves = (rawList: RespPlayerAchieveItem[]): PreviewAchieveItem[] => {
  const seen = new Set<string>()
  const out: PreviewAchieveItem[] = []
  for (const item of rawList) {
    const meta = item.achieve
    const id = Number(item.achieve_id ?? meta?.id ?? item.id ?? 0)
    const name = (meta?.name ?? item.name ?? '').trim() || `#${id}`
    const desc = (meta?.desc ?? item.desc ?? '').trim()
    const cover = meta?.cover ?? item.cover ?? ''
    const type = Number(meta?.type ?? item.type ?? 3)
    const key = id > 0 ? String(id) : `${name}-${type}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ id, name, desc, cover, type })
  }
  return out
}

export function PlayerEditPage() {
  const { lang, t } = useI18n()
  const { location, navigate } = useRouter()
  const {
    isLoggedIn,
    uid: sessionUid,
    openAuth,
    updateUserName,
  } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()
  const profileModuleLayoutEnabled = useFeatureFlag('profileModuleLayout')
  const danFeatureEnabled = useFeatureFlag('danCertification')

  const fmt = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const base = ct(lang, key)
      return vars ? fillTemplate(base, vars) : base
    },
    [lang],
  )

  const [activeTab, setActiveTab] = useState<EditTab>(() =>
    parseTabParam(location.search, profileModuleLayoutEnabled),
  )

  useEffect(() => {
    const parsed = parseTabParam(location.search, profileModuleLayoutEnabled)
    setActiveTab(parsed)
    const rawParam = (new URLSearchParams(location.search).get('tab') ?? '').trim().toLowerCase()
    if (!profileModuleLayoutEnabled && (rawParam === 'modules' || rawParam === 'privacy')) {
      navigate(location.pathname, { replace: true })
    }
  }, [location.pathname, location.search, navigate, profileModuleLayoutEnabled])

  const selectTab = useCallback(
    (next: EditTab) => {
      setActiveTab(next)
      const params = new URLSearchParams(location.search)
      if (next === 'general') params.delete('tab')
      else params.set('tab', next)
      const qs = params.toString()
      const target = `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`
      if (`${location.pathname}${location.search}${location.hash}` !== target) {
        navigate(target, { replace: true })
      }
    },
    [location.hash, location.pathname, location.search, navigate],
  )

  const [info, setInfo] = useState<RespPlayerInfoData | undefined>()
  const [showDan, setShowDan] = useState(true)
  const [defaultTab, setDefaultTab] = useState<number>(3)
  const [storeItems, setStoreItems] = useState<StoreItemLike[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  // General tab form fields
  const [name, setName] = useState('')
  const [gender, setGender] = useState('1')
  const [area, setArea] = useState('0')
  const [birth, setBirth] = useState('')

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveErrorNeedsStore, setSaveErrorNeedsStore] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState('')

  // Module layout save state
  const [moduleSaving, setModuleSaving] = useState(false)
  const [moduleSaveError, setModuleSaveError] = useState('')

  // Media tab state (Avatar + Ring + Banner)
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState('')
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [avatarDragOver, setAvatarDragOver] = useState(false)
  const [ringBroken, setRingBroken] = useState(false)

  const [bannerFile, setBannerFile] = useState<File | null>(null)
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState('')
  const [bannerUploading, setBannerUploading] = useState(false)
  const [bannerDeleting, setBannerDeleting] = useState(false)
  const [bannerDragOver, setBannerDragOver] = useState(false)
  const [bannerImgFailed, setBannerImgFailed] = useState(false)

  const [bannerBuyOpen, setBannerBuyOpen] = useState(false)
  const [bannerBuying, setBannerBuying] = useState(false)
  const [bannerBuyError, setBannerBuyError] = useState('')
  const pendingBannerFileRef = useRef<File | null>(null)

  const [mediaNotice, setMediaNotice] = useState<{
    tone: 'error' | 'success'
    text: string
  } | null>(null)

  // Inline Bio / Wiki tab state (also shared with WYSIWYG Bio module preview)
  const [bioContent, setBioContent] = useState('')
  const [bioOriginal, setBioOriginal] = useState('')
  const [bioLoading, setBioLoading] = useState(false)
  const [bioLoadError, setBioLoadError] = useState('')
  const [bioReloadTick, setBioReloadTick] = useState(0)
  const [bioLoadedUid, setBioLoadedUid] = useState<number | null>(null)
  const [bioMode, setBioMode] = useState<'edit' | 'preview'>('edit')
  const [bioSaving, setBioSaving] = useState(false)
  const [bioError, setBioError] = useState('')
  const [bioSuccess, setBioSuccess] = useState('')

  // Live module preview datasets (fetched independently per module so fast/cached feeds never wait)
  const [previewLoadedUid, setPreviewLoadedUid] = useState<number | null>(null)
  const [previewLoadingMap, setPreviewLoadingMap] = useState<{
    recent: boolean
    activity: boolean
    badges: boolean
    achievements: boolean
    charts: boolean
  }>({
    recent: false,
    activity: false,
    badges: false,
    achievements: false,
    charts: false,
  })
  const [previewScores, setPreviewScores] = useState<RespPlayerRecentScoreItem[]>([])
  const [previewActivities, setPreviewActivities] = useState<RespPlayerActivityItem[]>([])
  const [previewLabels, setPreviewLabels] = useState<RespPlayerLabelItem[]>([])
  const [previewAchieves, setPreviewAchieves] = useState<PreviewAchieveItem[]>([])
  const [previewCharts, setPreviewCharts] = useState<RespPlayerChartItem[]>([])

  const avatarInputRef = useRef<HTMLInputElement>(null)
  const bannerInputRef = useRef<HTMLInputElement>(null)
  const bioTextareaRef = useRef<HTMLTextAreaElement>(null)
  const bioAutoHeightRef = useRef<string>('')
  const bioUserResizedRef = useRef(false)
  const accountEpochRef = useRef(0)
  const infoRef = useRef<RespPlayerInfoData | undefined>(info)
  infoRef.current = info
  const saveLockRef = useRef(false)

  // Prefer live session UID so switching accounts never briefly resolves to stale `info.uid`
  const effectiveUid = (sessionUid && sessionUid > 1 ? sessionUid : undefined) ?? info?.uid
  const rawSavedLayout = useProfileLayout(effectiveUid, profileModuleLayoutEnabled)

  // Keep `dan` module visibility strictly synchronized with server `info.showDanCertification`
  const serverDanVisibility = info && info.uid === effectiveUid ? info.showDanCertification : undefined
  const syncedSavedModules = useMemo(
    () => applyServerDanVisibility(rawSavedLayout.modules, serverDanVisibility),
    [rawSavedLayout.modules, serverDanVisibility],
  )

  // Lift module draft state so switching tabs (e.g. "Edit Bio") never discards unsaved edits,
  // while avoiding wiping unsaved drafts when unrelated `info` fields (avatar/banner/general) update.
  const [moduleDraft, setModuleDraft] = useState<ProfileModuleItem[]>(() => [...syncedSavedModules])
  const prevSavedModulesRef = useRef<{
    uid: number | undefined
    modules: readonly ProfileModuleItem[]
  }>({ uid: effectiveUid, modules: syncedSavedModules })
  useEffect(() => {
    const prev = prevSavedModulesRef.current
    if (prev.uid !== effectiveUid || !areProfileLayoutsEqual(prev.modules, syncedSavedModules)) {
      prevSavedModulesRef.current = { uid: effectiveUid, modules: syncedSavedModules }
      setModuleDraft([...syncedSavedModules])
    }
  }, [effectiveUid, syncedSavedModules])

  const danPreviewReqUid =
    danFeatureEnabled && activeTab === 'modules' ? effectiveUid : undefined
  const { sets: danSets, state: danState } = useDanSets(danPreviewReqUid)

  useEffect(() => {
    document.title = `${t('player.edit.title')} · Malody V`
  }, [t])

  const refreshStoreAndBalance = useCallback(async () => {
    const session = getSession()
    if (!session || session.uid <= 1) return
    const epoch = accountEpochRef.current
    const [itemsResp, infoResp] = await Promise.all([
      fetchMyItems().catch(() => undefined),
      fetchPlayerInfo({ uid: session.uid }).catch(() => undefined),
    ])
    if (epoch !== accountEpochRef.current) return
    if (itemsResp) {
      setStoreItems(asArray<StoreItemLike>(payloadOf(itemsResp)))
    }
    if (infoResp && infoResp.code === 0) {
      const data = infoResp.data ?? (infoResp as unknown as RespPlayerInfoData)
      setInfo((prev) => ({ ...(prev ?? {}), ...data, uid: data.uid ?? session.uid }))
    }
  }, [])

  useEffect(() => {
    accountEpochRef.current += 1
    saveLockRef.current = false
    setSaving(false)
    setModuleSaving(false)
    setBioSaving(false)
    setAvatarUploading(false)
    setBannerUploading(false)
    setBannerDeleting(false)
    setBannerBuying(false)
    setAvatarFile(null)
    setBannerFile(null)
    if (avatarInputRef.current) avatarInputRef.current.value = ''
    if (bannerInputRef.current) bannerInputRef.current.value = ''
    setSaveError('')
    setSaveErrorNeedsStore(false)
    setSaveSuccess('')
    setMediaNotice(null)
    setInfo(undefined)
    setBioContent('')
    setBioOriginal('')
    setPreviewScores([])
    setPreviewActivities([])
    setPreviewLabels([])
    setPreviewAchieves([])
    setPreviewCharts([])
    setBannerBuyOpen(false)
    setBannerBuyError('')
    pendingBannerFileRef.current = null
    setBioLoadedUid(null)
    setPreviewLoadedUid(null)
    setBioLoading(false)
    setBioLoadError('')
    setPreviewLoadingMap({
      recent: false,
      activity: false,
      badges: false,
      achievements: false,
      charts: false,
    })
    setBioError('')
    setBioSuccess('')
    setModuleSaveError('')

    if (!isLoggedIn) {
      setLoading(false)
      setInfo(undefined)
      setStoreItems([])
      setName('')
      setGender('1')
      setArea('0')
      setBirth('')
      setAvatarFile(null)
      setBannerFile(null)
      setSaveError('')
      setSaveErrorNeedsStore(false)
      setSaveSuccess('')
      setMediaNotice(null)
      setNeedsSignIn(true)
      setLoadError(t('player.edit.login'))
      return
    }

    const session = getSession()
    if (!session || session.uid === 1) {
      setLoading(false)
      setInfo(undefined)
      setStoreItems([])
      setNeedsSignIn(true)
      setLoadError(t('player.edit.login'))
      return
    }

    let cancelled = false
    setLoading(true)
    setNeedsSignIn(false)
    setLoadError('')

    Promise.all([
      fetchPlayerInfo({ uid: session.uid }),
      fetchMyItems().catch(() => undefined),
    ])
      .then(([resp, itemsResp]) => {
        if (cancelled) return
        if (resp.code !== 0) {
          setLoadError(t('player.edit.error.load'))
          return
        }
        const data = resp.data ?? (resp as unknown as RespPlayerInfoData)
        setShowDan(data.showDanCertification !== 0)
        setDefaultTab(typeof data.tab === 'number' && data.tab >= 0 && data.tab <= 3 ? data.tab : 3)
        setInfo({ ...data, uid: data.uid ?? session.uid })
        seedPlayerRing(data.uid ?? session.uid, data.ring)
        setName(data.name ?? data.username ?? '')
        const g = data.gender
        setGender(g === 1 || g === 2 || g === 3 ? String(g) : '1')
        setArea(String(data.area ?? data.country ?? 0))
        setBirth(formatBirthInput(data.birth))
        if (itemsResp) {
          setStoreItems(asArray<StoreItemLike>(payloadOf(itemsResp)))
        }
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setLoadError(t('player.edit.error.load'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [isLoggedIn, sessionUid, reloadTick]) // eslint-disable-line react-hooks/exhaustive-deps

  // Lazy-load userpage Wiki bio when opening Bio OR Modules tab.
  // Use a stable boolean (`needBio`) so switching between Bio <-> Modules never cancels an in-flight fetch.
  const needBio = activeTab === 'bio' || activeTab === 'modules'
  useEffect(() => {
    if (!needBio || !effectiveUid || bioLoadedUid === effectiveUid) {
      return
    }
    let cancelled = false
    setBioLoading(true)
    setBioLoadError('')
    setBioError('')
    fetchUserPageWiki(effectiveUid)
      .then((resp) => {
        if (cancelled) return
        const rec = ((resp as { data?: unknown })?.data ?? resp ?? {}) as Record<string, unknown>
        const raw = String(rec.content ?? rec.wiki ?? '')
        setBioContent(raw)
        setBioOriginal(raw)
        setBioLoadedUid(effectiveUid)
      })
      .catch(() => {
        if (!cancelled) setBioLoadError(ct(lang, 'player.edit.bio.loadError'))
      })
      .finally(() => {
        if (!cancelled) setBioLoading(false)
      })
    return () => {
      cancelled = true
      setBioLoading(false)
    }
  }, [needBio, effectiveUid, bioLoadedUid, bioReloadTick, lang])

  // Auto-fit Bio textarea default height in browsers without CSS `field-sizing: content`
  // while keeping manual vertical drag-resize (`resize: vertical`) fully functional.
  useLayoutEffect(() => {
    if (loading || Boolean(loadError) || activeTab !== 'bio' || bioMode !== 'edit' || bioLoading) {
      bioUserResizedRef.current = false
      bioAutoHeightRef.current = ''
      return
    }
    const el = bioTextareaRef.current
    if (!el) return
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content')) {
      return
    }
    if (bioUserResizedRef.current) return
    el.style.height = 'auto'
    const nextHeight = `${Math.max(180, el.scrollHeight + 2)}px`
    el.style.height = nextHeight
    bioAutoHeightRef.current = nextHeight
  }, [loading, loadError, activeTab, bioMode, bioLoading, bioContent])

  // Reset manual-resize flag when switching users or reloading bio
  useEffect(() => {
    bioUserResizedRef.current = false
    bioAutoHeightRef.current = ''
  }, [bioLoadedUid])

  // Lazy-load live module preview feeds independently per module when opening Modules tab.
  // Each card hydrates progressively as soon as its own feed resolves, with AbortController cleanup
  // so switching tabs or updating profile info can never leave a module stuck in a skeleton state.
  const infoReadyForUid = Boolean(effectiveUid && info?.uid === effectiveUid)
  useEffect(() => {
    if (activeTab !== 'modules' || loading || !effectiveUid || !infoReadyForUid || previewLoadedUid === effectiveUid) {
      return
    }

    const currentInfo = infoRef.current

    let cancelled = false
    let hadFailure = false
    const controller = new AbortController()
    const { signal } = controller

    const inlineLabels = Array.isArray(currentInfo?.labels) ? currentInfo.labels : undefined
    const inlineAchCount =
      typeof currentInfo?.achievementCount === 'number' && Number.isFinite(currentInfo.achievementCount)
        ? currentInfo.achievementCount
        : undefined
    const needBadgesFetch = inlineLabels === undefined
    const needAchFetch = inlineAchCount !== 0

    if (inlineLabels !== undefined) {
      setPreviewLabels(inlineLabels)
    }
    if (!needAchFetch) {
      setPreviewAchieves([])
    }

    setPreviewLoadingMap({
      recent: true,
      activity: true,
      badges: needBadgesFetch,
      achievements: needAchFetch,
      charts: true,
    })

    let remaining = 3 + (needBadgesFetch ? 1 : 0) + (needAchFetch ? 1 : 0)
    const markFeedDone = (key: 'recent' | 'activity' | 'badges' | 'achievements' | 'charts') => {
      if (cancelled) return
      setPreviewLoadingMap((prev) => (prev[key] ? { ...prev, [key]: false } : prev))
      remaining -= 1
      if (remaining <= 0 && !hadFailure) {
        setPreviewLoadedUid(effectiveUid)
      }
    }

    fetchPlayerRecentScores({ uid: effectiveUid }, { priority: 'normal', signal })
      .then((resp) => {
        if (cancelled) return
        if (resp?.code !== 0) hadFailure = true
        setPreviewScores(resp?.code === 0 ? extractRecentList(resp.data) : [])
      })
      .catch(() => {
        if (!cancelled) {
          hadFailure = true
          setPreviewScores([])
        }
      })
      .finally(() => markFeedDone('recent'))

    fetchPlayerActivity({ uid: effectiveUid }, { priority: 'normal', signal })
      .then((resp) => {
        if (cancelled) return
        if (resp?.code !== 0) hadFailure = true
        setPreviewActivities(resp?.code === 0 ? (resp.data ?? []) : [])
      })
      .catch(() => {
        if (!cancelled) {
          hadFailure = true
          setPreviewActivities([])
        }
      })
      .finally(() => markFeedDone('activity'))

    if (needBadgesFetch) {
      fetchPlayerLabels({ uid: effectiveUid }, { priority: 'normal', signal })
        .then((resp) => {
          if (cancelled) return
          if (resp?.code !== 0) hadFailure = true
          setPreviewLabels(resp?.code === 0 ? (resp.data ?? []) : [])
        })
        .catch(() => {
          if (!cancelled) {
            hadFailure = true
            setPreviewLabels([])
          }
        })
        .finally(() => markFeedDone('badges'))
    }

    if (needAchFetch) {
      fetchPlayerAchievements({ uid: effectiveUid }, { priority: 'normal', signal })
        .then((resp) => {
          if (cancelled) return
          if (resp?.code !== 0) hadFailure = true
          const rawAch =
            resp?.code === 0 ? (resp.data?.list ?? resp.data?.achievements ?? []) : []
          setPreviewAchieves(normalizePreviewAchieves(rawAch))
        })
        .catch(() => {
          if (!cancelled) {
            hadFailure = true
            setPreviewAchieves([])
          }
        })
        .finally(() => markFeedDone('achievements'))
    }

    fetchPlayerCharts({ uid: effectiveUid }, { priority: 'normal', signal })
      .then((resp) => {
        if (cancelled) return
        if (resp?.code !== 0) hadFailure = true
        setPreviewCharts(resp?.code === 0 ? (resp.data ?? []) : [])
      })
      .catch(() => {
        if (!cancelled) {
          hadFailure = true
          setPreviewCharts([])
        }
      })
      .finally(() => markFeedDone('charts'))

    return () => {
      cancelled = true
      controller.abort()
      setPreviewLoadingMap({
        recent: false,
        activity: false,
        badges: false,
        achievements: false,
        charts: false,
      })
    }
  }, [activeTab, loading, effectiveUid, infoReadyForUid, previewLoadedUid]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!avatarFile) {
      setAvatarPreviewUrl('')
      return
    }
    const url = URL.createObjectURL(avatarFile)
    setAvatarPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [avatarFile])

  useEffect(() => {
    if (!bannerFile) {
      setBannerPreviewUrl('')
      return
    }
    const url = URL.createObjectURL(bannerFile)
    setBannerPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [bannerFile])

  const currentBannerSrc = playerBannerUrl(info?.banner ?? info?.banner_url ?? info?.bannerUrl)
  const activeBannerSrc = bannerPreviewUrl || currentBannerSrc
  const ringSrc = playerRingUrl(info?.ring)

  useEffect(() => {
    setBannerImgFailed(false)
  }, [activeBannerSrc])

  useEffect(() => {
    setRingBroken(false)
  }, [ringSrc])

  const bannerEntitlement = useMemo(
    () => resolveBannerEntitlement(storeItems),
    [storeItems],
  )
  const bannerItemLocalized = useMemo(() => {
    const it = bannerEntitlement.itemRow?.item ?? bannerEntitlement.itemRow
    return localizeStoreItem(lang, {
      id: CUSTOM_BANNER_ITEM_ID,
      name: it?.name,
      detail: it?.detail,
    })
  }, [bannerEntitlement.itemRow, lang])

  const renameCost = useMemo(
    () => resolveRenameCostInfo(storeItems, info?.gold),
    [storeItems, info?.gold],
  )

  const originalName = (info?.name ?? info?.username ?? '').trim()
  const originalGender = (() => {
    const g = info?.gender
    return g === 1 || g === 2 || g === 3 ? String(g) : '1'
  })()
  const originalArea = String(info?.area ?? info?.country ?? 0)
  const originalBirth = formatBirthInput(info?.birth)
  const originalDan = info?.showDanCertification !== 0
  const originalTab =
    typeof info?.tab === 'number' && info.tab >= 0 && info.tab <= 3 ? info.tab : 3

  const trimmedName = name.trim()
  const isNameChanged = Boolean(trimmedName && originalName && trimmedName !== originalName)
  const isGeneralDirty =
    trimmedName !== originalName ||
    gender !== originalGender ||
    area !== originalArea ||
    birth !== originalBirth ||
    (!profileModuleLayoutEnabled &&
      ((info?.showDanCertification !== undefined && showDan !== originalDan) ||
        defaultTab !== originalTab))
  const isBioDirty = bioLoadedUid === effectiveUid && bioContent !== bioOriginal

  const currentGold = renameCost.currentGold
  const bannerShortfall =
    bannerEntitlement.price !== undefined && currentGold !== undefined
      ? Math.max(0, bannerEntitlement.price - currentGold)
      : 0
  const bannerInsufficientGold = bannerShortfall > 0

  const mapSaveError = (code: number) => {
    if (code === -1) {
      if (
        renameCost.known &&
        !renameCost.willUseCard &&
        renameCost.price !== undefined &&
        renameCost.currentGold !== undefined &&
        renameCost.goldShortfall !== undefined &&
        renameCost.goldShortfall > 0
      ) {
        return fmt('player.edit.rename.insufficient', {
          price: renameCost.price.toLocaleString(),
          gold: renameCost.currentGold.toLocaleString(),
          shortfall: renameCost.goldShortfall.toLocaleString(),
        })
      }
      return t('player.edit.error.gold')
    }
    if (code === -2) return t('player.edit.error.invalid')
    if (code === -3) return t('player.edit.error.name')
    if (code === -4) return t('player.edit.error.cooldown')
    if (code === -5) return t('player.edit.error.duplicate')
    return t('player.edit.error.save')
  }

  const resetGeneralForm = () => {
    setName(originalName)
    setGender(originalGender)
    setArea(originalArea)
    setBirth(originalBirth)
    setShowDan(originalDan)
    setDefaultTab(originalTab)
    setSaveError('')
    setSaveErrorNeedsStore(false)
    setSaveSuccess('')
  }

  const stageAvatarFile = (file: File | null) => {
    setMediaNotice(null)
    if (!file) {
      setAvatarFile(null)
      if (avatarInputRef.current) avatarInputRef.current.value = ''
      return
    }
    const check = validateUploadImage(file, MAX_AVATAR_COVER_BYTES)
    if (check !== 'ok') {
      const msg =
        check === 'size'
          ? ct(lang, 'security.imageTooLarge').replace(
              '{{mb}}',
              String(Math.round(MAX_AVATAR_COVER_BYTES / (1024 * 1024))),
            )
          : ct(lang, 'player.edit.image.invalidType')
      setMediaNotice({ tone: 'error', text: msg })
      if (avatarInputRef.current) avatarInputRef.current.value = ''
      return
    }
    setAvatarFile(file)
  }

  const stageBannerFile = (file: File | null) => {
    setMediaNotice(null)
    if (!file) {
      setBannerFile(null)
      if (bannerInputRef.current) bannerInputRef.current.value = ''
      return
    }
    const check = validateUploadImage(file, MAX_BANNER_BYTES)
    if (check !== 'ok') {
      const msg =
        check === 'size'
          ? ct(lang, 'security.imageTooLarge').replace(
              '{{mb}}',
              String(Math.round(MAX_BANNER_BYTES / (1024 * 1024))),
            )
          : ct(lang, 'player.edit.image.invalidType')
      setMediaNotice({ tone: 'error', text: msg })
      if (bannerInputRef.current) bannerInputRef.current.value = ''
      return
    }
    setBannerFile(file)
  }

  const openBannerPurchaseGuide = (pendingFile: File | null = null) => {
    pendingBannerFileRef.current = pendingFile
    setBannerBuyError('')
    setBannerBuyOpen(true)
  }

  const requestBannerPicker = () => {
    if (bannerUploading || bannerDeleting) return
    if (bannerEntitlement.known && !bannerEntitlement.hasEntitlement) {
      openBannerPurchaseGuide(null)
      return
    }
    bannerInputRef.current?.click()
  }

  const handleBannerDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setBannerDragOver(false)
    if (bannerUploading || bannerDeleting) return
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    if (bannerEntitlement.known && !bannerEntitlement.hasEntitlement) {
      openBannerPurchaseGuide(file)
      return
    }
    stageBannerFile(file)
  }

  const handleAvatarDrop = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setAvatarDragOver(false)
    if (avatarUploading) return
    const file = e.dataTransfer.files?.[0]
    if (file) stageAvatarFile(file)
  }

  const handleQuickBuyBanner = async () => {
    if (bannerBuying || bannerInsufficientGold) return
    setBannerBuyError('')

    const session = getSession()
    if (!session || session.uid === 1) {
      setBannerBuyOpen(false)
      openAuth('signin')
      return
    }

    const epoch = accountEpochRef.current
    setBannerBuying(true)
    try {
      const resp = await buyStoreItem(CUSTOM_BANNER_ITEM_ID)
      if (epoch !== accountEpochRef.current) return
      const code =
        typeof resp === 'object' && resp !== null && resp.code !== undefined
          ? Number(resp.code)
          : -1
      if (code !== 0) {
        const msg =
          code === -4
            ? vt(lang, 'store.alreadyOwned')
            : code === -3
              ? vt(lang, 'store.goldNotEnough')
              : code === -2
                ? t('Operation failed')
                : vt(lang, 'common.internalError')
        setBannerBuyError(msg)
        toast(msg, 'error')
        if (code === -4 || code === -3) {
          await refreshStoreAndBalance()
          if (epoch !== accountEpochRef.current) return
          if (code === -4) setBannerBuyOpen(false)
        }
        return
      }
      const spent = num(resp?.data?.price ?? resp?.price, bannerEntitlement.price ?? 0)
      toast(vt(lang, 'store.buySuccess', { price: spent.toLocaleString() }), 'success')
      const fallbackExpire = new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10)
      setStoreItems((prev) =>
        prev.map((row) =>
          num((row.item ?? row).id, 0) === CUSTOM_BANNER_ITEM_ID
            ? { ...row, endtime_str: fallbackExpire, buy: { count: 0, endtime_str: fallbackExpire } }
            : row,
        ),
      )
      await refreshStoreAndBalance()
      if (epoch !== accountEpochRef.current) return
      setBannerBuyOpen(false)
      setMediaNotice({ tone: 'success', text: ct(lang, 'player.banner.unlockedNow') })
      if (pendingBannerFileRef.current) {
        const queued = pendingBannerFileRef.current
        pendingBannerFileRef.current = null
        stageBannerFile(queued)
      }
    } catch {
      if (epoch === accountEpochRef.current) {
        const msg = vt(lang, 'common.internalError')
        setBannerBuyError(msg)
        toast(msg, 'error')
      }
    } finally {
      if (epoch === accountEpochRef.current) setBannerBuying(false)
    }
  }

  const handleSaveGeneral = async (e: FormEvent) => {
    e.preventDefault()
    if (saving || saveLockRef.current || !info) return
    setSaveError('')
    setSaveErrorNeedsStore(false)
    setSaveSuccess('')

    const epoch = accountEpochRef.current
    const session = getSession()
    if (!session || session.uid <= 1) {
      setSaveError(t('player.edit.login'))
      openAuth('signin')
      return
    }
    if (info.uid !== session.uid) {
      setSaveError(t('player.edit.error.save'))
      return
    }
    const expectedUid = session.uid

    if (isNameChanged) {
      if (
        renameCost.known &&
        !renameCost.willUseCard &&
        renameCost.canAfford === false &&
        renameCost.price !== undefined &&
        renameCost.currentGold !== undefined &&
        renameCost.goldShortfall !== undefined
      ) {
        setSaveError(
          fmt('player.edit.rename.insufficient', {
            price: renameCost.price.toLocaleString(),
            gold: renameCost.currentGold.toLocaleString(),
            shortfall: renameCost.goldShortfall.toLocaleString(),
          }),
        )
        setSaveErrorNeedsStore(true)
        return
      }

      const confirmMsg = renameCost.willUseCard
        ? fmt('player.edit.rename.confirmCardMsg', {
            oldName: originalName,
            newName: trimmedName,
            count: renameCost.cardCount,
          })
        : renameCost.price !== undefined &&
            renameCost.currentGold !== undefined &&
            renameCost.goldAfter !== undefined
          ? fmt('player.edit.rename.confirmGoldMsg', {
              oldName: originalName,
              newName: trimmedName,
              price: renameCost.price.toLocaleString(),
              gold: renameCost.currentGold.toLocaleString(),
              after: renameCost.goldAfter.toLocaleString(),
            })
          : fmt('player.edit.rename.confirmGoldPlainMsg', {
              oldName: originalName,
              newName: trimmedName,
              price: renameCost.price !== undefined ? renameCost.price.toLocaleString() : '—',
            })

      const confirmLabel = renameCost.willUseCard
        ? ct(lang, 'player.edit.rename.confirmBtnCard')
        : renameCost.price !== undefined
          ? fmt('player.edit.rename.confirmBtnGold', { price: renameCost.price.toLocaleString() })
          : ct(lang, 'common.confirm')

      saveLockRef.current = true
      let ok = false
      try {
        ok = await confirm({
          title: ct(lang, 'player.edit.rename.confirmTitle'),
          message: confirmMsg,
          confirmLabel,
        })
      } finally {
        if (!ok) saveLockRef.current = false
      }
      if (!ok || epoch !== accountEpochRef.current) {
        saveLockRef.current = false
        return
      }
    } else {
      saveLockRef.current = true
    }

    const currentSession = getSession()
    if (!currentSession || currentSession.uid <= 1 || currentSession.uid !== expectedUid) {
      saveLockRef.current = false
      setSaveError(t('player.edit.login'))
      return
    }

    const nextDanField =
      info?.showDanCertification === undefined
        ? undefined
        : profileModuleLayoutEnabled
          ? (originalDan ? 1 : 0)
          : (showDan ? 1 : 0)
    const nextTabField = profileModuleLayoutEnabled ? originalTab : defaultTab

    setSaving(true)
    try {
      const resp = await savePlayerInfo({
        showDanCertification: nextDanField,
        tab: nextTabField,
        name: trimmedName || undefined,
        gender: Number(gender),
        area: Number(area),
        birth: formatBirthPayload(birth),
      })
      if (epoch !== accountEpochRef.current) return
      if (resp.code !== 0) {
        setSaveError(mapSaveError(resp.code))
        setSaveErrorNeedsStore(resp.code === -1)
        if (resp.code === -1) void refreshStoreAndBalance()
        return
      }
      let birthTs: number | undefined
      if (birth.trim()) {
        const [y, m, d] = birth.split('-').map(Number)
        if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
          birthTs = Math.floor(Date.UTC(y, m - 1, d) / 1000)
        }
      }
      setInfo((prev) =>
        prev
          ? {
              ...prev,
              name: trimmedName || prev.name,
              username: trimmedName || prev.username,
              gender: Number(gender),
              area: Number(area),
              birth: birthTs ?? prev.birth,
              showDanCertification: nextDanField,
              tab: nextTabField,
            }
          : prev,
      )
      if (trimmedName) updateUserName(trimmedName)
      if (isNameChanged) void refreshStoreAndBalance()
      setSaveSuccess(t('player.edit.saved'))
      toast(t('player.edit.saved'))
    } catch (err) {
      console.error(err)
      if (epoch === accountEpochRef.current) setSaveError(t('player.edit.error.save'))
    } finally {
      if (epoch === accountEpochRef.current) {
        saveLockRef.current = false
        setSaving(false)
      }
    }
  }

  /**
   * Persist module order & visibility:
   * - Real backend sync: updates `showDanCertification` (from Dan module switch) and `tab`
   *   (from top visible tab-compatible module) via `POST /player/info` using SAVED general fields
   *   so an unsaved nickname draft never triggers rename fees.
   * - Local layout sync: stores full 7-module order/visibility in localStorage.
   */
  const syncBackendModuleFields = useCallback(
    async (modules: ProfileModuleItem[]): Promise<boolean> => {
      if (!effectiveUid || !info || saveLockRef.current) return false
      setModuleSaveError('')

      const danMod = modules.find((m) => m.id === 'dan')
      const nextDanVisible = danMod ? danMod.visible : true
      const nextTab = inferBackendTabFromLayout(modules) ?? originalTab

      const danChanged = info.showDanCertification !== undefined && nextDanVisible !== originalDan
      const tabChanged = nextTab !== originalTab

      if (danChanged || tabChanged) {
        const session = getSession()
        if (!session || session.uid <= 1 || info.uid !== session.uid) {
          const msg = t('player.edit.login')
          setModuleSaveError(msg)
          openAuth('signin')
          return false
        }
        const epoch = accountEpochRef.current
        saveLockRef.current = true
        setModuleSaving(true)
        try {
          const resp = await savePlayerInfo({
            showDanCertification:
              info.showDanCertification === undefined
                ? undefined
                : nextDanVisible
                  ? 1
                  : 0,
            tab: nextTab,
            name: originalName || undefined,
            gender: Number(originalGender),
            area: Number(originalArea),
            birth: formatBirthPayload(originalBirth),
          })
          if (epoch !== accountEpochRef.current) return false
          if (resp.code !== 0) {
            const msg = mapSaveError(resp.code)
            setModuleSaveError(msg)
            toast(msg, 'error')
            return false
          }
          setShowDan(nextDanVisible)
          setDefaultTab(nextTab)
          setInfo((prev) =>
            prev
              ? {
                  ...prev,
                  showDanCertification:
                    prev.showDanCertification === undefined
                      ? undefined
                      : nextDanVisible
                        ? 1
                        : 0,
                  tab: nextTab,
                }
              : prev,
          )
        } catch (err) {
          console.error(err)
          if (epoch === accountEpochRef.current) {
            const msg = t('player.edit.error.save')
            setModuleSaveError(msg)
            toast(msg, 'error')
          }
          return false
        } finally {
          if (epoch === accountEpochRef.current) {
            saveLockRef.current = false
            setModuleSaving(false)
          }
        }
      }

      saveProfileLayout(effectiveUid, modules)
      return true
    },
    [
      effectiveUid,
      info,
      openAuth,
      originalArea,
      originalBirth,
      originalDan,
      originalGender,
      originalName,
      originalTab,
      t,
      toast,
    ], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const handleSaveLayout = useCallback(
    async (modules: ProfileModuleItem[]): Promise<boolean> => {
      const ok = await syncBackendModuleFields(modules)
      if (ok) toast(ct(lang, 'player.edit.modules.saved'), 'success')
      return ok
    },
    [lang, syncBackendModuleFields, toast],
  )

  const handleResetLayout = useCallback(async (): Promise<boolean> => {
    if (!effectiveUid) return false
    const defModules = createDefaultProfileLayout().modules
    const ok = await syncBackendModuleFields(defModules)
    if (!ok) return false
    resetProfileLayout(effectiveUid)
    toast(ct(lang, 'player.edit.modules.resetDone'), 'success')
    return true
  }, [effectiveUid, lang, syncBackendModuleFields, toast])

  const handleSaveBio = async () => {
    if (bioSaving || bioLoading || !effectiveUid || bioLoadedUid !== effectiveUid) return
    setBioError('')
    setBioSuccess('')

    const session = getSession()
    if (!session || session.uid <= 1 || session.uid !== effectiveUid) {
      setBioError(t('player.edit.login'))
      openAuth('signin')
      return
    }

    const epoch = accountEpochRef.current
    setBioSaving(true)
    try {
      await saveUserPageWiki(session.uid, bioContent)
      if (epoch !== accountEpochRef.current) return
      setBioOriginal(bioContent)
      setBioLoadedUid(session.uid)
      setBioSuccess(ct(lang, 'player.edit.bio.saved'))
      toast(ct(lang, 'player.edit.bio.saved'), 'success')
    } catch {
      if (epoch === accountEpochRef.current) {
        const msg = t('Failed to save, please try again later.')
        setBioError(msg)
        toast(msg, 'error')
      }
    } finally {
      if (epoch === accountEpochRef.current) setBioSaving(false)
    }
  }

  const insertBioSnippet = (type: string) => {
    const el = bioTextareaRef.current
    const start = el?.selectionStart ?? bioContent.length
    const end = el?.selectionEnd ?? bioContent.length
    const selected = bioContent.slice(start, end) || ' text '
    const snippets: Record<string, string> = {
      bold: `**${selected}**`,
      italic: `//${selected}//`,
      h1: `=${selected}=`,
      h2: `==${selected}==`,
      h3: `===${selected}===`,
      list: '* item 1\n* item 2',
      img: '[img:https://example.com/image.png]',
      link: '[https://example.com title]',
      table: '|-\n|! Title | Value |\n| A | B |',
    }
    const next = snippets[type] ?? selected
    setBioContent(bioContent.slice(0, start) + next + bioContent.slice(end))
    setBioSuccess('')
    setBioError('')
    window.requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + next.length, start + next.length)
    })
  }

  const handleAvatarUpload = async () => {
    if (avatarUploading) return
    setMediaNotice(null)

    if (!avatarFile) {
      setMediaNotice({ tone: 'error', text: t('player.edit.avatar.needFile') })
      return
    }
    const session = getSession()
    if (!session || session.uid === 1) {
      setMediaNotice({ tone: 'error', text: t('player.edit.login') })
      openAuth('signin')
      return
    }

    const epoch = accountEpochRef.current
    setAvatarUploading(true)
    try {
      const sign = await fetchPlayerImageUpload({ type: 0 })
      if (epoch !== accountEpochRef.current) return
      if (sign.code !== 0 || !sign.url || !sign.meta || !isSafeUploadUrl(sign.url)) {
        setMediaNotice({ tone: 'error', text: t('player.edit.avatar.error') })
        return
      }

      await postFileToOSS(sign.url, sign.meta, avatarFile)
      if (epoch !== accountEpochRef.current || getSession()?.uid !== session.uid) return

      const saveKey = String(sign.meta.key ?? '').trim() || decodeUploadSaveKey(sign.meta.policy)
      if (!saveKey) {
        setMediaNotice({ tone: 'error', text: t('player.edit.avatar.error') })
        return
      }

      const fin = await finishImageUpload({ path: saveKey })
      if (epoch !== accountEpochRef.current) return
      if (fin.code !== 0) {
        setMediaNotice({ tone: 'error', text: t('player.edit.avatar.error') })
        return
      }

      setInfo((prev) => (prev ? { ...prev, avatar: saveKey } : prev))
      setAvatarFile(null)
      if (avatarInputRef.current) avatarInputRef.current.value = ''
      setMediaNotice({ tone: 'success', text: t('player.edit.avatar.success') })
      toast(t('player.edit.avatar.success'))
    } catch (err) {
      console.error(err)
      if (epoch === accountEpochRef.current) {
        setMediaNotice({ tone: 'error', text: t('player.edit.avatar.error') })
      }
    } finally {
      if (epoch === accountEpochRef.current) setAvatarUploading(false)
    }
  }

  const handleBannerUpload = async () => {
    if (bannerUploading) return
    setMediaNotice(null)

    if (!bannerFile) {
      setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.needFile') })
      return
    }
    if (bannerEntitlement.known && !bannerEntitlement.hasEntitlement) {
      openBannerPurchaseGuide(bannerFile)
      return
    }
    const session = getSession()
    if (!session || session.uid === 1) {
      setMediaNotice({ tone: 'error', text: t('player.edit.login') })
      openAuth('signin')
      return
    }

    const epoch = accountEpochRef.current
    setBannerUploading(true)
    try {
      const sign = await fetchPlayerImageUpload({ type: 1 })
      if (epoch !== accountEpochRef.current) return
      if (sign.code !== 0 || !sign.url || !sign.meta || !isSafeUploadUrl(sign.url)) {
        const freshResp = await fetchMyItems().catch(() => undefined)
        if (epoch !== accountEpochRef.current) return
        const freshRows = freshResp ? asArray<StoreItemLike>(payloadOf(freshResp)) : storeItems
        if (freshResp) setStoreItems(freshRows)
        const freshEntitlement = resolveBannerEntitlement(freshRows)
        if (freshEntitlement.known && !freshEntitlement.hasEntitlement) {
          openBannerPurchaseGuide(bannerFile)
        } else {
          setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
        }
        return
      }

      await postFileToOSS(sign.url, sign.meta, bannerFile)
      if (epoch !== accountEpochRef.current || getSession()?.uid !== session.uid) return

      const saveKey = String(sign.meta.key ?? '').trim() || decodeUploadSaveKey(sign.meta.policy)
      if (!saveKey) {
        setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
        return
      }

      const fin = await finishImageUpload({ path: saveKey })
      if (epoch !== accountEpochRef.current) return
      if (fin.code !== 0) {
        setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
        return
      }

      const cleanBanner = saveKey.startsWith('/') ? saveKey : `/${saveKey}`
      invalidatePlayerBanner(session.uid)
      setInfo((prev) =>
        prev ? { ...prev, banner: `${cleanBanner}?time=${Math.floor(Date.now() / 1000)}` } : prev,
      )
      setBannerFile(null)
      if (bannerInputRef.current) bannerInputRef.current.value = ''
      setMediaNotice({ tone: 'success', text: ct(lang, 'player.banner.success') })
      toast(ct(lang, 'player.banner.success'))
    } catch (err) {
      console.error(err)
      if (epoch === accountEpochRef.current) {
        setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
      }
    } finally {
      if (epoch === accountEpochRef.current) setBannerUploading(false)
    }
  }

  const handleBannerDelete = async () => {
    if (bannerDeleting) return
    setMediaNotice(null)

    const session = getSession()
    if (!session || session.uid === 1) {
      setMediaNotice({ tone: 'error', text: t('player.edit.login') })
      openAuth('signin')
      return
    }

    const epoch = accountEpochRef.current
    setBannerDeleting(true)
    try {
      const resp = await deletePlayerBanner()
      if (epoch !== accountEpochRef.current) return
      if (resp.code !== 0) {
        setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
        return
      }
      invalidatePlayerBanner(session.uid)
      setInfo((prev) => (prev ? { ...prev, banner: '' } : prev))
      setBannerFile(null)
      if (bannerInputRef.current) bannerInputRef.current.value = ''
      setMediaNotice({ tone: 'success', text: ct(lang, 'player.banner.deleted') })
      toast(ct(lang, 'player.banner.deleted'))
    } catch (err) {
      console.error(err)
      if (epoch === accountEpochRef.current) {
        setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
      }
    } finally {
      if (epoch === accountEpochRef.current) setBannerDeleting(false)
    }
  }

  const genderOptions = useMemo(
    () => [
      { value: '1', label: t('player.gender.male') },
      { value: '2', label: t('player.gender.female') },
      { value: '3', label: t('player.gender.other') },
    ],
    [t],
  )

  const defaultTabOptions = useMemo(
    () => [
      { value: '3', label: ct(lang, 'player.nav.bio') },
      { value: '1', label: ct(lang, 'player.recent.title') },
      { value: '0', label: ct(lang, 'player.nav.activity') },
      { value: '2', label: ct(lang, 'player.nav.charts') },
    ],
    [lang],
  )

  const regionOptions = useMemo(() => {
    const unsetLabel = ct(lang, 'player.edit.region.unset')
    return Object.keys(regionMap)
      .map(Number)
      .sort((a, b) => a - b)
      .map((code) => {
        if (code === 0) {
          return {
            value: '0',
            label: unsetLabel,
            keywords: 'unknown unset none 未设置',
          }
        }
        const meta = regionMap[code]
        const translated = t(meta.labelKey)
        const label = translated === meta.labelKey ? meta.fallback : translated
        return {
          value: String(code),
          label,
          keywords: `${meta.fallback} ${code}`,
        }
      })
  }, [lang, t])

  const weekdays = useMemo(
    () => ct(lang, 'player.edit.birth.weekdays').split(','),
    [lang],
  )

  const renderedBioHtml = useMemo(
    () =>
      bioContent.trim()
        ? sanitizeHtml(wikiToHtml(bioContent, { ignoreTemplates: true }).html)
        : '',
    [bioContent],
  )

  const chartStats = useMemo(
    () => chartStatsForMode(info as unknown as Record<string, unknown> | undefined, undefined),
    [info],
  )

  const modulePreviewData: ProfileModulePreviewData = useMemo(
    () => ({
      loadingByModule: {
        bio: bioLoading,
        dan: danState === 'loading',
        recent: previewLoadingMap.recent,
        activity: previewLoadingMap.activity,
        badges: previewLoadingMap.badges,
        achievements: previewLoadingMap.achievements,
        charts: previewLoadingMap.charts,
      },
      bioHtml: renderedBioHtml,
      bioHasContent: Boolean(bioContent.trim()),
      danSets,
      danLoading: danState === 'loading',
      danAvailable: danFeatureEnabled,
      recentScores: previewScores,
      activities: previewActivities,
      labels: previewLabels,
      achievements: previewAchieves,
      achievementTotal: info?.achievementCount,
      charts: previewCharts,
      stableCharts: chartStats.stable,
      unstableCharts: chartStats.unstable,
    }),
    [
      bioContent,
      bioLoading,
      chartStats.stable,
      chartStats.unstable,
      danFeatureEnabled,
      danSets,
      danState,
      info?.achievementCount,
      previewAchieves,
      previewActivities,
      previewCharts,
      previewLabels,
      previewLoadingMap,
      previewScores,
      renderedBioHtml,
    ],
  )

  const displayName = originalName || name.trim() || '—'
  const activeAvatarSrc = avatarPreviewUrl || avatarUrl(info?.avatar, info?.uid)
  const showBannerImage = Boolean(activeBannerSrc && !bannerImgFailed)
  const showRing = Boolean(ringSrc && !ringBroken)
  const bannerExpireShort = formatShortDate(bannerEntitlement.expireStr)

  const saveButtonLabel = (() => {
    if (saving) return t('player.edit.saving')
    if (isNameChanged) {
      if (renameCost.willUseCard) return ct(lang, 'player.edit.rename.saveBtnCard')
      if (renameCost.price !== undefined) {
        return fmt('player.edit.rename.saveBtnGold', {
          price: renameCost.price.toLocaleString(),
        })
      }
    }
    return t('player.edit.save')
  })()

  const navItems: Array<{ id: EditTab; label: string }> = useMemo(() => {
    const list: Array<{ id: EditTab; label: string }> = [
      { id: 'general', label: ct(lang, 'player.edit.nav.general') },
      { id: 'media', label: ct(lang, 'player.edit.nav.media') },
      { id: 'bio', label: ct(lang, 'player.edit.nav.bio') },
    ]
    if (profileModuleLayoutEnabled) {
      list.push({ id: 'modules', label: ct(lang, 'player.edit.nav.modules') })
    }
    return list
  }, [lang, profileModuleLayoutEnabled])

  const renderNavIcon = (id: EditTab) => {
    switch (id) {
      case 'general':
        return (
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
            <circle cx="10" cy="6.8" r="3.2" stroke="currentColor" strokeWidth="1.6" />
            <path
              d="M4.2 16.4c.8-3 3.1-4.6 5.8-4.6s5 1.6 5.8 4.6"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        )
      case 'media':
        return (
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
            <rect x="2.8" y="4.2" width="14.4" height="11.6" rx="2.8" stroke="currentColor" strokeWidth="1.5" />
            <circle cx="7.4" cy="8.4" r="1.3" fill="currentColor" />
            <path
              d="m4.2 14 4-3.6 3 2.6 2-1.8 2.8 2.8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )
      case 'bio':
        return (
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
            <path
              d="M4 5.5h12M4 10h12M4 14.5h7.5"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        )
      case 'modules':
        return (
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
            <rect x="3" y="3.5" width="14" height="3.6" rx="1.2" stroke="currentColor" strokeWidth="1.5" />
            <rect x="3" y="8.2" width="14" height="3.6" rx="1.2" stroke="currentColor" strokeWidth="1.5" />
            <rect x="3" y="12.9" width="14" height="3.6" rx="1.2" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        )
    }
  }

  return (
    <div className="pe-shell">
      {/* Hidden native file inputs */}
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/png,image/jpeg"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => stageAvatarFile(e.target.files?.[0] ?? null)}
      />
      <input
        ref={bannerInputRef}
        type="file"
        accept="image/png,image/jpeg"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => stageBannerFile(e.target.files?.[0] ?? null)}
      />

      {/* Steam-inspired Compact Profile Header Bar */}
      <header className="pe-header-bar">
        <div className="pe-header-identity">
          <div className="pe-header-avatar-box">
            <AvatarImage
              key={activeAvatarSrc}
              src={activeAvatarSrc}
              seed={effectiveUid}
              alt={displayName}
              className="avatar-img pe-header-avatar"
              width={46}
              height={46}
            />
            {showRing && ringSrc && (
              <img
                src={ringSrc}
                alt=""
                aria-hidden="true"
                className="pe-avatar-ring-overlay"
                referrerPolicy="no-referrer"
                onError={() => setRingBroken(true)}
              />
            )}
          </div>
          <div className="pe-header-copy">
            <div className="pe-header-crumb">
              {effectiveUid ? (
                <Link href={`/player/${effectiveUid}`} className="pe-header-name">
                  {displayName}
                </Link>
              ) : (
                <span className="pe-header-name">{displayName}</span>
              )}
              <span className="pe-header-sep" aria-hidden="true">»</span>
              <h1 className="pe-header-title">{t('player.edit.title')}</h1>
            </div>
            <div className="pe-header-meta num">
              {effectiveUid && <span className="mono">UID {effectiveUid}</span>}
              {effectiveUid && currentGold !== undefined && <span aria-hidden="true">·</span>}
              {currentGold !== undefined && (
                <span>{fmt('player.edit.goldBalance', { gold: currentGold.toLocaleString() })}</span>
              )}
            </div>
          </div>
        </div>

        <div className="pe-header-actions">
          <Link
            href={effectiveUid ? `/player/${effectiveUid}` : '/page/all/player'}
            className="btn-white btn-sm"
          >
            {ct(lang, 'player.edit.header.viewProfile')}
          </Link>
        </div>
      </header>

      {loadError ? (
        <div className="clarity-notice is-error" role="alert">
          <span>{loadError}</span>
          {needsSignIn ? (
            <button type="button" className="btn-ink btn-sm" onClick={() => openAuth('signin')}>
              {t('topbar.signIn')}
            </button>
          ) : (
            <button
              type="button"
              className="btn-white btn-sm"
              onClick={() => setReloadTick((n) => n + 1)}
            >
              {t('dan.retry53')}
            </button>
          )}
        </div>
      ) : loading ? (
        <div className="pe-workspace" aria-busy="true">
          <aside className="pe-sidebar">
            <div className="pe-nav-list">
              {[1, 2, 3, 4].map((k) => (
                <div key={k} className="skel-block" style={{ inlineSize: '100%', blockSize: 38, borderRadius: 12 }} />
              ))}
            </div>
          </aside>
          <section className="surface-sheet pe-pane-sheet">
            <div className="pe-pane-stack">
              <div className="skel-block" style={{ inlineSize: '32%', blockSize: 22 }} />
              <div className="player-edit-grid">
                <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
                <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
                <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
                <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
              </div>
            </div>
          </section>
        </div>
      ) : (
        <div className="pe-workspace">
          {/* Left Sticky Navigation Sidebar (4 Focused Tabs + External Shortcuts) */}
          <aside className="pe-sidebar" aria-label={ct(lang, 'player.edit.nav.aria')}>
            <div
              className="pe-nav-list"
              role="tablist"
              aria-label={ct(lang, 'player.edit.nav.aria')}
            >
              {navItems.map((item) => {
                const selected = activeTab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    id={`pe-tab-${item.id}`}
                    role="tab"
                    aria-selected={selected}
                    className="pe-nav-item"
                    onClick={() => selectTab(item.id)}
                  >
                    <span className="pe-nav-ico">{renderNavIcon(item.id)}</span>
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </div>

            <div className="pe-sidebar-sep" aria-hidden="true" />

            <div className="pe-sidebar-links">
              <Link href="/accounts/config/security" className="pe-nav-item is-external">
                <span className="pe-nav-ico" aria-hidden="true">
                  <svg viewBox="0 0 20 20" width="16" height="16" fill="none">
                    <rect x="4" y="8.6" width="12" height="8.2" rx="2.4" stroke="currentColor" strokeWidth="1.5" />
                    <path d="M6.8 8.6V6.6a3.2 3.2 0 1 1 6.4 0v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </span>
                <span>{ct(lang, 'menu.accountSettings')}</span>
                <span className="pe-nav-ext-arrow" aria-hidden="true">↗</span>
              </Link>
              <Link href="/store/all" className="pe-nav-item is-external">
                <span className="pe-nav-ico" aria-hidden="true">
                  <svg viewBox="0 0 20 20" width="16" height="16" fill="none">
                    <path
                      d="M4.2 6.5h11.6l-1 9.5a1.5 1.5 0 0 1-1.5 1.3H6.7a1.5 1.5 0 0 1-1.5-1.3l-1-9.5Z"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                    />
                    <path d="M7.2 6.5V5.4a2.8 2.8 0 0 1 5.6 0v1.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </span>
                <span>{ct(lang, 'player.edit.nav.store')}</span>
                <span className="pe-nav-ext-arrow" aria-hidden="true">↗</span>
              </Link>
            </div>
          </aside>

          {/* Right Focused Editor Pane */}
          <div className="pe-content">
            <section
              className="surface-sheet pe-pane-sheet"
              role="tabpanel"
              aria-labelledby={`pe-tab-${activeTab}`}
            >
              {/* TAB 1: GENERAL PROFILE */}
              {activeTab === 'general' && (
                <form className="pe-pane-stack" onSubmit={handleSaveGeneral}>
                  <header className="pe-pane-head">
                    <h2>{ct(lang, 'player.edit.section.basic')}</h2>
                    <p className="pe-pane-sub">{ct(lang, 'player.edit.general.sub')}</p>
                  </header>

                  <div className="player-edit-grid">
                    <div className="form-field">
                      <label className="form-label" htmlFor="edit-profile-name">
                        {t('player.edit.field.name')}
                      </label>
                      <input
                        id="edit-profile-name"
                        name="displayName"
                        className="clarity-field-control"
                        type="text"
                        value={name}
                        placeholder={t('player.edit.field.namePlaceholder')}
                        autoComplete="nickname"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        aria-describedby="edit-name-cost"
                        onChange={(e) => {
                          setSaveError('')
                          setSaveErrorNeedsStore(false)
                          setSaveSuccess('')
                          setName(e.target.value)
                        }}
                      />
                      <div
                        id="edit-name-cost"
                        className={`player-edit-rename-note num${
                          isNameChanged
                            ? renameCost.willUseCard
                              ? ' is-card'
                              : renameCost.canAfford === false
                                ? ' is-shortfall'
                                : ' is-active'
                            : ''
                        }`}
                      >
                        {isNameChanged ? (
                          renameCost.willUseCard ? (
                            <span>
                              {fmt('player.edit.rename.actualCard', { count: renameCost.cardCount })}
                            </span>
                          ) : renameCost.canAfford === false &&
                            renameCost.price !== undefined &&
                            renameCost.currentGold !== undefined &&
                            renameCost.goldShortfall !== undefined ? (
                            <>
                              <span>
                                {fmt('player.edit.rename.insufficient', {
                                  price: renameCost.price.toLocaleString(),
                                  gold: renameCost.currentGold.toLocaleString(),
                                  shortfall: renameCost.goldShortfall.toLocaleString(),
                                })}
                              </span>
                              <Link href="/store/all" className="player-edit-inline-link">
                                {ct(lang, 'player.banner.goStore')}
                              </Link>
                            </>
                          ) : renameCost.price !== undefined &&
                            renameCost.currentGold !== undefined &&
                            renameCost.goldAfter !== undefined ? (
                            <span>
                              {fmt('player.edit.rename.actualGold', {
                                price: renameCost.price.toLocaleString(),
                                gold: renameCost.currentGold.toLocaleString(),
                                after: renameCost.goldAfter.toLocaleString(),
                              })}
                            </span>
                          ) : renameCost.price !== undefined ? (
                            <span>
                              {fmt('player.edit.rename.actualGoldNoBalance', {
                                price: renameCost.price.toLocaleString(),
                              })}
                            </span>
                          ) : (
                            <span>{ct(lang, 'player.edit.rename.hintGeneric')}</span>
                          )
                        ) : renameCost.willUseCard ? (
                          <span>
                            {fmt('player.edit.rename.hintCard', { count: renameCost.cardCount })}
                          </span>
                        ) : renameCost.price !== undefined ? (
                          <span>
                            {fmt('player.edit.rename.hintGold', {
                              price: renameCost.price.toLocaleString(),
                            })}
                          </span>
                        ) : (
                          <span>{ct(lang, 'player.edit.rename.hintGeneric')}</span>
                        )}
                      </div>
                    </div>

                    <div className="form-field">
                      <span className="form-label">{t('player.edit.field.gender')}</span>
                      <ClaritySegmented
                        options={genderOptions}
                        value={gender}
                        ariaLabel={t('player.edit.field.gender')}
                        onChange={(val) => {
                          setSaveError('')
                          setSaveErrorNeedsStore(false)
                          setSaveSuccess('')
                          setGender(val)
                        }}
                      />
                    </div>

                    <div className="form-field">
                      <span className="form-label">{t('player.edit.field.area')}</span>
                      <ClaritySelect
                        options={regionOptions}
                        value={area}
                        searchable
                        ariaLabel={t('player.edit.field.area')}
                        searchPlaceholder={ct(lang, 'player.edit.region.search')}
                        emptyText={ct(lang, 'player.edit.region.empty')}
                        onChange={(val) => {
                          setSaveError('')
                          setSaveErrorNeedsStore(false)
                          setSaveSuccess('')
                          setArea(val)
                        }}
                      />
                    </div>

                    <div className="form-field">
                      <span className="form-label">{t('player.edit.field.birth')}</span>
                      <ClarityDatePicker
                        value={birth}
                        lang={lang}
                        ariaLabel={t('player.edit.field.birth')}
                        placeholder={ct(lang, 'player.edit.birth.placeholder')}
                        clearLabel={ct(lang, 'player.edit.birth.clear')}
                        todayLabel={ct(lang, 'player.edit.birth.today')}
                        selectYearLabel={ct(lang, 'player.edit.birth.selectYear')}
                        selectMonthLabel={ct(lang, 'player.edit.birth.selectMonth')}
                        weekdays={weekdays}
                        onChange={(val) => {
                          setSaveError('')
                          setSaveErrorNeedsStore(false)
                          setSaveSuccess('')
                          setBirth(val)
                        }}
                      />
                    </div>

                    {/* Fallback default tab selector only when Modules tab is disabled in production */}
                    {!profileModuleLayoutEnabled && (
                      <div className="form-field">
                        <span className="form-label">{ct(lang, 'player.edit.defaultTab.label')}</span>
                        <ClaritySelect
                          options={defaultTabOptions}
                          value={String(defaultTab)}
                          ariaLabel={ct(lang, 'player.edit.defaultTab.label')}
                          onChange={(val) => {
                            setSaveError('')
                            setSaveSuccess('')
                            setDefaultTab(Number(val))
                          }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Fallback Dan Certification toggle only when Modules tab is disabled */}
                  {!profileModuleLayoutEnabled && info?.showDanCertification !== undefined && (
                    <div className="dan-settings-row">
                      <div className="dan-settings-copy">
                        <label htmlFor="player-edit-show-dan" className="dan-settings-title">
                          {t('dan.show')}
                        </label>
                        <p id="player-edit-show-dan-desc" className="dan-settings-desc">
                          {t('dan.showDesc')}
                        </p>
                      </div>
                      <input
                        id="player-edit-show-dan"
                        type="checkbox"
                        className="dan-switch"
                        role="switch"
                        aria-describedby="player-edit-show-dan-desc"
                        {...({ switch: '' } as Record<string, string>)}
                        checked={showDan}
                        onChange={(e) => {
                          setSaveError('')
                          setSaveErrorNeedsStore(false)
                          setSaveSuccess('')
                          setShowDan(e.target.checked)
                        }}
                      />
                    </div>
                  )}

                  <div className="player-edit-footer">
                    <div className="player-edit-status">
                      {saveError ? (
                        <span className="player-edit-status-msg is-error" role="alert">
                          <span className="player-edit-feedback-dot" aria-hidden="true" />
                          <span>{saveError}</span>
                          {saveErrorNeedsStore && (
                            <Link href="/store/all" className="player-edit-inline-link">
                              {ct(lang, 'player.banner.goStore')}
                            </Link>
                          )}
                        </span>
                      ) : saveSuccess ? (
                        <span className="player-edit-status-msg is-success" role="status">
                          <span className="player-edit-feedback-dot" aria-hidden="true" />
                          <span>{saveSuccess}</span>
                        </span>
                      ) : (
                        <span className="form-hint">{ct(lang, 'player.edit.hint')}</span>
                      )}
                    </div>

                    <div className="pe-footer-actions">
                      {isGeneralDirty && (
                        <button
                          type="button"
                          className="btn-white btn-sm"
                          disabled={saving}
                          onClick={resetGeneralForm}
                        >
                          {ct(lang, 'common.cancel')}
                        </button>
                      )}
                      <button type="submit" className="btn-ink num" disabled={saving}>
                        {saving && <span className="loading-spinner" aria-hidden="true" />}
                        {saveButtonLabel}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* TAB 2: AVATAR (+ LIVE EQUIPPED RING OVERLAY) & BANNER */}
              {activeTab === 'media' && (
                <div className="pe-pane-stack">
                  <header className="pe-pane-head">
                    <h2>{ct(lang, 'player.edit.media.title')}</h2>
                    <p className="pe-pane-sub">{ct(lang, 'player.edit.media.sub')}</p>
                  </header>

                  {mediaNotice && (
                    <div
                      className={`player-edit-feedback is-${mediaNotice.tone}`}
                      role={mediaNotice.tone === 'error' ? 'alert' : 'status'}
                    >
                      <span className="player-edit-feedback-dot" aria-hidden="true" />
                      <span>{mediaNotice.text}</span>
                    </div>
                  )}

                  {/* Multi-Size Live Avatar Studio (with live equipped Ring frame overlay) */}
                  <div className="pe-media-block">
                    <div className="pe-media-block-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <h3>{ct(lang, 'player.edit.media.avatarTitle')}</h3>
                        {showRing && info?.ring && info.ring > 0 && (
                          <span className="pill-tag num">
                            {fmt('player.edit.media.ringEquipped', { id: info.ring })}
                          </span>
                        )}
                      </div>
                      <span>{ct(lang, 'player.edit.media.avatarSizes')}</span>
                    </div>

                    <div className="pe-avatar-studio">
                      <div className="pe-avatar-sizes">
                        <div className="pe-avatar-sample">
                          <div className="pe-avatar-ring-box">
                            <button
                              type="button"
                              className={`player-edit-avatar-btn${avatarDragOver ? ' is-dragover' : ''}`}
                              aria-label={ct(lang, 'player.edit.avatar.change')}
                              disabled={avatarUploading}
                              onClick={() => avatarInputRef.current?.click()}
                              onDragOver={(e) => {
                                e.preventDefault()
                                setAvatarDragOver(true)
                              }}
                              onDragLeave={() => setAvatarDragOver(false)}
                              onDrop={handleAvatarDrop}
                            >
                              <AvatarImage
                                key={activeAvatarSrc}
                                src={activeAvatarSrc}
                                seed={effectiveUid}
                                alt={displayName}
                                className="avatar-img player-edit-avatar-img"
                                width={88}
                                height={88}
                              />
                              <span className="player-edit-avatar-scrim" aria-hidden="true">
                                <svg viewBox="0 0 20 20" width="20" height="20" fill="none">
                                  <path
                                    d="M3.5 7.2A2.2 2.2 0 0 1 5.7 5h1.2l1-1.4h4.2l1 1.4h1.2a2.2 2.2 0 0 1 2.2 2.2v6.6A2.2 2.2 0 0 1 14.3 16H5.7a2.2 2.2 0 0 1-2.2-2.2V7.2Z"
                                    stroke="currentColor"
                                    strokeWidth="1.5"
                                    strokeLinejoin="round"
                                  />
                                  <circle cx="10" cy="10.5" r="2.6" stroke="currentColor" strokeWidth="1.5" />
                                </svg>
                              </span>
                            </button>
                            {showRing && ringSrc && (
                              <img
                                src={ringSrc}
                                alt=""
                                aria-hidden="true"
                                className="pe-avatar-ring-overlay"
                                referrerPolicy="no-referrer"
                                onError={() => setRingBroken(true)}
                              />
                            )}
                          </div>
                          <span className="mono num">88px</span>
                        </div>

                        <div className="pe-avatar-sample">
                          <div className="pe-avatar-ring-box">
                            <AvatarImage
                              key={`md-${activeAvatarSrc}`}
                              src={activeAvatarSrc}
                              seed={effectiveUid}
                              alt=""
                              className="avatar-img pe-avatar-sample-md"
                              width={52}
                              height={52}
                            />
                            {showRing && ringSrc && (
                              <img
                                src={ringSrc}
                                alt=""
                                aria-hidden="true"
                                className="pe-avatar-ring-overlay"
                                referrerPolicy="no-referrer"
                              />
                            )}
                          </div>
                          <span className="mono num">52px</span>
                        </div>

                        <div className="pe-avatar-sample">
                          <div className="pe-avatar-ring-box">
                            <AvatarImage
                              key={`sm-${activeAvatarSrc}`}
                              src={activeAvatarSrc}
                              seed={effectiveUid}
                              alt=""
                              className="avatar-img pe-avatar-sample-sm"
                              width={30}
                              height={30}
                            />
                            {showRing && ringSrc && (
                              <img
                                src={ringSrc}
                                alt=""
                                aria-hidden="true"
                                className="pe-avatar-ring-overlay"
                                referrerPolicy="no-referrer"
                              />
                            )}
                          </div>
                          <span className="mono num">30px</span>
                        </div>
                      </div>

                      <div className="pe-avatar-controls">
                        <p className="player-edit-caption" style={{ margin: 0 }}>
                          {avatarFile ? (
                            <>
                              <span className="player-edit-dot is-accent" aria-hidden="true" />
                              <span style={{ overflowWrap: 'anywhere' }}>
                                {ct(lang, 'player.edit.avatar.previewTag')} · {avatarFile.name}
                              </span>
                            </>
                          ) : (
                            ct(lang, 'player.edit.avatar.hint')
                          )}
                        </p>

                        <div className="player-edit-avatar-actions">
                          {avatarFile ? (
                            <>
                              <button
                                type="button"
                                className="btn-white btn-sm"
                                disabled={avatarUploading}
                                onClick={() => stageAvatarFile(null)}
                              >
                                {ct(lang, 'common.cancel')}
                              </button>
                              <button
                                type="button"
                                className="btn-ink btn-sm"
                                disabled={avatarUploading}
                                onClick={handleAvatarUpload}
                              >
                                {avatarUploading && <span className="loading-spinner" aria-hidden="true" />}
                                {avatarUploading
                                  ? t('player.edit.avatar.uploading')
                                  : ct(lang, 'player.edit.avatar.confirm')}
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn-white btn-sm"
                              disabled={avatarUploading}
                              onClick={() => avatarInputRef.current?.click()}
                            >
                              {ct(lang, 'player.edit.avatar.change')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Interactive Profile Banner Stage */}
                  <div className="pe-media-block">
                    <div className="pe-media-block-head">
                      <h3>{ct(lang, 'player.edit.media.bannerTitle')}</h3>
                      <span>{ct(lang, 'player.banner.hint')}</span>
                    </div>

                    <div className="pe-media-banner-frame">
                      <div
                        className={`player-edit-banner${showBannerImage ? ' has-image' : ' is-empty'}${bannerDragOver ? ' is-dragover' : ''}`}
                        onDragOver={(e) => {
                          e.preventDefault()
                          setBannerDragOver(true)
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                            setBannerDragOver(false)
                          }
                        }}
                        onDrop={handleBannerDrop}
                      >
                        {showBannerImage ? (
                          <>
                            <img
                              src={activeBannerSrc}
                              alt={ct(lang, 'player.banner.title')}
                              referrerPolicy="no-referrer"
                              onError={() => setBannerImgFailed(true)}
                            />
                            <span className="player-edit-banner-fade" aria-hidden="true" />
                          </>
                        ) : (
                          <button
                            type="button"
                            className="player-edit-banner-empty"
                            disabled={bannerUploading || bannerDeleting}
                            onClick={requestBannerPicker}
                          >
                            <span className="player-edit-banner-empty-ico" aria-hidden="true">
                              <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
                                <rect
                                  x="3"
                                  y="5"
                                  width="18"
                                  height="14"
                                  rx="3.5"
                                  stroke="currentColor"
                                  strokeWidth="1.5"
                                />
                                <circle cx="8.5" cy="10" r="1.5" fill="currentColor" />
                                <path
                                  d="m4.5 16.5 4.8-4.5 3.6 3.3 2.5-2.3 4.1 3.5"
                                  stroke="currentColor"
                                  strokeWidth="1.5"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            </span>
                            <span className="player-edit-banner-empty-title">
                              {ct(lang, 'player.banner.empty')}
                            </span>
                            <span className="player-edit-banner-empty-sub">
                              {bannerEntitlement.known && !bannerEntitlement.hasEntitlement
                                ? fmt('player.banner.needBuyDesc', { name: bannerItemLocalized.name })
                                : ct(lang, 'player.banner.hint')}
                            </span>
                          </button>
                        )}

                        <div className={`player-edit-banner-bar${bannerFile ? ' is-staged' : ''}`}>
                          {bannerFile ? (
                            <>
                              <span className="player-edit-glass-tag">
                                <span className="player-edit-dot is-accent" aria-hidden="true" />
                                {ct(lang, 'player.banner.previewTag')}
                              </span>
                              <button
                                type="button"
                                className="player-edit-glass-btn"
                                disabled={bannerUploading}
                                onClick={() => stageBannerFile(null)}
                              >
                                {ct(lang, 'common.cancel')}
                              </button>
                              <button
                                type="button"
                                className="btn-ink btn-sm"
                                disabled={bannerUploading}
                                onClick={handleBannerUpload}
                              >
                                {bannerUploading && <span className="loading-spinner" aria-hidden="true" />}
                                {bannerUploading
                                  ? ct(lang, 'player.banner.uploading')
                                  : ct(lang, 'player.banner.upload')}
                              </button>
                            </>
                          ) : (
                            <>
                              {bannerEntitlement.known &&
                                bannerEntitlement.hasEntitlement &&
                                bannerExpireShort && (
                                  <span className="player-edit-glass-tag num">
                                    {fmt('player.banner.expireTag', { date: bannerExpireShort })}
                                  </span>
                                )}
                              {bannerEntitlement.known && !bannerEntitlement.hasEntitlement && (
                                <button
                                  type="button"
                                  className="player-edit-glass-tag is-locked"
                                  onClick={() => openBannerPurchaseGuide(null)}
                                >
                                  <svg viewBox="0 0 16 16" width="12.5" height="12.5" fill="none" aria-hidden="true">
                                    <rect
                                      x="3.2"
                                      y="7.2"
                                      width="9.6"
                                      height="6.6"
                                      rx="1.8"
                                      stroke="currentColor"
                                      strokeWidth="1.4"
                                    />
                                    <path
                                      d="M5.4 7.2V5.4a2.6 2.6 0 0 1 5.2 0v1.8"
                                      stroke="currentColor"
                                      strokeWidth="1.4"
                                      strokeLinecap="round"
                                    />
                                  </svg>
                                  <span>{ct(lang, 'player.banner.lockedTag')}</span>
                                </button>
                              )}
                              {currentBannerSrc && (
                                <button
                                  type="button"
                                  className="player-edit-glass-btn is-danger"
                                  disabled={bannerDeleting || bannerUploading}
                                  onClick={handleBannerDelete}
                                >
                                  {bannerDeleting && <span className="loading-spinner" aria-hidden="true" />}
                                  {bannerDeleting
                                    ? ct(lang, 'player.banner.deleting')
                                    : ct(lang, 'player.banner.delete')}
                                </button>
                              )}
                              <button
                                type="button"
                                className="player-edit-glass-btn"
                                disabled={bannerDeleting || bannerUploading}
                                onClick={requestBannerPicker}
                              >
                                <svg viewBox="0 0 16 16" width="13.5" height="13.5" fill="none" aria-hidden="true">
                                  <path
                                    d="M2.5 11.2V12a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-.8M8 2.5v7.2M5.2 5.3 8 2.5l2.8 2.8"
                                    stroke="currentColor"
                                    strokeWidth="1.5"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                                {currentBannerSrc && !bannerImgFailed
                                  ? ct(lang, 'player.banner.change')
                                  : ct(lang, 'player.banner.set')}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: INLINE BIO / WIKI USERPAGE */}
              {activeTab === 'bio' && (
                <div className="pe-pane-stack">
                  <header className="pe-pane-head">
                    <div className="pe-pane-head-row">
                      <div>
                        <h2>{ct(lang, 'player.edit.bio.title')}</h2>
                        <p className="pe-pane-sub">{ct(lang, 'player.edit.bio.sub')}</p>
                      </div>
                      <Link href="/wiki/2" className="btn-white btn-sm">
                        {t('Markup Tutorial')}
                      </Link>
                    </div>
                  </header>

                  <div className="pe-bio-toolbar">
                    <div className="pe-bio-tools">
                      {BIO_TOOLBAR.map(([type, label]) => (
                        <button
                          key={type}
                          type="button"
                          className="v3-tool-btn"
                          disabled={bioMode === 'preview' || bioLoading || bioLoadedUid !== effectiveUid}
                          onClick={() => insertBioSnippet(type)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <ClaritySegmented
                      options={[
                        { value: 'edit', label: ct(lang, 'player.edit.bio.modeEdit') },
                        { value: 'preview', label: ct(lang, 'player.edit.bio.modePreview') },
                      ]}
                      value={bioMode}
                      ariaLabel={ct(lang, 'player.edit.bio.title')}
                      onChange={(val) => setBioMode(val === 'preview' ? 'preview' : 'edit')}
                    />
                  </div>

                  {bioLoading ? (
                    <div className="skel-block" style={{ inlineSize: '100%', blockSize: 220, borderRadius: 16 }} />
                  ) : bioLoadError && bioLoadedUid !== effectiveUid ? (
                    <div className="clarity-notice is-error" role="alert">
                      <span>{bioLoadError}</span>
                      <button
                        type="button"
                        className="btn-white btn-sm"
                        onClick={() => setBioReloadTick((n) => n + 1)}
                      >
                        {t('dan.retry53')}
                      </button>
                    </div>
                  ) : bioMode === 'edit' ? (
                    <textarea
                      ref={bioTextareaRef}
                      className="pe-bio-textarea"
                      dir="ltr"
                      value={bioContent}
                      disabled={bioLoadedUid !== effectiveUid}
                      placeholder={ct(lang, 'player.edit.bio.placeholder')}
                      onPointerUp={() => {
                        const el = bioTextareaRef.current
                        if (el && el.style.height && el.style.height !== bioAutoHeightRef.current) {
                          bioUserResizedRef.current = true
                        }
                      }}
                      onChange={(e) => {
                        setBioContent(e.target.value)
                        setBioError('')
                        setBioSuccess('')
                      }}
                    />
                  ) : (
                    <div className="pe-bio-preview">
                      {renderedBioHtml.trim() ? (
                        <div
                          className="wiki-body"
                          dangerouslySetInnerHTML={{ __html: renderedBioHtml }}
                        />
                      ) : (
                        <p className="player-empty-line" style={{ margin: 0 }}>
                          {ct(lang, 'player.edit.bio.previewEmpty')}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="player-edit-footer">
                    <div className="player-edit-status">
                      {bioError ? (
                        <span className="player-edit-status-msg is-error" role="alert">
                          <span className="player-edit-feedback-dot" aria-hidden="true" />
                          <span>{bioError}</span>
                        </span>
                      ) : bioSuccess ? (
                        <span className="player-edit-status-msg is-success" role="status">
                          <span className="player-edit-feedback-dot" aria-hidden="true" />
                          <span>{bioSuccess}</span>
                        </span>
                      ) : null}
                    </div>

                    <div className="pe-footer-actions">
                      {isBioDirty && (
                        <button
                          type="button"
                          className="btn-white btn-sm"
                          disabled={bioSaving}
                          onClick={() => {
                            setBioContent(bioOriginal)
                            setBioError('')
                            setBioSuccess('')
                          }}
                        >
                          {ct(lang, 'common.cancel')}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-ink"
                        disabled={bioSaving || bioLoading || bioLoadedUid !== effectiveUid}
                        onClick={() => void handleSaveBio()}
                      >
                        {bioSaving && <span className="loading-spinner" aria-hidden="true" />}
                        {ct(lang, 'player.edit.bio.save')}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: WYSIWYG MODULE ORDER, LIVE CONTENT PREVIEWS & UNIFIED DAN/TAB SYNC */}
              {activeTab === 'modules' && profileModuleLayoutEnabled && (
                <ProfileModuleManager
                  uid={effectiveUid}
                  savedModules={syncedSavedModules}
                  draft={moduleDraft}
                  onDraftChange={setModuleDraft}
                  preview={modulePreviewData}
                  saving={moduleSaving}
                  saveError={moduleSaveError}
                  onSave={handleSaveLayout}
                  onReset={handleResetLayout}
                  onOpenBioTab={() => selectTab('bio')}
                />
              )}
            </section>
          </div>
        </div>
      )}

      {/* Custom Banner Purchase Guide & Quick-Buy Modal */}
      <ClarityDialog
        open={bannerBuyOpen}
        onClose={() => {
          if (!bannerBuying) {
            pendingBannerFileRef.current = null
            setBannerBuyError('')
            setBannerBuyOpen(false)
          }
        }}
        ariaLabelledBy="banner-buy-title"
      >
        <div className="dlg-head">
          <h2 id="banner-buy-title">
            {fmt('player.banner.needBuyTitle', { name: bannerItemLocalized.name })}
          </h2>
          <button
            type="button"
            className="circle-pill dlg-close-btn"
            disabled={bannerBuying}
            onClick={() => {
              pendingBannerFileRef.current = null
              setBannerBuyError('')
              setBannerBuyOpen(false)
            }}
            aria-label={ct(lang, 'common.close')}
          >
            ✕
          </button>
        </div>
        <div className="dlg-body">
          <p className="player-banner-buy-desc">
            {bannerItemLocalized.detail ||
              fmt('player.banner.needBuyDesc', { name: bannerItemLocalized.name })}
          </p>

          <dl className="player-banner-buy-summary num">
            {bannerEntitlement.price !== undefined && (
              <div className="player-banner-buy-row">
                <dt>{ct(lang, 'player.banner.priceLabel')}</dt>
                <dd>{vt(lang, 'store.gold', { n: bannerEntitlement.price.toLocaleString() })}</dd>
              </div>
            )}
            {currentGold !== undefined && (
              <div className="player-banner-buy-row">
                <dt>{ct(lang, 'player.banner.balanceLabel')}</dt>
                <dd className={bannerInsufficientGold ? 'is-shortfall' : undefined}>
                  {vt(lang, 'store.gold', { n: currentGold.toLocaleString() })}
                </dd>
              </div>
            )}
          </dl>

          {bannerInsufficientGold && (
            <p className="player-edit-status-msg is-error" role="alert">
              <span className="player-edit-feedback-dot" aria-hidden="true" />
              <span>
                {fmt('player.banner.shortfall', { shortfall: bannerShortfall.toLocaleString() })}
              </span>
            </p>
          )}

          {bannerBuyError && (
            <p className="player-edit-status-msg is-error" role="alert">
              <span className="player-edit-feedback-dot" aria-hidden="true" />
              <span>{bannerBuyError}</span>
            </p>
          )}
        </div>
        <div className="dlg-foot dlg-foot-split">
          <Link
            href="/store/all"
            className="btn-white btn-sm"
            onClick={() => setBannerBuyOpen(false)}
          >
            {ct(lang, 'player.banner.goStore')}
          </Link>
          <div className="dlg-foot-actions">
            <button
              type="button"
              className="btn-white btn-sm"
              disabled={bannerBuying}
              onClick={() => setBannerBuyOpen(false)}
            >
              {ct(lang, 'common.cancel')}
            </button>
            <button
              type="button"
              className="btn-ink btn-sm num"
              disabled={bannerBuying || bannerInsufficientGold}
              onClick={() => void handleQuickBuyBanner()}
            >
              {bannerBuying && <span className="loading-spinner" aria-hidden="true" />}
              {bannerBuying
                ? ct(lang, 'player.banner.buying')
                : bannerEntitlement.price !== undefined
                  ? fmt('player.banner.quickBuy', {
                      price: bannerEntitlement.price.toLocaleString(),
                    })
                  : ct(lang, 'player.banner.quickBuyPlain')}
            </button>
          </div>
        </div>
      </ClarityDialog>
    </div>
  )
}

export default PlayerEditPage
