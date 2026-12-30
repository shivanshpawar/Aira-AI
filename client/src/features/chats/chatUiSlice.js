import { createSlice } from '@reduxjs/toolkit'
import { setSignedOut } from '../auth/authSlice.js'
import { chatsApi } from './chatsApi.js'

const initialState = { selection: null, drafts: {}, submitting: {} }

const chatUiSlice = createSlice({
  name: 'chatUi',
  initialState,
  reducers: {
    setSelection(state, action) {
      state.selection = action.payload
    },
    updateDraft(state, { payload: { chatId, ...changes } }) {
      const draft = { ...state.drafts[chatId], ...changes }
      if (draft.content || draft.attachments?.length) state.drafts[chatId] = draft
      else delete state.drafts[chatId]
    },
    submitDraft(state, { payload: { chatId, requestId } }) {
      state.submitting[chatId] = { requestId, draft: state.drafts[chatId] }
      delete state.drafts[chatId]
    },
    settleDraft(state, { payload: { chatId, requestId, accepted } }) {
      const pending = state.submitting[chatId]
      if (pending?.requestId !== requestId) return
      // Never clear or replace text entered while waiting for the response headers.
      if (!accepted && pending.draft && !state.drafts[chatId]) {
        state.drafts[chatId] = pending.draft
      }
      delete state.submitting[chatId]
    },
  },
  extraReducers: (builder) => {
    builder.addCase(setSignedOut, () => initialState)
    builder.addMatcher(chatsApi.endpoints.deleteChat.matchFulfilled, (state, action) => {
      delete state.drafts[action.meta.arg.originalArgs]
      delete state.submitting[action.meta.arg.originalArgs]
    })
  },
})

export const { setSelection, updateDraft, submitDraft, settleDraft } = chatUiSlice.actions
export default chatUiSlice.reducer
