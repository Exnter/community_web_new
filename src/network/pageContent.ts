import { get, post, type WebResp, type Params } from './pageBase'
import { getJson, postForm } from './api'

export const fetchScorePage = (chartId: number | string, page = 1, from?: number | string) =>
  get<WebResp>('/score/chart', { cid: chartId, page, from })

// /api/score/operation 的 -1/-2/-3 是业务结果码，不是请求失败。
// 若走默认 post()，postForm 会把负码统一抛成 BizError，页面只能显示 "Delete failed"，
// 「没有对应道具」等具体原因就丢了，所以这里让响应原样回到页面按码提示。
export const operateScore = (payload: Params): Promise<WebResp> =>
  postForm<WebResp>('/score/operation', { body: payload, allowBizError: true })

export const fetchEventPage = (eventId: number | string) =>
  get<WebResp>('/score/event', { eid: eventId })

export const fetchEventRank = (eventId: number | string, page = 1) =>
  get<WebResp>('/score/event/rank', { eid: eventId, page })

export const fetchMyItems = () => get<WebResp>('/store/items')

export const useStoreItem = (id: number | string) =>
  postForm<WebResp>('/store/use', { body: { id }, allowBizError: true })

export const buyStoreItem = (id: number | string) =>
  postForm<WebResp>('/store/buy', { body: { id }, allowBizError: true })

export const submitSkin = (payload: Params) => post<WebResp>('/store/skin/submit', payload)

export const setSkinStatus = (payload: Params) =>
  postForm<WebResp>('/store/skin/status', { body: payload, allowBizError: true })

export const deleteSkin = (sid: number | string) =>
  postForm<WebResp>('/store/skin/delete', { body: { sid }, allowBizError: true })

export const removeSkinPreview = (payload: Params) =>
  post<WebResp>('/store/skin/preview/delete', payload)

export const purchaseSkin = (sid: number | string) =>
  postForm<WebResp>('/store/skin/purchase', { body: { sid }, allowBizError: true })

export const fetchSkinList = (params: Params) =>
  getJson<WebResp>('/store/skin/list', { params, allowBizError: true })

export const fetchSkinDetail = (sid: number | string) =>
  getJson<WebResp>('/store/skin/detail', { params: { sid }, allowBizError: true })

export const fetchUploadSign = (params: Params) => get<WebResp>('/upload/sign', params)

export const fetchUploadPage = (type: string, params?: Params) =>
  get<WebResp>('/upload/page', { type, ...params })

export const deleteBanner = () => post<WebResp>('/upload/banner/delete')

export const fetchSubmissionPage = (page = 1) => get<WebResp>('/submission/page', { page })
