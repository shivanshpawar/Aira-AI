import DeleteDialog from '../../../components/DeleteDialog.jsx'
import ErrorNotice from '../../../components/ErrorNotice.jsx'
import { useEffect, useRef, useState } from 'react'
import { Archive, Check, MoreHorizontal, Pencil, Pin, RotateCcw, Trash2, X } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  useDeleteChatMutation,
  useRenameChatMutation,
  useToggleArchiveChatMutation,
  useTogglePinChatMutation,
} from '../chatsApi.js'
import { getErrorMessage } from '../../../services/api/apiError.js'
import { ROUTES } from '../../../constants/routes.js'

const ChatListItem = ({ chat, archived = false, onNavigate = () => {} }) => {
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [title, setTitle] = useState(chat.title || '')
  const [error, setError] = useState('')
  const rootRef = useRef(null)
  const actionsRef = useRef(null)
  const { chatId } = useParams()
  const navigate = useNavigate()
  const [renameChat, renameState] = useRenameChatMutation()
  const [togglePin, pinState] = useTogglePinChatMutation()
  const [toggleArchive, archiveState] = useToggleArchiveChatMutation()
  const [deleteChat, deleteState] = useDeleteChatMutation()
  const busy = renameState.isLoading || pinState.isLoading || archiveState.isLoading || deleteState.isLoading

  const runAction = async (action) => {
    if (busy) return
    setError('')
    setMenuOpen(false)
    try {
      await action()
      setRenaming(false)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    }
  }

  const saveTitle = async (event) => {
    event.preventDefault()
    const nextTitle = title.trim()
    if (!nextTitle || nextTitle.length > 120) return
    await runAction(() => renameChat({ chatId: chat._id, title: nextTitle }).unwrap())
  }

  const removeChat = () => {
    runAction(async () => {
      await deleteChat(chat._id).unwrap()
      if (chatId === chat._id) navigate(ROUTES.chats, { replace: true })
    })
  }

  useEffect(() => {
    if (!menuOpen) return undefined
    const closeOnOutsideClick = (event) => {
      if (!rootRef.current?.contains(event.target)) setMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [menuOpen])

  const cancelRename = () => {
    setRenaming(false)
    setError('')
  }

  useEffect(() => {
    if (menuOpen) rootRef.current?.querySelector('[role="group"]')?.scrollIntoView({ block: 'nearest' })
  }, [menuOpen])

  return (
    <div
      className="group relative mb-1"
      ref={rootRef}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !(menuOpen || renaming)) return
        event.preventDefault()
        setMenuOpen(false)
        cancelRename()
      }}
    >
      {renaming ? (
        <form className="flex items-center gap-1 px-1 py-1" onSubmit={saveTitle}>
          <input
            aria-label="Conversation title"
            autoFocus
            className="min-w-0 flex-1 border border-white/20 bg-[#111310] px-2 py-2 text-xs text-[#f4f0e8] outline-none focus:border-[#d8f36a]"
            disabled={busy}
            maxLength={120}
            onChange={(event) => setTitle(event.target.value)}
            value={title}
          />
          <button
            aria-label="Save title"
            className="text-[#d8f36a]"
            disabled={busy || !title.trim()}
            type="submit"
          >
            <Check size={16} />
          </button>
          <button
            aria-label="Cancel rename"
            className="text-[#92958c]"
            disabled={busy}
            onClick={cancelRename}
            type="button"
          >
            <X size={16} />
          </button>
        </form>
      ) : (
        <div
          className={`flex items-center border-l-2 ${chatId === chat._id ? 'border-[#d8f36a] bg-white/5' : 'border-transparent hover:bg-white/4'}`}
        >
          <Link
            aria-current={chatId === chat._id ? 'page' : undefined}
            aria-label={chat.title || 'New Chat'}
            className={`flex min-w-0 flex-1 items-center truncate text-xs px-3 py-3 ${chatId === chat._id ? 'text-[#f4f0e8]' : 'text-[#92958c] hover:text-[#f4f0e8]'}`}
            onClick={() => {
              setMenuOpen(false)
              onNavigate()
            }}
            title={chat.title || 'New Chat'}
            to={`${ROUTES.chats}/${chat._id}`}
          >
            <span className="truncate">{chat.title || 'New Chat'}</span>
          </Link>
          {chat.isPinned && <Pin aria-label="Pinned" className="mr-1 shrink-0 text-[#d8f36a]" size={12} />}
          <button
            aria-expanded={menuOpen}
            aria-label={`Actions for ${chat.title || 'conversation'}`}
            className="mr-1 shrink-0 p-2 text-[#777a72] hover:text-[#f4f0e8]"
            disabled={busy}
            onClick={() => setMenuOpen((open) => !open)}
            ref={actionsRef}
            title="Conversation actions"
            type="button"
          >
            <MoreHorizontal size={16} />
          </button>
        </div>
      )}
      {menuOpen && (
        <div
          aria-label="Conversation actions"
          className="absolute right-1 top-9 z-10 w-36 border border-white/10 bg-[#22251f] py-0.5 text-[11px] shadow-xl"
          role="group"
        >
          {!archived && (
            <button
              className="menu-action"
              disabled={busy}
              onClick={() => runAction(() => togglePin(chat._id).unwrap())}
            >
              <Pin size={14} />
              {chat.isPinned ? 'Unpin' : 'Pin'}
            </button>
          )}
          <button
            className="menu-action"
            disabled={busy}
            onClick={() => {
              setTitle(chat.title || '')
              setRenaming(true)
              setMenuOpen(false)
            }}
          >
            <Pencil size={14} />
            Rename
          </button>
          <button
            className="menu-action"
            disabled={busy}
            onClick={() => runAction(() => toggleArchive(chat._id).unwrap())}
          >
            {archived ? <RotateCcw size={14} /> : <Archive size={14} />}
            {archived ? 'Restore' : 'Archive'}
          </button>
          <button
            className="menu-action menu-action--delete"
            disabled={busy}
            onClick={() => {
              actionsRef.current?.focus({ preventScroll: true })
              setMenuOpen(false)
              setConfirmingDelete(true)
            }}
            type="button"
          >
            <Trash2 size={14} />
            Delete
          </button>
        </div>
      )}
      {confirmingDelete && (
        <DeleteDialog
          disabled={busy}
          onClose={() => setConfirmingDelete(false)}
          onDelete={removeChat}
          title="Delete chat?"
        >
          This will permanently delete{' '}
          <bdi className="font-semibold text-[#f4f0e8]">“{chat.title || 'New Chat'}”</bdi> and all its messages.
        </DeleteDialog>
      )}
      <ErrorNotice message={error} onDismiss={() => setError('')} />
    </div>
  )
}

export default ChatListItem
