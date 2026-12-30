import { lazy, memo, Suspense, useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  Check,
  ChevronsDown,
  ChevronsUp,
  Copy,
  FileText,
  Pencil,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import DeleteDialog from '../../../components/DeleteDialog.jsx'
import MessageEditForm from './MessageEditForm.jsx'
const CodeHighlighter = lazy(() => import('./CodeHighlighter.jsx'))

const CodeBlock = ({ language, code }) => {
  const [copied, setCopied] = useState(false)

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="relative my-4 min-w-0 max-w-full overflow-hidden border border-white/10 bg-[#161815] shadow-[0_12px_30px_rgb(0_0_0/18%)]">
      <div className="flex h-10 items-center justify-between border-b border-white/10 bg-[#20231e] pl-3 pr-1.5">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#a9aca3]">
          {language || 'Code'}
        </span>
        <button
          aria-label={copied ? 'Code copied' : 'Copy code'}
          className="flex h-7 items-center gap-1.5 px-2 text-[11px] text-[#d7d9ce] transition hover:bg-white/10 hover:text-white"
          onClick={copyCode}
          title={copied ? 'Copied' : 'Copy code'}
          type="button"
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <Suspense
        fallback={
          <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-6 text-[#d7d9ce]">
            <code>{code}</code>
          </pre>
        }
      >
        <CodeHighlighter code={code} language={language} />
      </Suspense>
    </div>
  )
}

const Markdown = memo(function Markdown({ content }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        pre({ children }) {
          return children
        },
        code({ className, children }) {
          const language = /language-(\w+)/.exec(className || '')?.[1]
          const content = String(children).replace(/\n$/, '')
          if (language || String(children).includes('\n')) {
            return <CodeBlock code={content} language={language} />
          }
          return (
            <code className="message-inline-code bg-white/10 px-1 py-0.5 font-mono text-[0.92em] text-[#d8f36a]">
              {children}
            </code>
          )
        },
        a({ children, href, title }) {
          return (
            <a
              className="text-[#70b9ed] underline underline-offset-4"
              rel="noreferrer"
              target="_blank"
              href={href}
              title={title}
            >
              {children}
            </a>
          )
        },
      }}
    >
      {content}
    </ReactMarkdown>
  )
})

const UserInputContent = ({ content, className, markdown = true, expanded = false }) => {
  const isLong = content.length > 500
  const isCollapsed = isLong && !expanded

  return (
    <>
      <div className={`relative ${isCollapsed ? 'max-h-40 overflow-hidden' : ''}`}>
        {markdown ? (
          <div className={className}>
            <Markdown content={content} />
          </div>
        ) : (
          <div className={className}>{content}</div>
        )}
        {isCollapsed && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-linear-to-t from-[#1c1e1a] to-transparent"
          />
        )}
      </div>
    </>
  )
}

const AttachmentList = ({ attachments = [] }) =>
  attachments.length > 0 && (
    <ul aria-label="Message attachments" className="mt-3 flex flex-wrap gap-2">
      {attachments.map((file) => (
        <li className="min-w-0 max-w-full" key={file._id || file.url}>
          <a
            className="flex max-w-[min(16rem,100%)] items-center gap-2 border border-white/10 bg-[#191b17] px-2 py-1.5 text-xs text-[#cbc8bf] hover:border-[#70b9ed]/50 hover:text-white"
            href={file.url || undefined}
            rel="noreferrer"
            target={file.url ? '_blank' : undefined}
          >
            <FileText aria-hidden="true" className="shrink-0 text-[#d8f36a]" size={14} />
            <span className="truncate">{file.originalName || file.fileName || 'Attachment'}</span>
          </a>
        </li>
      ))}
    </ul>
  )

const MessageTimeline = ({
  messages,
  isLoading,
  isStreaming = false,
  streamingPrompt = '',
  streamingAttachments = [],
  streamingText = '',
  busy,
  canGenerate,
  showEmpty,
  editingMessageId,
  setEditingMessageId,
  onEditMessage,
  onRegenerate,
  onRetry,
  onDelete,
}) => {
  const scrollRegionRef = useRef(null)
  const shouldFollowStreamRef = useRef(true)
  const [showGoToBottom, setShowGoToBottom] = useState(false)
  const [copiedMessageId, setCopiedMessageId] = useState(null)
  const [deleteId, setDeleteId] = useState(null)
  const [expandedUserInputs, setExpandedUserInputs] = useState(() => new Set())
  const [streamingPromptExpanded, setStreamingPromptExpanded] = useState(false)
  const copyTimeoutRef = useRef(null)
  const actionsUnavailable = Boolean(editingMessageId || busy)
  const displayedStreamingText = useDeferredValue(streamingText)

  useEffect(() => {
    const region = scrollRegionRef.current
    if (!region) return
    const resize = new ResizeObserver(() => {
      if (shouldFollowStreamRef.current) region.scrollTop = region.scrollHeight
      updateScrollPosition()
    })
    resize.observe(region)
    return () => resize.disconnect()
  }, [isLoading])

  useLayoutEffect(() => {
    const scrollRegion = scrollRegionRef.current
    if (!scrollRegion) return
    if (shouldFollowStreamRef.current) scrollRegion.scrollTop = scrollRegion.scrollHeight
    updateScrollPosition()
  }, [displayedStreamingText, isStreaming, messages])

  const updateScrollPosition = () => {
    const scrollRegion = scrollRegionRef.current
    if (!scrollRegion) return
    const distanceFromBottom = scrollRegion.scrollHeight - scrollRegion.scrollTop - scrollRegion.clientHeight
    shouldFollowStreamRef.current = distanceFromBottom < 96
    setShowGoToBottom(scrollRegion.scrollHeight > scrollRegion.clientHeight + 96 && distanceFromBottom >= 96)
  }

  const goToBottom = () => {
    const scrollRegion = scrollRegionRef.current
    if (!scrollRegion) return
    shouldFollowStreamRef.current = true
    scrollRegion.scrollTo({ top: scrollRegion.scrollHeight, behavior: 'smooth' })
  }

  const toggleUserInput = (messageId) => {
    setExpandedUserInputs((current) => {
      const next = new Set(current)
      if (next.has(messageId)) next.delete(messageId)
      else next.add(messageId)
      return next
    })
  }

  useEffect(() => () => window.clearTimeout(copyTimeoutRef.current), [])

  const copyMessage = async (messageId, content) => {
    try {
      await navigator.clipboard.writeText(content)
      setCopiedMessageId(messageId)
      window.clearTimeout(copyTimeoutRef.current)
      copyTimeoutRef.current = window.setTimeout(() => setCopiedMessageId(null), 1400)
    } catch {
      const fallback = document.createElement('textarea')
      fallback.value = content
      fallback.setAttribute('readonly', '')
      fallback.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
      document.body.appendChild(fallback)
      fallback.select()
      const copied = document.execCommand('copy')
      fallback.remove()
      if (!copied) return
      setCopiedMessageId(messageId)
      window.clearTimeout(copyTimeoutRef.current)
      copyTimeoutRef.current = window.setTimeout(() => setCopiedMessageId(null), 1400)
    }
  }

  if (isLoading)
    return (
      <div className="grid flex-1 place-items-center text-sm text-[#92958c]">Loading conversation...</div>
    )

  return (
    <div className="relative min-h-0 flex-1">
      <div
        className="message-scroll-region scrollbar-hidden h-full overflow-x-hidden overflow-y-auto overscroll-contain px-5 py-8 sm:px-8"
        onScroll={updateScrollPosition}
        ref={scrollRegionRef}
      >
        <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-9">
          {showEmpty && !isStreaming && messages.length === 0 && (
            <div className="py-16 text-center">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#d8f36a]">
                Let's go buddy
              </p>
              <p className="mt-3 text-2xl font-semibold text-[#f4f0e8]">Start wherever your mind is.</p>
            </div>
          )}
          {messages.map((message, index) => {
            const isUser = message.role === 'USER'
            const isLatest = index === messages.length - 1
            const hasPrompt =
              isLatest &&
              messages.some(
                (item) => item.role === 'USER' && (!message.replyTo || item._id === message.replyTo),
              )
            const canRegenerate = hasPrompt && message.role === 'ASSISTANT' && message.status === 'COMPLETED'
            const canRetry =
              hasPrompt && message.role === 'ASSISTANT' && ['FAILED', 'CANCELLED'].includes(message.status)
            const isEditing = editingMessageId === message._id
            const isLongUserInput = isUser && (message.content?.length ?? 0) > 500
            const isUserInputExpanded = expandedUserInputs.has(message._id)

            return (
              <article
                className={`group flex w-full min-w-0 flex-col ${isUser ? 'items-end' : 'items-start'}`}
                key={message._id}
              >
                <div
                  className={`min-w-0 ${isUser ? `${isEditing ? 'w-full max-w-none' : 'max-w-[min(100%,680px)]'} border border-white/10 bg-[#1c1e1a] px-4 py-3` : 'w-full max-w-none bg-[#191b17]/35 px-4 py-4 sm:px-5'}`}
                >
                  {!isUser && (
                    <div className="mb-3 font-mono text-[9px] uppercase tracking-[0.16em] text-[#9fa39a]">
                      Aira
                      {message.status && message.status !== 'COMPLETED' && (
                        <span className="ml-2 text-[#f07865]" title={message.metadata?.error?.message}>
                          {message.status.toLowerCase()}
                        </span>
                      )}
                    </div>
                  )}
                  {isEditing ? (
                    <MessageEditForm
                      replacesLater={!isLatest}
                      disabled={busy}
                      message={message}
                      onCancel={() => setEditingMessageId(null)}
                      onSave={onEditMessage}
                    />
                  ) : isUser ? (
                    message.content?.trim() && (
                      <UserInputContent
                        className="message-markdown min-w-0 max-w-full wrap-break-word text-[15px] leading-7 text-[#e8e5dc]"
                        content={message.content}
                        expanded={isUserInputExpanded}
                      />
                    )
                  ) : (
                    <div className="message-markdown min-w-0 max-w-full wrap-break-word text-[15px] leading-7 text-[#e8e5dc]">
                      {message.content?.trim() && <Markdown content={message.content} />}
                    </div>
                  )}
                  <AttachmentList attachments={message.attachments} />
                </div>
                {!isEditing && (
                  <div
                    className={`message-actions mt-1 flex flex-wrap items-center gap-1 transition-opacity ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <button
                      aria-label={
                        copiedMessageId === message._id
                          ? 'Message copied'
                          : `Copy ${isUser ? 'message' : 'response'}`
                      }
                      className="grid size-8 place-items-center text-[#92958c] hover:bg-white/5 hover:text-[#f4f0e8] disabled:opacity-40"
                      disabled={!message.content}
                      onClick={() => copyMessage(message._id, message.content)}
                      title={copiedMessageId === message._id ? 'Copied' : 'Copy'}
                      type="button"
                    >
                      {copiedMessageId === message._id ? <Check size={15} /> : <Copy size={15} />}
                    </button>
                    {isLongUserInput && (
                      <button
                        aria-expanded={isUserInputExpanded}
                        aria-label={isUserInputExpanded ? 'Show less' : 'Show more'}
                        className="grid size-8 cursor-pointer place-items-center text-[#92958c] hover:bg-white/5 hover:text-[#f4f0e8]"
                        onClick={() => toggleUserInput(message._id)}
                        title={isUserInputExpanded ? 'Show less' : 'Show more'}
                        type="button"
                      >
                        {isUserInputExpanded ? <ChevronsUp size={15} /> : <ChevronsDown size={15} />}
                      </button>
                    )}
                    {isUser && (
                      <button
                        aria-label="Edit and resend message"
                        className="grid size-8 cursor-pointer place-items-center text-[#92958c] hover:bg-white/5 hover:text-[#f4f0e8] disabled:opacity-40"
                        disabled={actionsUnavailable || !canGenerate}
                        onClick={() => setEditingMessageId(message._id)}
                        title="Edit and resend"
                        type="button"
                      >
                        <Pencil size={15} />
                      </button>
                    )}
                    {canRegenerate && (
                      <button
                        aria-label="Regenerate response"
                        className="grid size-8 cursor-pointer place-items-center text-[#92958c] hover:bg-white/5 hover:text-[#f4f0e8] disabled:opacity-40"
                        disabled={actionsUnavailable || !canGenerate}
                        onClick={() => onRegenerate(message._id)}
                        title="Regenerate response"
                        type="button"
                      >
                        <RotateCw size={15} />
                      </button>
                    )}
                    {canRetry && (
                      <button
                        aria-label="Retry response"
                        className="grid size-8 cursor-pointer place-items-center text-[#92958c] hover:bg-white/5 hover:text-[#f4f0e8] disabled:opacity-40"
                        disabled={actionsUnavailable || !canGenerate}
                        onClick={() => onRetry(message._id)}
                        title="Retry response"
                        type="button"
                      >
                        <RotateCcw size={15} />
                      </button>
                    )}
                    <button
                      aria-label={`Delete ${isUser ? 'message' : 'response'}`}
                      className="grid size-8 cursor-pointer place-items-center text-[#92958c] hover:bg-[#f07865]/10 hover:text-[#f07865] disabled:opacity-40"
                      disabled={actionsUnavailable}
                      onClick={() => setDeleteId(message._id)}
                      title="Delete message"
                      type="button"
                    >
                      <Trash2 size={15} />
                    </button>
                    {deleteId === message._id && (
                      <DeleteDialog
                        disabled={actionsUnavailable}
                        onClose={() => setDeleteId(null)}
                        onDelete={() => onDelete(message._id)}
                        title={isUser ? 'Delete message?' : 'Delete reply?'}
                      >
                        Only this {isUser ? 'message' : 'reply'} will be deleted. You can’t undo this.
                      </DeleteDialog>
                    )}
                  </div>
                )}
              </article>
            )
          })}
          {isStreaming && streamingPrompt && (
            <article className="flex w-full min-w-0 justify-end">
              <div className="flex min-w-0 max-w-[min(100%,680px)] flex-col items-end">
                <div className="min-w-0 max-w-full border border-white/10 bg-[#1c1e1a] px-4 py-3">
                  <UserInputContent
                    className="whitespace-pre-wrap wrap-anywhere text-sm leading-7 text-[#e8e5dc]"
                    content={streamingPrompt}
                    expanded={streamingPromptExpanded}
                    markdown={false}
                  />
                  <AttachmentList attachments={streamingAttachments} />
                </div>
                {streamingPrompt.length > 500 && (
                  <div className="mt-1 flex">
                    <button
                      aria-expanded={streamingPromptExpanded}
                      aria-label={streamingPromptExpanded ? 'Show less' : 'Show more'}
                      className="grid size-8 place-items-center text-[#92958c] hover:bg-white/5 hover:text-[#f4f0e8]"
                      onClick={() => setStreamingPromptExpanded((value) => !value)}
                      title={streamingPromptExpanded ? 'Show less' : 'Show more'}
                      type="button"
                    >
                      {streamingPromptExpanded ? <ChevronsUp size={15} /> : <ChevronsDown size={15} />}
                    </button>
                  </div>
                )}
              </div>
            </article>
          )}
          {isStreaming && (
            <article className="flex w-full min-w-0 justify-start">
              <div className="w-full min-w-0 bg-[#191b17]/35 px-4 py-4 sm:px-5">
                <div className="message-markdown min-w-0 max-w-full wrap-break-word text-[15px] leading-7 text-[#e8e5dc]">
                  {displayedStreamingText ? (
                    <Markdown content={displayedStreamingText} />
                  ) : (
                    <span
                      aria-label="Aira is thinking"
                      className="inline-flex items-center gap-1 text-[#92958c]"
                    >
                      <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.2s]" />
                      <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.1s]" />
                      <span className="size-1.5 animate-bounce rounded-full bg-current" />
                    </span>
                  )}
                </div>
              </div>
            </article>
          )}
        </div>
      </div>
      {showGoToBottom && (
        <button
          aria-label="Go to bottom"
          className="absolute bottom-5 left-1/2 z-10 grid size-10 -translate-x-1/2 place-items-center rounded-full border border-[#d8f36a] bg-[#d8f36a] text-[#171912] shadow-lg transition hover:bg-[#e5ff85]"
          onClick={goToBottom}
          title="Go to bottom"
          type="button"
        >
          <ArrowDown aria-hidden="true" size={16} />
        </button>
      )}
    </div>
  )
}

export default MessageTimeline
