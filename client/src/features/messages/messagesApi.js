import { apiSlice } from '../../services/api/apiSlice.js'

const conversationTags = (_, __, { chatId }) => [
  { type: 'Messages', id: chatId },
  { type: 'Chat', id: chatId },
  { type: 'ChatList', id: 'ACTIVE' },
]

export const messagesApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getMessages: builder.query({
      query: (chatId) => `/messages/${chatId}`,
      providesTags: (_, __, chatId) => [{ type: 'Messages', id: chatId }],
    }),
    sendMessage: builder.mutation({
      query: ({ chatId, content, attachments = [] }) => ({
        url: '/messages',
        method: 'POST',
        body: { chatId, content, attachments },
      }),
      invalidatesTags: conversationTags,
    }),
    editMessage: builder.mutation({
      query: ({ messageId, content, attachments = [] }) => ({
        url: `/messages/${messageId}`,
        method: 'PUT',
        body: { content, attachments },
      }),
      invalidatesTags: conversationTags,
    }),
    regenerateMessage: builder.mutation({
      query: ({ messageId }) => ({ url: `/messages/${messageId}/regenerate`, method: 'POST' }),
      invalidatesTags: conversationTags,
    }),
    deleteMessage: builder.mutation({
      query: ({ messageId }) => ({ url: `/messages/${messageId}`, method: 'DELETE' }),
      invalidatesTags: conversationTags,
    }),
  }),
})

export const {
  useGetMessagesQuery,
  useSendMessageMutation,
  useEditMessageMutation,
  useRegenerateMessageMutation,
  useDeleteMessageMutation,
} = messagesApi
