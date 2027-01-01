import type { FormEvent } from 'react'
import { getCurrentLocale } from '../../i18n'
import { showNotify } from '../../lib/notify'
import { fetchUploadSign } from '../../network/pageContent'
import { finishImageUpload } from '../../network/api'
import { postFileToOSS } from '../../lib/ossUpload'
import {
  MAX_AVATAR_COVER_BYTES,
  MAX_BANNER_BYTES,
  isSafeUploadUrl,
  sanitizeHref,
  validateUploadImage,
} from '../../utils/security'
import { vt } from '../../utils/v3Text'
import type { AnyRec as Rec } from '../../utils/data'


type SignParams = Record<string, string | number | undefined>

export type UpyunSubmitOptions = {
  form: HTMLFormElement | null
  file: File | null
  signParams: SignParams
  defaultHost: string
  // 上传进度百分比；结束时回传 null 让页面清除进度条。
  onProgress?: (percent: number | null) => void
  // 成功后跳转的目标页；不传则刷新当前上传页（老站 return-url 的等价行为）。
  successUrl?: string
}

// OSS PostObject 只接受这些表单字段，多塞 host / expire 之类会被判为 Extra field。
const OSS_FORM_FIELDS = ['policy', 'signature', 'key', 'OSSAccessKeyId', 'success_action_status']

const payloadOf = (resp: Rec): Rec =>
  resp?.data && typeof resp.data === 'object' && !Array.isArray(resp.data)
    ? (resp.data as Rec)
    : (resp ?? {})

const setHidden = (form: HTMLFormElement, name: string, value: string) => {
  const el = form.elements.namedItem(name)
  if (el instanceof HTMLInputElement) {
    el.value = value
    return
  }
  const input = document.createElement('input')
  input.type = 'hidden'
  input.name = name
  input.value = value
  form.appendChild(input)
}

// 图片新上传：ali OSS ma-img 桶的 PostObject 直传 + 主动确认落库。
// key 由服务端下发（不带前导斜杠），/upload/finish 会补成 /avatar/<uid> 等前缀。
const uploadToOSS = async (
  data: Rec,
  file: File,
  key: string,
  defaultHost: string,
  onProgress?: (percent: number | null) => void,
) => {
  const meta: Rec = data.meta && typeof data.meta === 'object' && !Array.isArray(data.meta)
    ? (data.meta as Rec)
    : {}
  const fields: Record<string, string> = {}
  for (const name of OSS_FORM_FIELDS) {
    const value = meta[name] ?? data[name]
    if (value === undefined || value === null || value === '') {
      throw new Error(`missing OSS field: ${name}`)
    }
    fields[name] = String(value)
  }
  const targetHost = String(data.host || defaultHost)
  if (!isSafeUploadUrl(targetHost)) {
    throw new Error('untrusted upload host')
  }
  await postFileToOSS(targetHost, fields, file, (loaded, total) => {
    onProgress?.(total > 0 ? Math.round((loaded / total) * 100) : 0)
  })
  const finish = await finishImageUpload({ path: key })
  if (finish.code !== 0) throw new Error('upload finish failed')
}

const activeUploadForms = new WeakSet<HTMLFormElement>()

export const submitUpyunForm = async (options: UpyunSubmitOptions): Promise<void> => {
  const { form, file, signParams, defaultHost, onProgress, successUrl } = options
  if (!file) {
    showNotify(vt(getCurrentLocale(), 'common.selectFileFirst'), 'err')
    return
  }
  if (!form) return
  if (activeUploadForms.has(form)) return
  if (signParams.type === 0 || signParams.type === 1 || signParams.type === 2) {
    const maxBytes = signParams.type === 1 ? MAX_BANNER_BYTES : MAX_AVATAR_COVER_BYTES
    const check = validateUploadImage(file, maxBytes)
    if (check !== 'ok') {
      showNotify(
        check === 'size'
          ? vt(getCurrentLocale(), 'common.imageTooLarge')
          : vt(getCurrentLocale(), 'common.onlyPngJpeg'),
        'err',
      )
      return
    }
  }
  activeUploadForms.add(form)
  onProgress?.(0)
  try {
    const data = payloadOf((await fetchUploadSign(signParams)) as Rec)
    const key = String(data.key ?? data?.meta?.key ?? '')
    if (key) {
      await uploadToOSS(data, file, key, defaultHost, onProgress)
      showNotify(vt(getCurrentLocale(), 'common.uploadSuccess'), 'succ')
      const safeSuccess = successUrl
        ? sanitizeHref(successUrl, { allowExternal: false, allowHash: false })?.href
        : undefined
      window.setTimeout(() => {
        if (safeSuccess) window.location.href = safeSuccess
        else window.location.reload()
      }, 600)
      return
    }
    const policy = String(data.policy ?? '')
    const signature = String(data.signature ?? '')
    const actionHost = String(data.host || defaultHost)
    if (!policy || !signature || !isSafeUploadUrl(actionHost)) {
      throw new Error('missing or invalid upload target')
    }
    setHidden(form, 'policy', policy)
    setHidden(form, 'signature', signature)
    form.action = actionHost
    form.submit()
  } catch {
    showNotify(vt(getCurrentLocale(), 'common.uploadFailed'), 'err')
  } finally {
    activeUploadForms.delete(form)
    onProgress?.(null)
  }
}

export const onUpyunSubmit = (
  event: FormEvent<HTMLFormElement>,
  options: UpyunSubmitOptions,
): void => {
  event.preventDefault()
  void submitUpyunForm(options)
}
