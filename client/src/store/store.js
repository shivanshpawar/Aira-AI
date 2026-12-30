import { configureStore, createListenerMiddleware } from '@reduxjs/toolkit'
import authReducer, { setSignedOut } from '../features/auth/authSlice.js'
import chatUiReducer from '../features/chats/chatUiSlice.js'
import { apiSlice } from '../services/api/apiSlice.js'

const sessionListener = createListenerMiddleware()
sessionListener.startListening({
  actionCreator: setSignedOut,
  effect: (_, { dispatch }) => dispatch(apiSlice.util.resetApiState()),
})

export const store = configureStore({
  reducer: {
    auth: authReducer,
    chatUi: chatUiReducer,
    [apiSlice.reducerPath]: apiSlice.reducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware()
    .prepend(sessionListener.middleware)
    .concat(apiSlice.middleware),
})
