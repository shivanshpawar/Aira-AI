import { useEffect, useRef, useState } from 'react'
import { nanoid } from '@reduxjs/toolkit'
import { useDispatch, useSelector } from 'react-redux'
import { settleDraft, submitDraft } from '../../chats/chatUiSlice.js'
import { apiSlice } from '../../../services/api/apiSlice.js'
import { getErrorMessage } from '../../../services/api/apiError.js'
import { refreshAccessToken } from '../../../services/api/baseQueryWithReauth.js'
import { retryChatMessage, streamChatMessage } from '../../../services/streaming/chatStream.js'
import { messagesApi } from '../messagesApi.js'

// The workspace is keyed by chat ID. Only the mounted conversation owns its
// request controller and transient response. Saved messages live in RTK Query.
export const useChatStream = (chatId) => {
  const dispatch = useDispatch()
  const session = useSelector((state) => state.auth)
  const controllerRef = useRef(null)
  const [stream, setStream] = useState(null)
  const [error, setError] = useState('')

  useEffect(
    () => () => {
      controllerRef.current?.abort()
      controllerRef.current = null
    },
    [],
  )

  const run = async ({ content = '', attachments = [], messageId }) => {
    if (!chatId || !session.accessToken || controllerRef.current) return
    const controller = new AbortController()
    controllerRef.current = controller
    const requestId = nanoid()
    if (!messageId) dispatch(submitDraft({ chatId, requestId }))
    setError('')
    setStream({ prompt: content, attachments, text: '' })

    try {
      const send = messageId ? retryChatMessage : streamChatMessage
      await send({
        chatId,
        messageId,
        content,
        attachments: attachments.map(({ _id }) => _id),
        accessToken: session.accessToken,
        signal: controller.signal,
        refreshAccessToken: () => dispatch(refreshAccessToken(session)),
        onAccepted: () => {
          if (!messageId) dispatch(settleDraft({ chatId, requestId, accepted: true }))
        },
        onChunk: (chunk) => setStream((current) => ({ ...current, text: current.text + chunk })),
      })
    } catch (requestError) {
      if (!messageId) dispatch(settleDraft({ chatId, requestId, accepted: false }))
      if (!controller.signal.aborted) {
        setError(getErrorMessage(requestError, 'The response could not be completed. Please try again.'))
      }
    } finally {
      const mounted = controllerRef.current === controller
      const tags = [
        { type: 'Chat', id: chatId },
        { type: 'ChatList', id: 'ACTIVE' },
      ]
      if (!mounted) tags.push({ type: 'Messages', id: chatId })
      dispatch(apiSlice.util.invalidateTags(tags))
      if (mounted) {
        await dispatch(
          messagesApi.endpoints.getMessages.initiate(chatId, {
            subscribe: false,
            forceRefetch: true,
          }),
        )
        controllerRef.current = null
        setStream(null)
      }
    }
  }

  return {
    start: (content, attachments) => run({ content, attachments }),
    retry: (messageId) => run({ messageId }),
    stop: () => controllerRef.current?.abort(),
    stream,
    error,
    clearError: () => setError(''),
  }
}
