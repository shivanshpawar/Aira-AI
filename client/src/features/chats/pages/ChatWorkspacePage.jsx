import ErrorNotice from '../../../components/ErrorNotice.jsx'
import { ArrowUpRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import { useGetChatQuery } from '../chatsApi.js'
import { ROUTES } from '../../../constants/routes.js'
import {
  useDeleteMessageMutation,
  useEditMessageMutation,
  useGetMessagesQuery,
  useRegenerateMessageMutation,
} from '../../messages/messagesApi.js'
import MessageTimeline from '../../messages/components/MessageTimeline.jsx'
import MessageComposer from '../../messages/components/MessageComposer.jsx'
import { useChatStream } from '../../messages/hooks/useChatStream.js'
import { getErrorMessage } from '../../../services/api/apiError.js'
import { useModelSelection } from '../useModelSelection.js'

const NewChat = () => {
  const { defaults, creating, startChat } = useOutletContext()

  return (
    <section className="relative flex min-h-0 flex-1 flex-col items-center justify-center-safe overflow-y-auto [&>*]:shrink-0 px-6 py-12 text-center">
      <div className="pointer-events-none absolute left-0 top-0 h-px w-full bg-linear-to-r from-transparent via-[#d8f36a]/30 to-transparent" />
      <div className="mb-7 grid size-14 place-items-center border border-[#d8f36a]/30">
        <img alt="Aira AI" className="size-10 object-contain" src="/logo.png" />
      </div>
      <p className="mb-8 font-mono text-xs uppercase tracking-[0.2em] text-(--color-lime)">
        Your thinking space
      </p>
      <h1 className="max-w-2xl text-4xl font-semibold leading-tight text-[#f4f0e8] sm:text-5xl">
        Hey, what's in your mind?
      </h1>
      <p className="mt-4 max-w-md text-sm leading-6 text-[#92958c]">
        Ask a question, follow a thought, or share a fresh idea.
      </p>
      <button
        className="mt-9 flex h-12 items-center gap-3 bg-[#d8f36a] px-5 text-sm font-bold text-[#171912] transition hover:bg-[#e5ff85] disabled:opacity-60"
        disabled={!defaults || creating}
        onClick={startChat}
      >
        <img alt="" aria-hidden="true" className="size-5 object-contain brightness-0" src="/logo.png" />
        {creating ? 'Opening a new space...' : 'Start conversation'}
        <ArrowUpRight size={16} />
      </button>
    </section>
  )
}

const Conversation = ({ chatId }) => {
  const { catalog } = useOutletContext()
  const { currentData: chat, isLoading, error: chatError, refetch: reloadChat } = useGetChatQuery(chatId)
  const {
    currentData: messages,
    error: historyError,
    refetch,
    isFetching,
  } = useGetMessagesQuery(chatId, { refetchOnMountOrArgChange: true })
  const model = useModelSelection(chatId)
  const [editMessage, editing] = useEditMessageMutation()
  const [regenerateMessage, regenerating] = useRegenerateMessageMutation()
  const [deleteMessage, deleting] = useDeleteMessageMutation()
  const [editingId, setEditingId] = useState(null)
  const [actionError, setActionError] = useState('')
  const { start, stop, retry, stream, error, clearError } = useChatStream(chatId)
  const providers = catalog?.providers || []
  const provider = providers.find(
    ({ id, models }) => id === chat?.provider && models.some(({ id: modelId }) => modelId === chat.model),
  )
  const latest = messages?.at(-1)
  const pending = !stream && latest?.status === 'GENERATING'
  const progress = editing.isLoading
    ? 'Saving and resending…'
    : regenerating.isLoading
      ? 'Regenerating…'
      : deleting.isLoading
        ? 'Deleting…'
        : model.isLoading
          ? 'Changing model…'
          : ''
  const busy = Boolean(stream || progress || pending || isFetching || historyError || !messages)

  useEffect(() => {
    // A disconnect can reach the browser before the API records CANCELLED.
    if (!pending || historyError || isFetching) return
    const timer = window.setTimeout(refetch, 2000)
    return () => window.clearTimeout(timer)
  }, [pending, historyError, isFetching, refetch])

  const runAction = async (mutation, body) => {
    if (busy) return false
    setActionError('')
    clearError()
    model.clearError()
    try {
      await mutation({ chatId, ...body }).unwrap()
      return true
    } catch (requestError) {
      setActionError(getErrorMessage(requestError))
      return false
    }
  }

  if (isLoading)
    return (
      <p className="m-auto text-sm text-[#92958c]" role="status">
        Opening conversation...
      </p>
    )
  if (!chat)
    return (
      <div className="m-auto px-5 text-center text-sm">
        <ErrorNotice message={getErrorMessage(chatError, 'This conversation is unavailable.')} />
        <button className="mr-4 h-11 underline" onClick={reloadChat}>
          Retry
        </button>
        <Link className="text-[#d8f36a]" to={ROUTES.chats}>
          Back to chats
        </Link>
      </div>
    )

  const failure = historyError || chatError
  return (
    <>
      <MessageTimeline
        busy={busy}
        editingMessageId={editingId}
        setEditingMessageId={setEditingId}
        canGenerate={Boolean(provider)}
        isLoading={!messages && !historyError}
        isStreaming={Boolean(stream)}
        messages={messages || []}
        onDelete={(messageId) => runAction(deleteMessage, { messageId })}
        onEditMessage={(message) => runAction(editMessage, message)}
        onRegenerate={(messageId) => runAction(regenerateMessage, { messageId })}
        onRetry={(id) => {
          setActionError('')
          model.clearError()
          retry(id)
        }}
        showEmpty={!failure}
        streamingAttachments={stream?.attachments}
        streamingPrompt={stream?.prompt}
        streamingText={stream?.text}
      />
      {failure && !isFetching && (
        <ErrorNotice
          message={getErrorMessage(failure, 'Could not refresh this conversation.')}
          retryLabel="Reload conversation"
          onRetry={() => {
            if (chatError) reloadChat()
            if (historyError) refetch()
          }}
        />
      )}
      <ErrorNotice
        message={model.error || actionError || error}
        onDismiss={() => {
          setActionError('')
          model.clearError()
          clearError()
        }}
      />
      <MessageComposer
        catalog={catalog}
        chatId={chat._id}
        disabled={busy || Boolean(chatError || editingId)}
        isStreaming={Boolean(stream)}
        model={chat.model}
        onModelChange={(selection) => {
          clearError()
          setActionError('')
          model.choose(selection)
        }}
        onSend={(content, attachments) => {
          setActionError('')
          model.clearError()
          return start(content, attachments)
        }}
        onStop={stop}
        progress={progress || (pending ? 'Waiting for the reply…' : '')}
        provider={provider}
      />
    </>
  )
}

const ChatWorkspacePage = () => {
  const { chatId } = useParams()
  return chatId ? <Conversation chatId={chatId} key={chatId} /> : <NewChat />
}

export default ChatWorkspacePage
