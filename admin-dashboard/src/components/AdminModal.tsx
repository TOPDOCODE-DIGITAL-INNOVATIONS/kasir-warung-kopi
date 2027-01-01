'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export default function AdminModal({ title, description, pending, onClose, children, footer, wide = false, fullOnMobile = false }: {
  title: string; description: string; pending: boolean; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean | 'detail'; fullOnMobile?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close() }, [])
  return <dialog ref={ref} aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
    onCancel={event => { event.preventDefault(); if (!pending) onClose() }}
    className={`m-auto w-[calc(100%_-_2rem)] ${wide === 'detail' ? 'max-w-3xl' : wide ? 'max-w-5xl' : 'max-w-xl'} overflow-hidden border border-gray-200 bg-white p-0 text-gray-900 shadow-xl backdrop:bg-espresso-900/40 ${fullOnMobile ? 'h-dvh max-h-dvh !w-full !max-w-none sm:h-auto sm:max-h-[90dvh] sm:!w-[calc(100%_-_2rem)] sm:!max-w-3xl sm:rounded-xl' : 'max-h-[90dvh] rounded-xl'}`}>
    <div className={`flex flex-col ${fullOnMobile ? 'h-full sm:h-auto sm:max-h-[calc(90dvh-2px)]' : 'max-h-[calc(90dvh-2px)]'}`}>
      <div className="flex shrink-0 items-start justify-between gap-4 border-b border-gray-200/80 px-6 py-4">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="font-sans text-[17px] font-semibold tracking-[-0.015em] text-gray-900">{title}</h2>
          <p id={`${id}-description`} className="mt-0.5 text-[13px] text-gray-500">{description}</p>
        </div>
        <button type="button" aria-label="Tutup dialog" disabled={pending} onClick={onClose} className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50"><X className="h-4 w-4" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      {footer && <div className="shrink-0 border-t border-gray-200/80 bg-gray-50/50 px-6 py-4">{footer}</div>}
    </div>
  </dialog>
}
