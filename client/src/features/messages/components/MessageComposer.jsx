import ErrorNotice from '../../../components/ErrorNotice.jsx'
import { useEffect, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { updateDraft } from '../../chats/chatUiSlice.js'
import { ArrowUp, FileText, Paperclip, Square, X } from 'lucide-react'
import ModelPicker from '../../chats/components/ModelPicker.jsx'
import { useUploadFileMutation } from '../../files/filesApi.js'
import { validateAttachment } from '../../files/fileValidation.js'
import { getErrorMessage } from '../../../services/api/apiError.js'

const attachmentLimit = 10
const attachmentAccept = 'image/*,.pdf,.csv,.log,.markdown,.md,.txt,.json,.xml,.yaml,.yml'

const MessageComposer = ({
  catalog,
  chatId,
  provider,
  model,
  onModelChange,
  onSend,
  onStop,
  isStreaming,
  disabled,
  progress,
}) => {
  const dispatch = useDispatch()
  const draft = useSelector((state) => state.chatUi.drafts[chatId])
  const { content = '', attachments = [] } = draft || {}
  const [attachmentError, setAttachmentError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadFile] = useUploadFileMutation()
  const messageInput = useRef(null)
  const fileInput = useRef(null)
  const activeUpload = useRef(null)
  const providers = catalog?.providers || []
  const attachmentTitle = provider?.attachments
    ? 'Attach files'
    : providers.some((item) => item.attachments)
      ? 'Choose Gemini to attach files'
      : 'File attachments are unavailable'
  const canSend = Boolean(
    provider &&
    content.trim() &&
    !disabled &&
    !isStreaming &&
    !uploading &&
    (!attachments.length || provider.attachments),
  )
  const warning =
    attachmentError ||
    (attachments.length && !provider?.attachments ? 'Choose Gemini or remove these files to send.' : '') ||
    (providers.length && !provider ? 'This model is unavailable. Choose another to continue.' : '')
  const status = uploading ? 'Uploading files…' : progress

  useEffect(() => () => activeUpload.current?.abort(), [])

  const handleFiles = async (event) => {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (!files.length || uploading || disabled || !provider?.attachments) return
    const remaining = attachmentLimit - attachments.length
    let firstError = files.length > remaining ? 'Attach up to 10 files per message.' : ''
    setAttachmentError('')
    setUploading(true)
    const uploadedFiles = [...attachments]
    for (const file of files.slice(0, remaining)) {
      const validationError = validateAttachment(file)
      if (validationError) {
        firstError ||= validationError
        continue
      }

      try {
        activeUpload.current = uploadFile(file)
        const uploaded = await activeUpload.current.unwrap()
        if (!uploaded?._id || uploaded.status !== 'READY') {
          firstError ||= `${file.name} did not finish uploading.`
          continue
        }
        uploadedFiles.push(uploaded)
        dispatch(updateDraft({ chatId, attachments: [...uploadedFiles] }))
      } catch (uploadError) {
        if (uploadError?.name === 'AbortError') break
        firstError ||= getErrorMessage(uploadError, `Could not upload ${file.name}.`)
      } finally {
        activeUpload.current = null
      }
    }
    setUploading(false)
    setAttachmentError(firstError)
  }

  const submit = (event) => {
    event.preventDefault()
    if (!canSend) return
    setAttachmentError('')
    onSend(content.trim(), attachments)
    messageInput.current?.focus({ preventScroll: true })
  }

  const handleKeyDown = (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    if (window.matchMedia('(pointer: coarse)').matches && !event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    if (canSend) event.currentTarget.form?.requestSubmit()
  }

  const chooseModel = (next) => {
    if (attachments.length && !providers.find(({ id }) => id === next.provider)?.attachments) {
      setAttachmentError('Remove the files before switching to a text-only model.')
      return
    }
    setAttachmentError('')
    onModelChange(next)
  }

  const removeAttachment = (id) => {
    dispatch(updateDraft({ chatId, attachments: attachments.filter((file) => file._id !== id) }))
    setAttachmentError('')
  }

  return (
    <div className="composer shrink-0 px-5 pb-5 pt-4 sm:px-8">
      <form className="mx-auto max-w-3xl" onSubmit={submit}>
        {attachments.length > 0 && (
          <ul
            aria-label="Attachments"
            className="aira-scrollbar mb-2 flex max-h-[20cqh] flex-wrap gap-2 overflow-y-auto"
          >
            {attachments.map((file) => (
              <li
                className="flex max-w-full items-center gap-2 border border-white/10 bg-[#191b17] px-2 py-1.5 text-xs text-[#cbc8bf]"
                key={file._id}
              >
                <FileText aria-hidden="true" className="shrink-0 text-[#d8f36a]" size={14} />
                <span className="max-w-48 truncate">{file.originalName || file.fileName}</span>
                <button
                  aria-label={`Remove ${file.originalName || file.fileName}`}
                  className="grid size-6 shrink-0 place-items-center text-[#92958c] hover:text-[#f07865]"
                  disabled={uploading || isStreaming}
                  onClick={() => removeAttachment(file._id)}
                  title="Remove attachment"
                  type="button"
                >
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <ErrorNotice message={warning} onDismiss={() => setAttachmentError('')} />
        {status && (
          <p
            aria-live="polite"
            className="aira-scrollbar mb-2 max-h-[18cqh] overflow-y-auto rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs leading-5 text-[#92958c]"
          >
            {status}
          </p>
        )}
        <div className="flex items-end gap-3 max-[360px]:gap-1 border border-white/15 bg-[#191b17] p-3 focus-within:border-[#d8f36a]/70">
          <input
            ref={fileInput}
            accept={attachmentAccept}
            className="hidden"
            disabled={!provider?.attachments || uploading || isStreaming}
            multiple
            onChange={handleFiles}
            type="file"
          />
          <button
            aria-label="Attach files"
            className="grid size-10 shrink-0 place-items-center text-[#92958c] hover:bg-white/5 hover:text-[#d8f36a] disabled:cursor-not-allowed disabled:opacity-40"
            disabled={
              !provider?.attachments ||
              disabled ||
              isStreaming ||
              uploading ||
              attachments.length >= attachmentLimit
            }
            onClick={() => fileInput.current?.click()}
            title={attachmentTitle}
            type="button"
          >
            <Paperclip size={18} />
          </button>
          <textarea
            ref={messageInput}
            aria-label="Message"
            className="aira-scrollbar max-h-48 min-h-12 min-w-0 flex-1 resize-y bg-transparent px-1 py-2 text-[15px] leading-6 text-[#f4f0e8] outline-none placeholder:text-[#777a72]"
            maxLength={10000}
            onChange={(event) => dispatch(updateDraft({ chatId, content: event.target.value }))}
            onKeyDown={handleKeyDown}
            placeholder="Write a message..."
            value={content}
          />
          <ModelPicker
            disabled={disabled || isStreaming || uploading}
            providers={providers}
            onChange={chooseModel}
            value={model}
          />
          {isStreaming ? (
            <button
              aria-label="Stop response"
              className="grid size-10 shrink-0 place-items-center bg-[#f07865] text-[#171310] transition hover:bg-[#ff9582]"
              onClick={onStop}
              title="Stop response"
              type="button"
            >
              <Square size={15} fill="currentColor" />
            </button>
          ) : (
            <button
              aria-label="Send message"
              className="grid size-10 shrink-0 place-items-center bg-[#d8f36a] text-[#111310] transition hover:bg-[#e5ff85] disabled:bg-white/10 disabled:text-[#777a72]"
              disabled={!canSend}
              title="Send message"
              type="submit"
            >
              <ArrowUp size={18} />
            </button>
          )}
        </div>
        <footer className="mt-2 text-center font-mono text-[10px] uppercase tracking-wider text-[#777a72]">
          © {new Date().getFullYear()} AIRA AI. All rights reserved.
        </footer>
      </form>
    </div>
  )
}

export default MessageComposer
