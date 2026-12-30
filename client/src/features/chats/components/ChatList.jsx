import ErrorNotice from '../../../components/ErrorNotice.jsx'
import { Search } from 'lucide-react'
import { getErrorMessage } from '../../../services/api/apiError.js'
import ChatListItem from './ChatListItem.jsx'
import { useChatList } from '../useChatList.js'

const ChatList = ({ archived = false, active = true, onNavigate, searchRef }) => {
  const { search, setSearch, setPage, chats, pagination, loading, isFetching, error, refetch } =
    useChatList(archived)

  const notice = archived ? 'py-6 text-sm text-[#92958c]' : 'px-3 py-4 text-xs leading-5 text-[#777a72]'

  return (
    <>
      {!archived && (
        <div className="flex items-center justify-between px-5 pb-2 pt-3 font-mono text-[10px] uppercase tracking-[0.16em] text-[#777a72]">
          <span>Recent</span>
          <span>{chats.length.toString().padStart(2, '0')}</span>
        </div>
      )}
      <label
        className={
          archived
            ? 'mt-8 flex h-11 items-center gap-3 border-b border-white/15 text-[#92958c] focus-within:border-[#d8f36a]'
            : 'mx-4 mb-2 flex h-9 shrink-0 items-center gap-2 border-b border-white/10 px-1 text-[#777a72] focus-within:border-[#d8f36a]'
        }
      >
        <Search size={archived ? 16 : 14} />
        <input
          aria-label={archived ? 'Search archive' : 'Search conversations'}
          className={`min-w-0 flex-1 bg-transparent text-[#f4f0e8] outline-none placeholder:text-[#777a72] ${archived ? 'h-full text-sm' : 'text-xs'}`}
          maxLength={120}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={archived ? 'Search archived conversations' : 'Search conversations'}
          ref={searchRef}
          type="search"
          value={search}
        />
      </label>
      <nav
        aria-busy={isFetching}
        aria-label={archived ? 'Archived conversations' : 'Recent conversations'}
        className={
          archived
            ? 'mt-5 divide-y divide-white/6'
            : 'scrollbar-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4'
        }
      >
        {loading && (
          <p className={notice} role="status">
            {archived ? 'Loading archive...' : 'Loading conversations...'}
          </p>
        )}
        {active && error && !isFetching && (
          <ErrorNotice
            message={getErrorMessage(error, 'Could not load conversations.')}
            onRetry={refetch}
            retryLabel="Reload conversations"
          />
        )}
        {!loading && !error && !chats.length && (
          <p className={notice}>
            {search.trim()
              ? 'No matching conversations.'
              : archived
                ? 'No archived conversations found.'
                : 'Your conversations will appear here.'}
          </p>
        )}
        {chats.map((chat) => (
          <ChatListItem archived={archived} key={chat._id} chat={chat} onNavigate={onNavigate} />
        ))}
        {pagination?.totalPages > 1 && (
          <div
            className={
              archived
                ? 'mt-5 flex items-center justify-between text-xs text-[#92958c]'
                : 'text-xs text-[#92958c]'
            }
          >
            {(archived || pagination.hasPreviousPage) && (
              <button
                aria-label={archived ? 'Previous archived conversation page' : 'Previous chat page'}
                className={`py-2 hover:text-[#f4f0e8] disabled:opacity-40 ${archived ? '' : 'block w-full'}`}
                disabled={!pagination.hasPreviousPage || isFetching}
                onClick={() => setPage((page) => page - 1)}
              >
                Previous page
              </button>
            )}
            {archived && (
              <span>
                Page {pagination.page} of {pagination.totalPages}
              </span>
            )}
            {(archived || pagination.hasNextPage) && (
              <button
                aria-label={archived ? 'Next archived conversation page' : 'Next chat page'}
                className={`py-2 hover:text-[#f4f0e8] disabled:opacity-40 ${archived ? '' : 'block w-full'}`}
                disabled={!pagination.hasNextPage || isFetching}
                onClick={() => setPage((page) => page + 1)}
              >
                Next page
              </button>
            )}
          </div>
        )}
      </nav>
    </>
  )
}

export default ChatList
