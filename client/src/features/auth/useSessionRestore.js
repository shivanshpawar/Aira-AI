import { useEffect, useRef } from 'react'
import { useDispatch } from 'react-redux'
import { refreshAccessToken } from '../../services/api/baseQueryWithReauth.js'
import { setRestoreFailed, setRestoring } from './authSlice.js'

export const restoreSession = async (dispatch) => {
  dispatch(setRestoring())
  try {
    await dispatch(refreshAccessToken())
  } catch {
    dispatch(setRestoreFailed())
  }
}

export const useSessionRestore = () => {
  const dispatch = useDispatch()
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true

    restoreSession(dispatch)
  }, [dispatch])
}
