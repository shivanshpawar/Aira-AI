import { useId, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Trash2, X } from 'lucide-react'

const DeleteDialog = ({ title, children, disabled, onClose, onDelete }) => {
  const dialogRef = useRef(null)
  const id = useId()

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return createPortal(
    <dialog
      aria-describedby={`${id}-description`}
      aria-labelledby={`${id}-title`}
      className="delete-dialog fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overscroll-contain border border-white/10 bg-[#191b17] p-0 text-[#f4f0e8] shadow-2xl backdrop:bg-black/65"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.stopPropagation()
      }}
      onTouchStart={(event) => event.stopPropagation()}
      ref={dialogRef}
      role="alertdialog"
    >
      <div className="relative p-5 sm:p-6">
        <h2 className="flex items-center gap-2.5 pr-8 text-lg font-semibold" id={`${id}-title`}>
          <Trash2 aria-hidden="true" className="shrink-0 text-[#f07865]" size={19} />
          {title}
        </h2>
        <p className="mt-3 text-sm leading-6 wrap-anywhere text-[#cbc8bf]" id={`${id}-description`}>
          {children}
        </p>
        <div className="mt-6 flex justify-end gap-2 text-sm">
          <button
            className="h-11 border border-white/15 px-5 hover:bg-white/5"
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button
            className="h-11 bg-[#f07865] px-5 font-semibold text-[#171912] hover:bg-[#ff9382] disabled:opacity-50"
            disabled={disabled}
            onClick={() => {
              onClose()
              onDelete()
            }}
            type="button"
          >
            Delete
          </button>
        </div>
        <button
          aria-label="Close dialog"
          className="absolute top-3 right-3 grid size-11 place-items-center text-[#92958c] hover:bg-white/5 hover:text-white"
          onClick={onClose}
          type="button"
        >
          <X aria-hidden="true" size={17} />
        </button>
      </div>
    </dialog>,
    document.body,
  )
}

export default DeleteDialog
