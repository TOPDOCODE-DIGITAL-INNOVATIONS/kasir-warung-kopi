'use client'

import { Printer } from 'lucide-react'
import { ed } from '@/components/editorial'

export default function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className={ed.btn}>
      <Printer aria-hidden="true" className="h-4 w-4" /> Cetak
    </button>
  )
}
