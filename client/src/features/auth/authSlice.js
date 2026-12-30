import { createSlice } from '@reduxjs/toolkit'

const authSlice = createSlice({
  name: 'auth',
  initialState: {
    accessToken: null,
    status: 'restoring',
    generation: 0,
  },
  reducers: {
    setAccessToken(state, action) {
      state.accessToken = action.payload
      state.status = 'authenticated'
    },
    setSignedOut(state) {
      state.generation += 1
      state.accessToken = null
      state.status = 'signedOut'
    },
    setRestoreFailed(state) {
      state.accessToken = null
      state.status = 'restoreFailed'
    },
    setRestoring(state) {
      state.accessToken = null
      state.status = 'restoring'
    },
  },
})

export const { setAccessToken, setRestoreFailed, setSignedOut, setRestoring } = authSlice.actions
export default authSlice.reducer
