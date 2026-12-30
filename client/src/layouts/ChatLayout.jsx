import ErrorNotice from '../components/ErrorNotice.jsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Archive,
  Menu,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings2,
  X,
} from 'lucide-react'
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useSelector } from 'react-redux'
import { useCreateChatMutation, useGetModelsQuery } from '../features/chats/chatsApi.js'
import { useGetCurrentUserQuery } from '../features/auth/authApi.js'
import ChatList from '../features/chats/components/ChatList.jsx'
import { selectDefaults } from '../features/chats/modelSelection.js'
import { getErrorMessage } from '../services/api/apiError.js'
import { ROUTES } from '../constants/routes.js'

const desktopQuery = '(min-width: 64rem)'

const ChatLayout = () => {
  const [desktop, setDesktop] = useState(() => window.matchMedia(desktopQuery).matches)
  const [expanded, setExpanded] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [actionError, setActionError] = useState('')
  const container = useRef(null)
  const openButton = useRef(null)
  const closeButton = useRef(null)
  const sidebar = useRef(null)
  const searchRef = useRef(null)
  const touchStart = useRef(null)
  const navigate = useNavigate()
  const location = useLocation()
  const { chatId } = useParams()
  const { data: user } = useGetCurrentUserQuery()
  const {
    data: catalog,
    error,
    refetch,
    isFetching: loadingModels,
  } = useGetModelsQuery(undefined, { refetchOnMountOrArgChange: 60 })
  const selection = useSelector((state) => state.chatUi.selection)
  const defaults = selectDefaults(catalog, selection)
  const [createChat, { isLoading: creating }] = useCreateChatMutation()

  useLayoutEffect(() => {
    const media = window.matchMedia(desktopQuery)
    const viewport = window.visualViewport
    const root = container.current
    let frame
    let settled
    let fullHeight = viewport?.height || window.innerHeight
    let width = window.innerWidth

    const resize = () => {
      setDesktop(media.matches)
      if (media.matches) {
        setDrawer(false)
        touchStart.current = null
        root.style.removeProperty('--drawer-progress')
      }

      const height = Math.round(viewport?.height || window.innerHeight)
      if (width !== window.innerWidth) {
        width = window.innerWidth
        fullHeight = height
      }
      const editing = document.activeElement?.matches('input, textarea')
      fullHeight = Math.max(fullHeight, height)

      // Android can resize the layout itself. iOS can instead pan a smaller
      // visual viewport. Apply exactly one height and ignore stale scroll offsets.
      const keyboard =
        editing &&
        fullHeight - height > 100 &&
        (!media.matches || window.matchMedia('(pointer: coarse)').matches)
      const maxOffset = Math.max(0, window.innerHeight - height)
      const top = keyboard ? Math.min(maxOffset, Math.max(0, Math.round(viewport?.offsetTop || 0))) : 0
      root.dataset.keyboard = keyboard ? 'open' : 'closed'
      const useViewport = viewport && (!media.matches || keyboard)
      root.style.height = useViewport ? `${height}px` : ''
      root.style.top = useViewport ? `${top}px` : ''
      document.documentElement.style.setProperty('--viewport-offset', `${top}px`)
    }
    const schedule = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(resize)
    }
    const settle = () => {
      schedule()
      window.clearTimeout(settled)
      settled = window.setTimeout(() => {
        resize()
        // Safari can report the old keyboard height for one last viewport event.
        if (!document.activeElement?.matches('input, textarea')) {
          root.style.height = ''
          root.style.top = ''
        }
      }, 350)
    }
    resize()
    media.addEventListener('change', resize)
    viewport?.addEventListener('resize', schedule)
    viewport?.addEventListener('scroll', schedule)
    window.addEventListener('resize', schedule)
    window.addEventListener('pageshow', settle)
    document.addEventListener('focusin', settle)
    document.addEventListener('focusout', settle)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(settled)
      media.removeEventListener('change', resize)
      viewport?.removeEventListener('resize', schedule)
      viewport?.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('pageshow', settle)
      document.removeEventListener('focusin', settle)
      document.removeEventListener('focusout', settle)
      document.documentElement.style.removeProperty('--viewport-offset')
    }
  }, [])

  useEffect(() => {
    setDrawer(false)
    setActionError('')
  }, [location.key])

  useEffect(() => {
    if (!drawer) return
    closeButton.current?.focus({ preventScroll: true })
    const trigger = openButton.current
    return () => trigger?.focus({ preventScroll: true })
  }, [drawer])

  const startChat = async () => {
    if (!defaults || creating) return
    setActionError('')
    try {
      const chat = await createChat(defaults).unwrap()
      navigate(`${ROUTES.chats}/${chat._id}`)
    } catch (requestError) {
      setActionError(getErrorMessage(requestError, 'Could not create a conversation.'))
    }
  }

  const startSwipe = (event) => {
    const touch = event.touches[0]
    touchStart.current =
      !desktop && event.touches.length === 1 && (drawer || touch.clientX < 32)
        ? { x: touch.clientX, y: touch.clientY }
        : null
  }

  const moveSwipe = (event) => {
    const start = touchStart.current
    if (!start || event.touches.length !== 1) return
    const { clientX, clientY } = event.touches[0]
    const dx = clientX - start.x
    const dy = clientY - start.y
    if (!start.width) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      if (Math.abs(dx) <= Math.abs(dy) * 1.5) {
        touchStart.current = null
        return
      }
      start.width = sidebar.current.offsetWidth
    }
    if (!start.width) return
    const progress = Math.min(1, Math.max(0, (drawer ? 1 : 0) + dx / start.width))
    container.current.style.setProperty('--drawer-progress', String(progress))
  }

  const cancelSwipe = () => {
    touchStart.current = null
    container.current.style.removeProperty('--drawer-progress')
  }

  const endSwipe = (event) => {
    const start = touchStart.current
    const touch = event.changedTouches[0]
    cancelSwipe()
    if (!start || !touch) return
    const dx = touch.clientX - start.x
    if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(touch.clientY - start.y) * 1.5) setDrawer(dx > 0)
  }

  const modelError = error
    ? getErrorMessage(error, 'Could not load models.')
    : catalog && !catalog.providers.length
      ? 'No chat models are available. Check the provider keys on the server.'
      : ''
  const renderSidebar = (compact) => {
    const active = desktop ? compact !== expanded : drawer
    return (
      <div
        className={`sidebar-panel flex min-h-0 flex-col ${compact ? 'sidebar-rail' : 'sidebar-full'}`}
        inert={!active}
        aria-hidden={!active}
        id={compact ? undefined : 'sidebar-panel'}
      >
        <div
          className={`workspace-header flex h-18 min-h-18 shrink-0 items-center border-b border-white/10 ${compact ? 'justify-center gap-0 px-1' : 'justify-between px-5'}`}
        >
          {compact ? (
            <div className="group relative grid size-9 place-items-center">
              <Link
                aria-label="Aira AI home"
                className="grid size-9 place-items-center transition-opacity group-hover:opacity-0 group-focus-within:opacity-0"
                to={ROUTES.chats}
              >
                <img alt="" aria-hidden="true" className="size-6 object-contain" src="/logo.png" />
              </Link>
              <button
                aria-label="Expand sidebar"
                aria-expanded={false}
                aria-controls="sidebar-panel"
                className="pointer-events-none absolute inset-0 m-auto grid size-8 place-items-center text-[#92958c] opacity-0 transition-colors group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto hover:bg-white/5 hover:text-[#f4f0e8] focus-visible:pointer-events-auto focus-visible:bg-white/5 focus-visible:opacity-100 focus-visible:text-[#f4f0e8]"
                onClick={() => setExpanded(true)}
                title="Expand sidebar"
                type="button"
              >
                <PanelLeftOpen size={17} />
              </button>
            </div>
          ) : (
            <>
              <Link
                aria-label="Aira AI home"
                className="text-sm font-extrabold tracking-[0.16em]"
                to={ROUTES.chats}
              >
                AIRA AI
              </Link>
              <button
                aria-label="Collapse sidebar"
                aria-expanded={true}
                aria-controls="sidebar-panel"
                className="hidden size-8 shrink-0 place-items-center text-[#92958c] hover:bg-white/5 hover:text-[#f4f0e8] lg:grid"
                onClick={() => setExpanded(false)}
                title="Collapse sidebar"
                type="button"
              >
                <PanelLeftClose size={17} />
              </button>
            </>
          )}
          {!compact && (
            <button
              aria-label="Close navigation"
              ref={closeButton}
              className="text-[#92958c] lg:hidden"
              onClick={() => setDrawer(false)}
            >
              <X size={18} />
            </button>
          )}
        </div>
        <div className={`shrink-0 ${compact ? 'p-2' : 'p-4'}`}>
          <button
            aria-label="New conversation"
            className={`flex h-11 items-center border border-white/15 text-left text-xs font-semibold hover:border-[#d8f36a]/70 hover:text-[#d8f36a] disabled:opacity-50 ${compact ? 'mx-auto size-11 justify-center p-0' : 'w-full justify-between px-3'}`}
            disabled={creating || !defaults}
            onClick={startChat}
            title={compact ? 'New conversation' : undefined}
          >
            <span className={`flex items-center gap-2 ${compact ? 'lg:justify-center' : ''}`}>
              <MessageSquarePlus size={16} />
              <span className={compact ? 'lg:sr-only' : ''}>New conversation</span>
            </span>
          </button>
        </div>
        {compact ? (
          <button
            aria-label="Search conversations"
            className="mx-auto mb-auto grid size-9 shrink-0 place-items-center text-[#777a72] hover:bg-white/5 hover:text-[#f4f0e8]"
            onClick={() => {
              setExpanded(true)
              window.requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }))
            }}
            title="Search conversations"
            type="button"
          >
            <Search size={15} />
          </button>
        ) : (
          <ChatList active={active} onNavigate={() => setDrawer(false)} searchRef={searchRef} />
        )}
        <div className={`shrink-0 border-t border-white/10 ${compact ? 'p-2' : 'p-4'}`}>
          <Link
            aria-label="Archive"
            className={`flex h-9 items-center gap-2 text-xs text-[#92958c] hover:text-[#f4f0e8] ${compact ? 'justify-center px-0' : 'px-2'}`}
            onClick={() => setDrawer(false)}
            title={compact ? 'Archive' : undefined}
            to={ROUTES.archive}
          >
            <Archive size={15} />
            <span className={compact ? 'lg:sr-only' : ''}>Archive</span>
          </Link>
          <Link
            aria-label="Preferences"
            className={`flex h-9 items-center gap-2 text-xs text-[#92958c] hover:text-[#f4f0e8] ${compact ? 'justify-center px-0' : 'px-2'}`}
            onClick={() => setDrawer(false)}
            state={{ chatId }}
            title={compact ? 'Preferences' : undefined}
            to={ROUTES.settings}
          >
            <Settings2 size={15} />
            <span className={compact ? 'lg:sr-only' : ''}>Preferences</span>
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div
      className="workspace fixed inset-x-0 top-0 flex h-dvh min-h-0 overflow-hidden bg-[#111310]"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) setDrawer(false)
      }}
      onTouchCancel={cancelSwipe}
      onTouchMove={moveSwipe}
      data-drawer={drawer ? 'open' : 'closed'}
      onTouchEnd={endSwipe}
      onTouchStart={startSwipe}
      ref={container}
    >
      <ErrorNotice message={actionError} onDismiss={() => setActionError('')} onRetry={startChat} />
      <div
        aria-hidden="true"
        className="drawer-backdrop absolute inset-0 z-20 bg-black/60 lg:hidden"
        onClick={() => setDrawer(false)}
      />
      <aside
        aria-label="Conversations"
        className="chat-sidebar absolute inset-y-0 left-0 z-30 grid shrink-0 overflow-hidden border-r border-white/10 bg-[#191b17] lg:relative"
        data-expanded={expanded}
        id="sidebar"
        inert={!desktop && !drawer}
        ref={sidebar}
      >
        {desktop && renderSidebar(true)}
        {renderSidebar(false)}
      </aside>
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden" inert={drawer}>
        <header className="workspace-header flex h-18 min-h-18 shrink-0 items-center justify-between border-b border-white/10 px-5 sm:px-8">
          <button
            aria-controls="sidebar"
            aria-expanded={drawer}
            aria-label="Open navigation"
            ref={openButton}
            className="text-[#92958c] hover:text-[#f4f0e8] lg:hidden"
            onClick={() => setDrawer(true)}
            type="button"
          >
            <Menu size={20} />
          </button>
          <div className="ml-auto flex items-center gap-3">
            <Link
              aria-label="Open profile"
              className="grid size-8 place-items-center overflow-hidden rounded-full border border-white/15 bg-[#191b17] text-center text-xs font-semibold leading-none text-[#d8f36a] hover:border-[#d8f36a]"
              to={ROUTES.profile}
            >
              {user?.avatar?.url ? (
                <img
                  alt=""
                  aria-hidden="true"
                  className="size-full object-cover object-center"
                  src={user.avatar.url}
                />
              ) : (
                user?.name?.slice(0, 1).toUpperCase()
              )}
            </Link>
          </div>
        </header>
        {modelError && !loadingModels && (
          <ErrorNotice message={modelError} onRetry={refetch} retryLabel="Reload models" />
        )}
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Outlet context={{ catalog, defaults, startChat, creating }} />
        </main>
      </div>
    </div>
  )
}

export default ChatLayout
