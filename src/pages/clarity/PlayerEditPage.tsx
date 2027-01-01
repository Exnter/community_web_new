import '../../styles/dan.css'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react'
import {
  deletePlayerBanner,
  fetchPlayerImageUpload,
  fetchPlayerInfo,
  finishImageUpload,
  getSession,
  savePlayerInfo,
  type RespPlayerInfoData,
} from '../../network/api'
import { buyStoreItem, fetchMyItems } from '../../network/pageContent'
import { useI18n } from '../../i18n'
import BackLink from '../../components/BackLink'
import { Link } from '../../context/RouterContext'
import { useAuth } from '../../context/AuthContext'
import { useDialog } from '../../context/DialogContext'
import { useToast } from '../../context/ToastContext'
import { avatarUrl, playerBannerUrl } from '../../utils/formatters'
import { regionMap } from '../../utils/profile'
import { asArray, num } from '../../utils/data'
import { payloadOf } from '../../utils/response'
import { localizeStoreItem } from '../../utils/serverText'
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
  validateUploadImage,
} from '../../utils/security'
import { invalidatePlayerBanner } from '../../hooks/usePlayerBanners'
import { postFileToOSS } from '../../lib/ossUpload'
import { ct } from '../../utils/clarityText'
import { vt } from '../../utils/v3Text'
import AvatarImage from '../../components/AvatarImage'
import ClarityDialog from '../../components/ClarityDialog'
import {
  ClarityDatePicker,
  ClaritySegmented,
  ClaritySelect,
} from '../../components/ClarityFormControls'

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

export function PlayerEditPage() {
  const { lang, t } = useI18n()
  const {
    isLoggedIn,
    uid: sessionUid,
    openAuth,
    updateUserName,
  } = useAuth()
  const { confirm } = useDialog()
  const { toast } = useToast()

  const fmt = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const base = ct(lang, key)
      return vars ? fillTemplate(base, vars) : base
    },
    [lang],
  )

  const [info, setInfo] = useState<RespPlayerInfoData | undefined>()
  const [showDan, setShowDan] = useState(true)
  // 能力分析（rating）暂无数据源：入口、读取与保存链路先注释保留，后端字段与接口不变。
  // 待 rating 算法 / axes 接入后整体恢复，避免现在勾了开关却没有任何可见内容。
  // const [showRating, setShowRating] = useState(true)
  const [storeItems, setStoreItems] = useState<StoreItemLike[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  const [name, setName] = useState('')
  const [gender, setGender] = useState('1')
  const [area, setArea] = useState('0')
  const [birth, setBirth] = useState('')

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveErrorNeedsStore, setSaveErrorNeedsStore] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState('')

  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState('')
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [avatarDragOver, setAvatarDragOver] = useState(false)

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

  const avatarInputRef = useRef<HTMLInputElement>(null)
  const bannerInputRef = useRef<HTMLInputElement>(null)
  const saveLockRef = useRef(false)

  useEffect(() => {
    document.title = `${t('player.edit.title')} · Malody V`
  }, [t])

  const refreshStoreAndBalance = useCallback(async () => {
    const session = getSession()
    if (!session || session.uid <= 1) return
    const [itemsResp, infoResp] = await Promise.all([
      fetchMyItems().catch(() => undefined),
      fetchPlayerInfo({ uid: session.uid }).catch(() => undefined),
    ])
    if (itemsResp) {
      setStoreItems(asArray<StoreItemLike>(payloadOf(itemsResp)))
    }
    if (infoResp && infoResp.code === 0) {
      const data = infoResp.data ?? (infoResp as unknown as RespPlayerInfoData)
      setInfo((prev) => ({ ...(prev ?? {}), ...data, uid: data.uid ?? session.uid }))
    }
  }, [])

  useEffect(() => {
    setBannerBuyOpen(false)
    setBannerBuyError('')
    pendingBannerFileRef.current = null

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
        // setShowRating(data.showDanRating !== 0)
        setInfo({ ...data, uid: data.uid ?? session.uid })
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

  useEffect(() => {
    setBannerImgFailed(false)
  }, [activeBannerSrc])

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
  const trimmedName = name.trim()
  const isNameChanged = Boolean(trimmedName && originalName && trimmedName !== originalName)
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

    setBannerBuying(true)
    try {
      const resp = await buyStoreItem(CUSTOM_BANNER_ITEM_ID)
      const code = typeof resp === 'object' && resp !== null && resp.code !== undefined ? Number(resp.code) : -1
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
          if (code === -4) setBannerBuyOpen(false)
        }
        return
      }
      const spent = num(resp?.data?.price ?? resp?.price, bannerEntitlement.price ?? 0)
      toast(vt(lang, 'store.buySuccess', { price: spent.toLocaleString() }), 'success')
      // Optimistically reflect active entitlement in case the subsequent refresh transiently fails
      const fallbackExpire = new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10)
      setStoreItems((prev) =>
        prev.map((row) =>
          num((row.item ?? row).id, 0) === CUSTOM_BANNER_ITEM_ID
            ? { ...row, endtime_str: fallbackExpire, buy: { count: 0, endtime_str: fallbackExpire } }
            : row,
        ),
      )
      await refreshStoreAndBalance()
      setBannerBuyOpen(false)
      setMediaNotice({ tone: 'success', text: ct(lang, 'player.banner.unlockedNow') })
      if (pendingBannerFileRef.current) {
        const queued = pendingBannerFileRef.current
        pendingBannerFileRef.current = null
        stageBannerFile(queued)
      }
    } catch {
      const msg = vt(lang, 'common.internalError')
      setBannerBuyError(msg)
      toast(msg, 'error')
    } finally {
      setBannerBuying(false)
    }
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (saving || saveLockRef.current) return
    setSaveError('')
    setSaveErrorNeedsStore(false)
    setSaveSuccess('')

    const session = getSession()
    if (!session || session.uid === 1) {
      setSaveError(t('player.edit.login'))
      openAuth('signin')
      return
    }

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
          : renameCost.price !== undefined
            ? fmt('player.edit.rename.confirmGoldPlainMsg', {
                oldName: originalName,
                newName: trimmedName,
                price: renameCost.price.toLocaleString(),
              })
            : fmt('player.edit.rename.confirmGoldPlainMsg', {
                oldName: originalName,
                newName: trimmedName,
                price: '—',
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
      if (!ok) return
    } else {
      saveLockRef.current = true
    }

    setSaving(true)
    try {
      const resp = await savePlayerInfo({
        showDanCertification:
          info?.showDanCertification === undefined ? undefined : showDan ? 1 : 0,
        // showDanRating: info?.showDanRating === undefined ? undefined : showRating ? 1 : 0,
        name: trimmedName || undefined,
        gender: Number(gender),
        area: Number(area),
        birth: formatBirthPayload(birth),
      })
      if (resp.code !== 0) {
        setSaveError(mapSaveError(resp.code))
        setSaveErrorNeedsStore(resp.code === -1)
        if (resp.code === -1) {
          void refreshStoreAndBalance()
        }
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
              showDanCertification:
                prev.showDanCertification === undefined ? undefined : showDan ? 1 : 0,
            }
          : prev,
      )
      if (trimmedName) updateUserName(trimmedName)
      if (isNameChanged) {
        void refreshStoreAndBalance()
      }
      setSaveSuccess(t('player.edit.saved'))
      toast(t('player.edit.saved'))
    } catch (err) {
      console.error(err)
      setSaveError(t('player.edit.error.save'))
    } finally {
      saveLockRef.current = false
      setSaving(false)
    }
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

    setAvatarUploading(true)
    try {
      const sign = await fetchPlayerImageUpload({ type: 0 })
      if (sign.code !== 0 || !sign.url || !sign.meta || !isSafeUploadUrl(sign.url)) {
        setMediaNotice({ tone: 'error', text: t('player.edit.avatar.error') })
        return
      }

      await postFileToOSS(sign.url, sign.meta, avatarFile)

      const saveKey = String(sign.meta.key ?? '').trim() || decodeUploadSaveKey(sign.meta.policy)
      if (!saveKey) {
        setMediaNotice({ tone: 'error', text: t('player.edit.avatar.error') })
        return
      }

      const fin = await finishImageUpload({ path: saveKey })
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
      setMediaNotice({ tone: 'error', text: t('player.edit.avatar.error') })
    } finally {
      setAvatarUploading(false)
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

    setBannerUploading(true)
    try {
      const sign = await fetchPlayerImageUpload({ type: 1 })
      if (sign.code !== 0 || !sign.url || !sign.meta || !isSafeUploadUrl(sign.url)) {
        // Re-check live banner entitlement so expired/unowned users get guided straight to Quick-Buy
        const freshResp = await fetchMyItems().catch(() => undefined)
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

      const saveKey = String(sign.meta.key ?? '').trim() || decodeUploadSaveKey(sign.meta.policy)
      if (!saveKey) {
        setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
        return
      }

      const fin = await finishImageUpload({ path: saveKey })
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
      setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
    } finally {
      setBannerUploading(false)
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

    setBannerDeleting(true)
    try {
      const resp = await deletePlayerBanner()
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
      setMediaNotice({ tone: 'error', text: ct(lang, 'player.banner.error') })
    } finally {
      setBannerDeleting(false)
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

  const displayName = name.trim() || info?.name || info?.username || '—'
  const showBannerImage = Boolean(activeBannerSrc && !bannerImgFailed)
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

  return (
    <div className="player-edit-shell">
      <section className="page-head">
        <div className="detail-crumb-row">
          <BackLink
            fallback={info?.uid ? `/player/${info.uid}` : '/page/all/player'}
            fallbackLabel={t('player.edit.back')}
          />
        </div>
        <div className="page-head-row">
          <div>
            <h1>{t('player.edit.title')}</h1>
            <p className="page-head-sub">{ct(lang, 'player.edit.desc')}</p>
          </div>
        </div>
      </section>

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
        <section className="surface-sheet player-edit-master" aria-busy="true">
          <div className="player-edit-banner is-empty">
            <div className="skel-block" style={{ inlineSize: '100%', blockSize: '100%', borderRadius: 0 }} />
          </div>
          <div className="player-edit-body">
            <div className="player-edit-identity">
              <div className="player-edit-avatar-slot">
                <div className="skel-block" style={{ inlineSize: 80, blockSize: 80 }} />
              </div>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="skel-block" style={{ inlineSize: '28%', blockSize: 22 }} />
                <div className="skel-block" style={{ inlineSize: '46%', blockSize: 13 }} />
              </div>
            </div>
            <div className="player-edit-divider" />
            <div className="player-edit-grid">
              <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
              <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
              <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
              <div className="skel-block" style={{ inlineSize: '100%', blockSize: 44, borderRadius: 14 }} />
            </div>
          </div>
        </section>
      ) : (
        <section className="surface-sheet player-edit-master">
          {/* Hidden native file inputs (never rendered visibly) */}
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

          {/* Interactive Live Profile Banner Stage */}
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
                  {bannerEntitlement.known && bannerEntitlement.hasEntitlement && bannerExpireShort && (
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

          <div className="player-edit-body">
            {/* Live Identity & Avatar Upload Row */}
            <div className="player-edit-identity">
              <div className="player-edit-identity-left">
                <div className="player-edit-avatar-slot">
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
                      key={avatarPreviewUrl || info?.avatar || 'avatar-default'}
                      src={avatarPreviewUrl || avatarUrl(info?.avatar, info?.uid)}
                      seed={info?.uid}
                      alt={displayName}
                      className="avatar-img player-edit-avatar-img"
                      width={80}
                      height={80}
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
                </div>

                <div className="player-edit-identity-meta">
                  <div className="player-edit-name-row">
                    <strong className="player-edit-name" style={{ overflowWrap: 'anywhere' }}>
                      {displayName}
                    </strong>
                    {info?.uid && <span className="pill-tag mono num">UID {info.uid}</span>}
                    {currentGold !== undefined && (
                      <span className="pill-tag num">
                        {fmt('player.edit.goldBalance', { gold: currentGold.toLocaleString() })}
                      </span>
                    )}
                  </div>
                  <p className="player-edit-caption">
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
                </div>
              </div>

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
                  <>
                    <button
                      type="button"
                      className="btn-white btn-sm"
                      disabled={avatarUploading}
                      onClick={() => avatarInputRef.current?.click()}
                    >
                      {ct(lang, 'player.edit.avatar.change')}
                    </button>
                    <Link href="/accounts/config/security" className="btn-white btn-sm">
                      {ct(lang, 'menu.accountSettings')}
                    </Link>
                  </>
                )}
              </div>
            </div>

            {mediaNotice && (
              <div
                className={`player-edit-feedback is-${mediaNotice.tone}`}
                role={mediaNotice.tone === 'error' ? 'alert' : 'status'}
              >
                <span className="player-edit-feedback-dot" aria-hidden="true" />
                <span>{mediaNotice.text}</span>
              </div>
            )}

            <div className="player-edit-divider" aria-hidden="true" />

            {/* Basic Information Form */}
            <form
              className="player-edit-form"
              aria-labelledby="sec-edit-basic"
              onSubmit={handleSave}
            >
              <div className="player-edit-section-head">
                <h2 id="sec-edit-basic">{ct(lang, 'player.edit.section.basic')}</h2>
              </div>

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
              </div>

              {info?.showDanCertification !== undefined && (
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
                  {/* 能力分析开关：rating 数据未接入，先注释保留
                  {info.showDanRating !== undefined && (
                    <label><input type="checkbox" disabled={!showDan} checked={showRating}
                      onChange={e => setShowRating(e.target.checked)} />{t('dan.rating')}</label>
                  )}
                  */}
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

                <button type="submit" className="btn-ink num" disabled={saving}>
                  {saving && <span className="loading-spinner" aria-hidden="true" />}
                  {saveButtonLabel}
                </button>
              </div>
            </form>
          </div>
        </section>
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
