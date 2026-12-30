import { fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import { setAccessToken, setSignedOut } from '../../features/auth/authSlice.js'
import { normalizeApiError } from './apiError.js'

export const apiBaseUrl = (
  import.meta.env?.VITE_API_BASE_URL || (import.meta.env?.PROD ? '/api/v1' : 'http://localhost:5000/api/v1')
).replace(/\/$/, '')
const publicEndpoints = new Set(['login', 'register', 'logout', 'refreshSession'])
const rawBaseQuery = fetchBaseQuery({
  baseUrl: apiBaseUrl,
  credentials: 'include',
  prepareHeaders: (headers, { getState, endpoint }) => {
    const token = getState().auth.accessToken
    if (token && !publicEndpoints.has(endpoint)) headers.set('authorization', `Bearer ${token}`)
    return headers
  },
})

// Both fetch streams and RTK Query can encounter a 401. Each refresh cookie
// can be rotated only once, even when the initiating component unmounts.
const pending = new WeakMap()

// A refresh cookie is shared by tabs, while each Redux store has its own pending requests.
const withCookieLock = (request) => {
  const locks = globalThis.navigator?.locks
  return locks ? locks.request('aira-auth-cookie', request) : request()
}

const rotateCookie = (dispatch, getState) =>
  rawBaseQuery(
    { url: '/auth/refresh', method: 'POST', keepalive: true, cache: 'no-store' },
    { dispatch, getState, endpoint: 'refreshSession', signal: AbortSignal.timeout(45000) },
    {},
  )

export const refreshAccessToken = (session) => async (dispatch, getState) => {
  const current = getState().auth
  session ??= current
  if (current.generation !== session.generation) return null
  if (current.accessToken !== session.accessToken) return current.accessToken
  if (pending.has(getState)) return pending.get(getState)

  const request = withCookieLock(async () => {
    if (getState().auth.generation !== session.generation) return null
    let result = await rotateCookie(dispatch, getState)
    // A reload can interrupt the previous page after the server has rotated its
    // cookie. Allow its Set-Cookie response to arrive before a final decision.
    if (result.error?.status === 401 && result.error.data?.message === 'Invalid session') {
      await new Promise((resolve) => setTimeout(resolve, 300))
      if (getState().auth.generation !== session.generation) return null
      result = await rotateCookie(dispatch, getState)
    }
    if (getState().auth.generation !== session.generation) return null
    if (result.error?.status === 401) {
      dispatch(setSignedOut())
      return null
    }
    const token = result.data?.data?.accessToken
    if (!token) throw result.error || new Error('Could not refresh your session.')
    dispatch(setAccessToken(token))
    return token
  }).finally(() => pending.delete(getState))

  pending.set(getState, request)
  return request
}

export const baseQueryWithReauth = async (args, api, extraOptions) => {
  if (api.endpoint === 'logout') {
    // Let a rotation already in flight finish before sending the cookie to revoke.
    await pending.get(api.getState)?.catch(() => {})
  }

  const session = api.getState().auth
  let result = publicEndpoints.has(api.endpoint)
    ? await withCookieLock(() => rawBaseQuery(args, api, extraOptions))
    : await rawBaseQuery(args, api, extraOptions)
  if (result.error?.status === 401 && !publicEndpoints.has(api.endpoint) && session.accessToken) {
    try {
      const token = await api.dispatch(refreshAccessToken(session))
      if (token && !api.signal.aborted) result = await rawBaseQuery(args, api, extraOptions)
    } catch (error) {
      return { error: normalizeApiError(error) }
    }
  }

  if (result.error) return { error: normalizeApiError(result.error) }
  return { ...result, data: result.data?.success ? result.data.data : result.data }
}
