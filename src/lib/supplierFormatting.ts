export function normalizeSupplierName(value: string): string {
  return value.trim().normalize('NFKC').replace(/\s+/g, ' ').toLocaleLowerCase()
}

export function normalizeSupplierPhone(value: string | undefined): string | undefined {
  const clean = value?.trim()
  return clean || undefined
}
