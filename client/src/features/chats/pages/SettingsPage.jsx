import ErrorNotice from '../../../components/ErrorNotice.jsx'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Settings2 } from 'lucide-react'
import { useLocation, useOutletContext } from 'react-router-dom'
import { useGetChatQuery } from '../chatsApi.js'
import { useModelSelection } from '../useModelSelection.js'

const PreferenceSelect = ({ label, value, options, disabled = false, onChange }) => {
  const [open, setOpen] = useState(false)
  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const optionRefs = useRef([])
  const selectedIndex = Math.max(
    options.findIndex(({ id }) => id === value),
    0,
  )
  const listboxId = `preferences-${label.toLowerCase().replaceAll(' ', '-')}`

  useEffect(() => {
    if (!open) return undefined
    const closeOnOutsideClick = (event) => {
      if (!containerRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [open])

  useEffect(() => {
    if (open) optionRefs.current[selectedIndex]?.focus()
  }, [open, selectedIndex])

  const selectOption = (option) => {
    if (option.id !== value) onChange(option)
    setOpen(false)
    triggerRef.current?.focus()
  }

  const moveFocus = (index, direction) => {
    const nextIndex = (index + direction + options.length) % options.length
    optionRefs.current[nextIndex]?.focus()
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        aria-controls={listboxId}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={label}
        className="flex h-9 w-full items-center justify-between border border-white/15 bg-[#191b17] px-2.5 text-left text-xs text-[#f4f0e8] outline-none hover:border-[#d8f36a]/60 focus:border-[#d8f36a] disabled:opacity-60"
        disabled={disabled || !options.length}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
          }
        }}
        ref={triggerRef}
        type="button"
      >
        <span>{options.find(({ id }) => id === value)?.label || value || 'Loading...'}</span>
        <ChevronDown
          aria-hidden="true"
          className={`transition-transform ${open ? 'rotate-180' : ''}`}
          size={13}
        />
      </button>
      {open && (
        <div
          aria-label={label}
          className="absolute left-0 right-0 top-full z-20 mt-1 max-h-[min(48cqh,18rem)] overflow-y-auto border border-white/10 bg-[#191b17] shadow-xl"
          id={listboxId}
          role="listbox"
        >
          {options.map((option, index) => (
            <button
              aria-selected={option.id === value}
              className={`flex min-h-6 w-full items-center justify-between border-l-2 px-2.5 text-left text-[9px] outline-none transition-colors ${option.id === value ? 'border-[#d8f36a] bg-white/5 text-[#f4f0e8]' : 'border-transparent text-[#92958c]'} hover:bg-white/5 hover:text-[#f4f0e8] focus:bg-white/5 focus:text-[#f4f0e8]`}
              key={option.id}
              onClick={() => selectOption(option)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  moveFocus(index, 1)
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault()
                  moveFocus(index, -1)
                } else if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  selectOption(option)
                } else if (event.key === 'Escape') {
                  event.preventDefault()
                  setOpen(false)
                  triggerRef.current?.focus()
                }
              }}
              ref={(element) => {
                optionRefs.current[index] = element
              }}
              role="option"
              type="button"
            >
              <span className="whitespace-nowrap">{option.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const SettingsPage = () => {
  const { catalog, defaults } = useOutletContext()
  const { state } = useLocation()
  const chatId = state?.chatId
  const { currentData: chat, isLoading, error, refetch } = useGetChatQuery(chatId, { skip: !chatId })
  const { choose, isLoading: saving, error: saveError, clearError } = useModelSelection(chatId)
  const selection = chatId ? chat : defaults
  const providers = catalog?.providers || []
  const provider = providers.find(({ id }) => id === selection?.provider)
  const disabled = isLoading || saving || !selection
  const changeProvider = (next) => choose({ provider: next.id, model: next.defaultModel })
  const changeModel = (next) => choose({ provider: provider.id, model: next.id })

  return (
    <section className="scrollbar-hidden mx-auto min-h-0 w-full max-w-3xl flex-1 overflow-y-auto overscroll-contain px-5 py-10 pb-12 sm:px-10">
      <p className="mb-3 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-[#70b9ed]">
        <Settings2 size={13} /> Preferences
      </p>
      <h1 className="text-4xl font-semibold">Make AIRA yours</h1>
      <p className="mt-2 text-sm text-[#92958c]">
        {chatId
          ? 'Provider and model changes update this conversation and your defaults for new conversations.'
          : 'Choose how you want AIRA to work with you.'}
      </p>
      {error && (
        <ErrorNotice
          message="Could not load this conversation."
          onRetry={refetch}
          retryLabel="Reload conversation"
        />
      )}
      <div className="mt-10 grid gap-8 border-t border-white/10 py-7 sm:grid-cols-[1fr_208px] sm:items-center">
        <div>
          <h2 className="text-sm font-semibold">AI provider</h2>
          <p className="mt-1 text-xs leading-5 text-[#92958c]">
            Choose the AI that powers your conversations.
          </p>
        </div>
        <PreferenceSelect
          disabled={disabled}
          label={chatId ? 'Conversation AI provider' : 'Default AI provider'}
          onChange={changeProvider}
          options={providers}
          value={selection?.provider}
        />
      </div>
      <p
        aria-live="polite"
        className="mt-3 border-l-2 border-[#d8f36a] pl-3 text-xs leading-5 text-[#92958c] mb-10"
      >
        {saving
          ? 'Saving...'
          : providers.some((item) => item.attachments)
            ? providers.length > 1
              ? 'Use Gemini for file attachments, Groq for fast text conversations.'
              : 'Gemini supports text and file attachments.'
            : 'This setup supports text messages only.'}
      </p>
      <div className="grid gap-8 border-t border-white/10 py-7 sm:grid-cols-[1fr_208px] sm:items-center">
        <div>
          <h2 className="text-sm font-semibold">Default model</h2>
          <p className="mt-1 text-xs leading-5 text-[#92958c]">
            Available models are limited to the selected provider.
          </p>
        </div>
        <PreferenceSelect
          disabled={disabled}
          label={chatId ? 'Conversation model' : 'Default model'}
          onChange={changeModel}
          options={provider?.models || []}
          value={selection?.model}
        />
      </div>
      <ErrorNotice message={saveError} onDismiss={clearError} />
      <p
        aria-live="polite"
        className="mt-3 border-l-2 border-[#d8f36a] pl-3 text-xs leading-5 text-[#92958c]"
      >
        Defaults are held in memory and reset when you close or reload the app.
      </p>
    </section>
  )
}

export default SettingsPage
