import { useSelector } from 'react-redux'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { ROUTES } from '../constants/routes.js'
import SessionRestoreFailure from './SessionRestoreFailure.jsx'

const PublicOnlyRoute = () => {
  const { state } = useLocation()
  const status = useSelector((state) => state.auth.status)

  if (status === 'restoring') {
    return <div className="grid min-h-screen place-items-center text-sm text-[#92958c]">Restoring your space...</div>
  }

  if (status === 'restoreFailed') return <SessionRestoreFailure />

  return status === 'authenticated' ? <Navigate to={state?.from?.pathname || ROUTES.chats} replace /> : <Outlet />
}

export default PublicOnlyRoute
