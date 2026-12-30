import { get, post, type WebResp, type Params } from './pageBase'
import { postForm } from './api'

export const saveTalk = (payload: Params) => post<WebResp>('/plugin/talk/save', payload)

export const fetchTalkList = (params: Params) => get<WebResp>('/plugin/talk/list', params)

export const operateTalk = (payload: Params) => post<WebResp>('/plugin/talk/oper', payload)

export const fetchTalkRaw = (id: number | string) => get<WebResp>('/plugin/talk/item', { id })

export const submitVote = (payload: Params) => post<WebResp>('/plugin/vote', payload)

export const fetchUnreadMsg = () => get<WebResp>('/account/msg/unread')

export const deleteUserMsg = () => post<WebResp>('/account/msg/delete')

// 非破坏性标记已读：{ all: 1 } 或 { id: '<plugin_N|notify_N>' }，与 deleteUserMsg 的清空历史区分。
export const markUserMsgRead = (payload: Params) => post<WebResp>('/account/msg/read', payload)

export const fetchAchieveList = (userId: number | string) =>
  get<WebResp>('/account/achieve/list', { touid: userId })

export const operateAchieve = (payload: Params) => post<WebResp>('/account/achieve/oper', payload)

export const fetchInviteInfo = () => get<WebResp>('/account/invite')

export const activateInvite = (code: string) => post<WebResp>('/account/invite/active', { code })

export const fetchPublisher = () => get<WebResp>('/account/publish')

export const operatePublisher = (payload: Params) => post<WebResp>('/account/publish/oper', payload)

export const requestPasswordReset = (email: string) =>
  postForm<WebResp>('/account/password/forget/wt', {
    body: { email },
    auth: false,
    allowBizError: true,
  })

export const resetPassword = (payload: Params) =>
  postForm<WebResp>('/account/password/reset/wt', {
    body: payload,
    auth: false,
    allowBizError: true,
  })

export const requestEmailChange = (email: string) =>
  postForm<WebResp>('/account/email/change', {
    body: { email },
    auth: true,
    allowBizError: true,
  })

export const activateAccount = (key: string) => get<WebResp>('/account/activate/wt', { key }, false)

export const confirmEmail = (key: string) => get<WebResp>('/account/email/confirm/wt', { key }, false)

export const fetchTalkInbox = (page = 1) => get<WebResp>('/talk/user', { page })

export const fetchTalkNotify = (page = 1) => get<WebResp>('/talk/notify', { page })

export const fetchTalkMessage = (host: number | string, guest: number | string) =>
  get<WebResp>('/talk/message', { host, guest })

export const fetchChartTalk = (cid: number | string) => get<WebResp>('/talk/chart', { cid })
