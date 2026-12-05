import { useState } from 'react'
import { Shell, DefaultSidebar } from '../../components/Layout'
import { showNotify } from '../../lib/notify'
import { URLS } from '../../lib/urls'
import { createWikiPage, getSession } from '../../network/api'
import { t as i18nT } from '../../i18n'


const query = (k: string): string => new URLSearchParams(window.location.search).get(k) ?? ''

const HELP_LINKS = (
  <>
    <a href={URLS.wiki(3)}>{i18nT('How to create a new article')}</a>,{' '}
    <a href={URLS.wiki(3)}>{i18nT('How to create a new song/chart')}</a>,{' '}
    <a href={URLS.wiki(5)}>{i18nT('About Multi-language')}</a>
  </>
)

// v3 的 /page/create 只创建 article（type=1）：后端 /api/community/wiki/create
// 也只接受 1/5，其它 type 一律归一为 1。老站 wiki_create.html 本来就没有类型
// 切换，Song / Chart / Template 表单和侧栏切换入口一律移除，避免留下会静默
// 建出普通 article 的选项。?title= 仍用于搜索页 / 下载页预填标题。
export default function WikiCreate() {
  const [title, setTitle] = useState<string>(query('title'))
  const [submitting, setSubmitting] = useState(false)

  const onSubmit = async (): Promise<void> => {
    if (submitting) return
    const submitTitle = title.trim()
    if (!submitTitle) return
    const uid = getSession()?.uid ?? 1
    setSubmitting(true)
    try {
      const resp = await createWikiPage({ uid, title: submitTitle, type: 1 })
      if (resp.exist) {
        showNotify(i18nT('The page is already exist.'), 'err')
        return
      }
      if (resp.id) {
        window.location.href = URLS.wiki(resp.id)
        return
      }
      showNotify(i18nT('Failed to craete, please try again later.'), 'err')
    } catch {
      showNotify(i18nT('Failed to craete, please try again later.'), 'err')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Shell
      variant="two-col"
      title="Create pages"
      css={['akari.css']}
      sidebar={<DefaultSidebar />}
    >
      <div className="g_title">{i18nT('Create new page')}</div>
      <div className="g_cont wiki_create">
        <h1 className="help">Help: {HELP_LINKS}</h1>
        <h1><label htmlFor="title">{i18nT('Title')}</label><input type="text" placeholder={i18nT('Article title, song name or chart name')} id="title" value={title} onChange={(e) => setTitle(e.target.value)} /></h1>
        <div className="button">
          <div className="g_btn btn" id="J_submit" onClick={() => { void onSubmit() }}>{i18nT('Submit')}</div>
          <a href="#" onClick={(e) => { e.preventDefault(); window.history.back() }}>{i18nT('Cancel')}</a>
        </div>
        <div className="g_tip">
          <span className="err">{i18nT('Failed to craete, please try again later.')}</span>
          <span>{i18nT('Please fill in title and select language.')}</span>
          <span className="err">{i18nT('The page is already exist.')}<em></em></span>
        </div>
      </div>
    </Shell>
  )
}
