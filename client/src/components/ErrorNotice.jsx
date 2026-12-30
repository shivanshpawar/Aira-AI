import { createContext, useContext, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

const NoticeHost = createContext(null)

// Render above the drawer, outside the scrolling timeline and any inert content.
export const ErrorNotices = ({ children }) => {
  const [host, setHost] = useState(null)
  return (
    <NoticeHost.Provider value={host}>
      <div
        className="error-notices pointer-events-none fixed inset-x-0 z-100 mx-auto flex w-full max-w-lg flex-col gap-2 px-4"
        ref={setHost}
      />
      {children}
    </NoticeHost.Provider>
  )
}

const Notice = ({ host, message, onRetry, onDismiss, retryLabel }) => {
  const [dismissed, setDismissed] = useState(false)
  if (dismissed) {
    // Keep a recovery action available if the error is blocking the page.
    return retryLabel ? (
      <button className="mx-auto my-2 block text-xs text-[#d8f36a] underline" onClick={onRetry} type="button">
        {retryLabel}
      </button>
    ) : null
  }

  return createPortal(
    <div
      className="error-notice pointer-events-auto flex items-center gap-2 border border-[#f07865]/40 border-l-2 border-l-[#f07865] bg-[#211b18] pl-4 pr-1 text-sm text-[#ffc0b6] shadow-xl"
      role="alert"
    >
      <span className="min-w-0 flex-1 py-3 leading-5 wrap-anywhere">{message}</span>
      {onRetry && (
        <button
          className="h-11 shrink-0 px-2 underline underline-offset-4 hover:text-white"
          onClick={onRetry}
          type="button"
        >
          Retry
        </button>
      )}
      <button
        aria-label="Dismiss error"
        className="grid size-11 shrink-0 place-items-center hover:bg-white/5 hover:text-white"
        onClick={() => {
          setDismissed(true)
          onDismiss?.()
        }}
        type="button"
      >
        <X aria-hidden="true" size={17} />
      </button>
    </div>,
    host,
  )
}

const ErrorNotice = ({ message, ...actions }) => {
  const host = useContext(NoticeHost)
  if (!host || !message) return null
  return <Notice key={message} host={host} message={message} {...actions} />
}

export default ErrorNotice
