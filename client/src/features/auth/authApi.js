import { apiSlice } from '../../services/api/apiSlice.js'
import { setAccessToken, setSignedOut } from './authSlice.js'

const signIn = (builder, url) =>
  builder.mutation({
    query: (body) => ({ url, method: 'POST', body }),
    async onQueryStarted(_, { dispatch, queryFulfilled }) {
      try {
        const { data } = await queryFulfilled
        dispatch(setAccessToken(data.accessToken))
      } catch {
        // RTK Query exposes the validation error to the form.
      }
    },
  })

export const authApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    login: signIn(builder, '/auth/login'),
    register: signIn(builder, '/auth/register'),
    logout: builder.mutation({
      query: () => ({ url: '/auth/logout', method: 'POST' }),
      async onQueryStarted(_, { dispatch, queryFulfilled }) {
        try {
          await queryFulfilled
          dispatch(setSignedOut())
        } catch {
          // A failed request leaves the cookie active. The profile offers a retry.
        }
      },
    }),
    getCurrentUser: builder.query({
      query: () => '/users/me',
      providesTags: ['CurrentUser'],
    }),
    updateProfile: builder.mutation({
      query: (body) => ({ url: '/users/me', method: 'PATCH', body }),
      invalidatesTags: ['CurrentUser'],
    }),
    changePassword: builder.mutation({
      query: (body) => ({ url: '/users/me/password', method: 'PATCH', body }),
    }),
  }),
})

export const {
  useLoginMutation,
  useRegisterMutation,
  useLogoutMutation,
  useGetCurrentUserQuery,
  useUpdateProfileMutation,
  useChangePasswordMutation,
} = authApi
