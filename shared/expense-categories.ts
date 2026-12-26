export const SALARY_EXPENSE_CATEGORY = 'Gaji Karyawan'

export const EXPENSE_CATEGORIES = {
  daily: ['Bahan Baku', 'Es Batu', 'Gas', 'Air Galon', 'Cup / Plastik', 'Susu', 'Gula', 'Transport', 'Lain-lain'],
  monthly: ['Sewa Tempat', SALARY_EXPENSE_CATEGORY, 'Listrik', 'Air PDAM', 'Internet / Wifi', 'Iuran / Retribusi', 'Perawatan Alat', 'Bahan Baku', 'Lain-lain'],
}

/** Kategori pengeluaran yang ditampilkan di aplikasi kasir (gaji karyawan hanya di dashboard admin). */
export const POS_EXPENSE_CATEGORIES = {
  daily: EXPENSE_CATEGORIES.daily,
  monthly: EXPENSE_CATEGORIES.monthly.filter((category) => category !== SALARY_EXPENSE_CATEGORY),
}

/** Pengeluaran gaji pegawai (dari modul Gaji Pegawai maupun kategori Gaji Karyawan) tidak ditampilkan di aplikasi kasir. */
export function isSalaryExpense(expense: {
  id?: string | null
  category?: string | null
  salaryPaymentId?: string | null
  salary_payment_id?: string | null
}): boolean {
  if (expense.salaryPaymentId || expense.salary_payment_id) return true
  if (typeof expense.id === 'string' && expense.id.startsWith('EXP-SALARY-')) return true
  return (expense.category ?? '').trim().toLowerCase() === SALARY_EXPENSE_CATEGORY.toLowerCase()
}

/** Default category for a product purchase, available in both scopes. */
export const PRODUCT_EXPENSE_CATEGORY = 'Bahan Baku'
/** Single name for uncategorised spending, in forms and reports. */
export const OTHER_EXPENSE_CATEGORY = 'Lain-lain'
