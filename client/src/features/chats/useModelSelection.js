import { useState } from 'react'
import { useDispatch } from 'react-redux'
import { chatsApi, useUpdateChatMutation } from './chatsApi.js'
import { setSelection } from './chatUiSlice.js'
import { getErrorMessage } from '../../services/api/apiError.js'

export const useModelSelection = (chatId) => {
  const [updateChat, { isLoading }] = useUpdateChatMutation()
  const dispatch = useDispatch()
  const [error, setError] = useState('')

  const choose = async (selection) => {
    setError('')
    try {
      if (chatId) {
        const saved = await updateChat({ chatId, ...selection }).unwrap()
        dispatch(chatsApi.util.updateQueryData('getChat', chatId, () => saved))
      }
      dispatch(setSelection(selection))
    } catch (error) {
      setError(getErrorMessage(error, 'Could not change the model.'))
    }
  }

  return { choose, isLoading, error, clearError: () => setError('') }
}
