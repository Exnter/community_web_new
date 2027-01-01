import { useEffect, useRef } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { parsePositiveIntId } from '../utils/security'
import EventDetail from '../pages/score/EventDetail'
import EventList from '../pages/score/EventList'

export function PageRedirect() {
  const { pageId } = useParams()
  const validId = parsePositiveIntId(pageId)
  return <Navigate to={validId ? `/wiki/${validId}` : '/404'} replace />
}

export function EventRoute() {
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  const raw = params.get('eid') ?? params.get('id')
  const id = raw ? Number(raw) : 0
  return id > 0 ? <EventDetail /> : <EventList />
}

export function Logout() {
  const { signOut } = useAuth()
  const didRunRef = useRef(false)
  useEffect(() => {
    if (didRunRef.current) return
    didRunRef.current = true
    signOut()
  }, [signOut])
  return <Navigate to="/index" replace />
}
