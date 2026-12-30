import { useEffect, useState } from 'react'
import { useGetArchivedChatsQuery, useGetChatsQuery } from './chatsApi.js'

export const useChatList = (archived = false) => {
  const [search, setSearch] = useState('')
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(1)
  const params = { page, limit: archived ? 50 : 30, search: term || undefined }
  const active = useGetChatsQuery(params, { skip: archived })
  const archive = useGetArchivedChatsQuery(params, { skip: !archived })
  const { currentData, isFetching, error, refetch } = archived ? archive : active
  const pagination = currentData?.pagination

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setTerm(search.trim())
      setPage(1)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (pagination && page > Math.max(1, pagination.totalPages)) {
      setPage(Math.max(1, pagination.totalPages))
    }
  }, [page, pagination])

  return {
    search,
    setSearch,
    setPage,
    pagination,
    refetch,
    error,
    isFetching,
    loading: !currentData && isFetching,
    chats: currentData?.items || [],
  }
}
