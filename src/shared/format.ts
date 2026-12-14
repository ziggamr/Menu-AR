/** Formatting helpers shared by server rendering and client UI. */
export function formatPrice(minor: number, currency: string, locale: string): string {
  const digits = minor % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(minor / 100);
}

export function formatCm(mm: number): string {
  const cm = Math.round(mm / 5) / 2; // nearest 0.5 cm
  return `${Number.isInteger(cm) ? cm.toFixed(0) : cm.toFixed(1)} cm`;
}

export function dimensionLabel(d: { footprintMm: number; overallHeightMm: number; vesselKind: string }): string {
  const prefix = d.vesselKind === 'rect_board' ? '' : 'Ø ';
  return `${prefix}${formatCm(d.footprintMm)} · ${formatCm(d.overallHeightMm)} tall`;
}

export function dimensionSpoken(d: { footprintMm: number; overallHeightMm: number; vesselKind: string }): string {
  const w = Math.round(d.footprintMm / 10);
  const h = Math.round(d.overallHeightMm / 10);
  return `${d.vesselKind === 'rect_board' ? '' : 'diameter '}${w} centimetres, ${h} centimetres tall`;
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
