import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, X } from 'lucide-react';

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap';
  const sizes = {
    sm: 'min-h-[32px] px-2.5 py-1 text-xs',
    md: 'min-h-[38px] px-4 py-2 text-sm',
    lg: 'min-h-[44px] px-5 py-2.5 text-sm',
  };
  const variants = {
    primary: 'bg-[#111111] text-[#FFFFFF] hover:bg-[#262626] border border-[#111111]',
    secondary: 'bg-[#FFFFFF] text-[#111111] border border-[#111111] hover:bg-[#F3F4F6]',
    ghost: 'bg-transparent text-[#111111] border border-transparent hover:bg-[#F3F4F6]',
    danger: 'bg-[#FFFFFF] text-[#991B1B] border border-[#991B1B] hover:bg-[#FEF2F2]',
  };
  return (
    <button type={type} className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Card({
  className = '',
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`cfp-card bg-[#FFFFFF] border border-[#E5E7EB] rounded-lg ${className}`}>
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#E5E7EB]">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold text-[#111111] tracking-tight m-0">{title}</h1>
        {subtitle && <p className="text-sm text-[#6B7280] mt-1 mb-0">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  className = '',
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const hintId = hint ? `${htmlFor}-hint` : undefined;
  const errId = error ? `${htmlFor}-err` : undefined;
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={htmlFor} className="text-xs font-medium text-[#111111]">
        {label}
        {required && (
          <span className="text-[#B91C1C] ml-0.5" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {hint && (
        <span id={hintId} className="text-xs text-[#6B7280]">
          {hint}
        </span>
      )}
      {children}
      {error && (
        <span id={errId} role="alert" className="text-xs text-[#B91C1C]">
          {error}
        </span>
      )}
    </div>
  );
}

export const inputClass =
  'w-full min-h-[38px] px-3 py-1.5 text-sm text-[#111111] bg-[#FFFFFF] border border-[#767676] rounded-md placeholder:text-[#6B7280] disabled:bg-[#F3F4F6] disabled:text-[#6B7280]';

export function KpiCard({
  label,
  value,
  subtext,
  alert,
  onClick,
}: {
  label: string;
  value: string;
  subtext?: string;
  alert?: boolean;
  onClick?: () => void;
}) {
  const content = (
    <div className="p-4 flex flex-col gap-1 text-start">
      <span className="text-xs font-medium text-[#6B7280] uppercase tracking-wider">{label}</span>
      <span className={`text-xl font-bold tabular-nums ${alert ? 'text-[#991B1B]' : 'text-[#111111]'}`}>
        {value}
      </span>
      {subtext && <span className="text-xs text-[#6B7280]">{subtext}</span>}
    </div>
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="cfp-card bg-[#FFFFFF] border border-[#E5E7EB] rounded-lg hover:border-[#111111] transition-colors cursor-pointer text-start w-full"
      >
        {content}
      </button>
    );
  }
  return <Card>{content}</Card>;
}

export function StatusBadge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'solid' | 'warn' | 'danger' | 'success';
}) {
  const styles = {
    neutral: 'bg-[#F3F4F6] text-[#111111] border-[#E5E7EB]',
    solid: 'bg-[#111111] text-[#FFFFFF] border-[#111111]',
    success: 'bg-[#F3F4F6] text-[#111111] border-[#111111]',
    warn: 'bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]',
    danger: 'bg-[#FEE2E2] text-[#991B1B] border-[#EF4444]',
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border ${styles[tone]} whitespace-nowrap`}
    >
      {label}
    </span>
  );
}

/**
 * Native <dialog> modal wrapper following modern-web-guidance:
 * - Uses showModal() for top layer, inert background, Esc dismissal, and focus return
 * - Never adds redundant role="dialog" or aria-modal
 */
export function ModalDialog({
  open,
  onClose,
  title,
  size = 'md',
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  size?: 'sm' | 'md' | 'wide';
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  const sizeClass = size === 'wide' ? 'dialog-wide' : size === 'sm' ? 'dialog-sm' : '';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={`w-full ${sizeClass}`}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {open && (
        <div className="flex flex-col max-h-[88dvh]">
          <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[#E5E7EB]">
            <h1 id={titleId} className="text-base font-semibold text-[#111111] m-0">
              {title}
            </h1>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded border border-transparent hover:bg-[#F3F4F6] text-[#111111] cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="p-5 overflow-y-auto flex-1">{children}</div>
          {footer && (
            <div className="px-5 py-3.5 border-t border-[#E5E7EB] bg-[#F9FAFB] flex items-center justify-end gap-2">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
  width?: string;
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  emptyTitle = 'No records found',
  emptyDescription = 'Try adjusting your filters or create a new record.',
  loading = false,
  onRowClick,
  page,
  pageSize,
  total,
  onPageChange,
}: {
  caption: string;
  columns: TableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  emptyTitle?: string;
  emptyDescription?: string;
  loading?: boolean;
  onRowClick?: (row: T) => void;
  page?: number;
  pageSize?: number;
  total?: number;
  onPageChange?: (nextPage: number) => void;
}) {
  const captionId = useId();
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'ascending' | 'descending'>('ascending');
  const [sortAnnouncement, setSortAnnouncement] = useState('');
  const collator = useMemo(() => new Intl.Collator('en-IN', { numeric: true, sensitivity: 'base' }), []);

  const sortedRows = useMemo(() => {
    if (!sortCol) return rows;
    const col = columns.find((c) => c.key === sortCol);
    if (!col || !col.sortValue) return rows;
    const factor = sortDir === 'ascending' ? 1 : -1;
    const getter = col.sortValue;
    return [...rows].sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);
      if (typeof va === 'number' && typeof vb === 'number') {
        return factor * (va - vb);
      }
      return factor * collator.compare(String(va), String(vb));
    });
  }, [rows, sortCol, sortDir, columns, collator]);

  const handleSort = (col: TableColumn<T>) => {
    if (!col.sortable || !col.sortValue) return;
    const nextDir = sortCol === col.key && sortDir === 'ascending' ? 'descending' : 'ascending';
    setSortCol(col.key);
    setSortDir(nextDir);
    setSortAnnouncement(`Sorted by ${col.header}, ${nextDir}, ${rows.length} rows`);
  };

  if (loading) {
    return (
      <div className="border border-[#E5E7EB] rounded-lg p-8 text-center text-sm text-[#6B7280] bg-[#FFFFFF]">
        Loading records...
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="border border-[#E5E7EB] rounded-lg p-10 text-center bg-[#FFFFFF]">
        <p className="text-sm font-semibold text-[#111111] m-0">{emptyTitle}</p>
        <p className="text-xs text-[#6B7280] mt-1 mb-0">{emptyDescription}</p>
      </div>
    );
  }

  const totalPages = page && pageSize && total !== undefined ? Math.max(1, Math.ceil(total / pageSize)) : 1;

  return (
    <div className="flex flex-col gap-2">
      <div role="status" className="visually-hidden">
        {sortAnnouncement}
      </div>
      <div tabIndex={0} role="region" aria-labelledby={captionId} className="table-wrapper">
        <table className="cfp-table">
          <caption id={captionId} className="visually-hidden">
            {caption}
          </caption>
          <thead>
            <tr>
              {columns.map((col) => {
                const isSorted = sortCol === col.key;
                const alignCls =
                  col.align === 'right' ? 'text-right justify-end' : col.align === 'center' ? 'text-center justify-center' : 'text-left justify-start';
                return (
                  <th
                    key={col.key}
                    scope="col"
                    style={col.width ? { width: col.width } : undefined}
                    aria-sort={isSorted ? sortDir : undefined}
                    className={col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'}
                  >
                    {col.sortable && col.sortValue ? (
                      <button type="button" onClick={() => handleSort(col)} className={alignCls}>
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === 'ascending' ? (
                            <ArrowUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 shrink-0 text-[#9CA3AF]" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={onRowClick ? 'cursor-pointer' : undefined}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={col.align === 'right' ? 'text-right tabular-nums' : col.align === 'center' ? 'text-center' : 'text-left'}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {onPageChange && page && pageSize && total !== undefined && total > pageSize && (
        <div className="flex items-center justify-between text-xs text-[#6B7280] px-1">
          <span>
            Showing {(page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} of {total} records
          </span>
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="secondary"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" /> Prev
            </Button>
            <span className="px-2 font-medium text-[#111111]">
              Page {page} of {totalPages}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
              aria-label="Next page"
            >
              Next <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// Accessible Pure-SVG Monochrome Charts (no fake data, zero external bloat)
export function SimpleBarChart({
  title,
  items,
  formatVal,
  emptyText = 'No transactions in selected period.',
}: {
  title: string;
  items: Array<{ label: string; value: number; secondaryValue?: number; secondaryLabel?: string }>;
  formatVal: (v: number) => string;
  emptyText?: string;
}) {
  if (items.length === 0) {
    return (
      <Card className="p-4">
        <h3 className="text-sm font-semibold text-[#111111] m-0 mb-2">{title}</h3>
        <div className="h-44 flex items-center justify-center text-xs text-[#6B7280] border border-dashed border-[#E5E7EB] rounded">
          {emptyText}
        </div>
      </Card>
    );
  }

  const maxVal = Math.max(
    1,
    ...items.map((i) => Math.max(Math.abs(i.value), Math.abs(i.secondaryValue ?? 0)))
  );
  const width = 520;
  const height = 180;
  const padX = 16;
  const padBottom = 26;
  const chartH = height - padBottom - 16;
  const slotW = (width - padX * 2) / items.length;

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-semibold text-[#111111] m-0">{title}</h3>
        {items.some((i) => i.secondaryValue !== undefined) && (
          <div className="flex items-center gap-3 text-[11px] text-[#6B7280]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 bg-[#111111] inline-block" /> Primary
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 bg-[#9CA3AF] inline-block" /> Comparison
            </span>
          </div>
        )}
      </div>
      <figure className="m-0">
        <svg
          role="img"
          aria-label={title}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-44 block"
        >
          <line x1={padX} y1={chartH + 10} x2={width - padX} y2={chartH + 10} stroke="#E5E7EB" strokeWidth="1" />
          {items.map((item, idx) => {
            const hasSec = item.secondaryValue !== undefined;
            const barW = hasSec ? Math.max(4, Math.min(18, slotW * 0.34)) : Math.max(6, Math.min(28, slotW * 0.6));
            const h1 = Math.max(2, (Math.max(0, item.value) / maxVal) * chartH);
            const xCenter = padX + idx * slotW + slotW / 2;
            const x1 = hasSec ? xCenter - barW - 1 : xCenter - barW / 2;
            const h2 = hasSec ? Math.max(2, (Math.max(0, item.secondaryValue ?? 0) / maxVal) * chartH) : 0;
            const y1 = chartH + 10 - h1;
            const y2 = chartH + 10 - h2;

            return (
              <g key={item.label}>
                <title>{`${item.label}: ${formatVal(item.value)}${hasSec ? ` | ${item.secondaryLabel ?? 'Comparison'}: ${formatVal(item.secondaryValue ?? 0)}` : ''}`}</title>
                <rect x={x1} y={y1} width={barW} height={h1} fill="#111111" rx="1.5" />
                {hasSec && (
                  <rect x={xCenter + 1} y={y2} width={barW} height={h2} fill="#9CA3AF" rx="1.5" />
                )}
                {(items.length <= 12 || idx % Math.ceil(items.length / 8) === 0) && (
                  <text
                    x={xCenter}
                    y={height - 4}
                    textAnchor="middle"
                    fontSize="9"
                    fill="#6B7280"
                  >
                    {item.label.length > 10 ? `${item.label.slice(0, 9)}…` : item.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </figure>
    </Card>
  );
}

export function SimpleHorizontalList({
  title,
  items,
  formatVal,
  emptyText = 'No data available for selected period.',
}: {
  title: string;
  items: Array<{ label: string; value: number; sub?: string }>;
  formatVal: (v: number) => string;
  emptyText?: string;
}) {
  const maxVal = Math.max(1, ...items.map((i) => Math.abs(i.value)));
  return (
    <Card className="p-4">
      <h3 className="text-sm font-semibold text-[#111111] m-0 mb-3">{title}</h3>
      {items.length === 0 ? (
        <div className="h-44 flex items-center justify-center text-xs text-[#6B7280] border border-dashed border-[#E5E7EB] rounded">
          {emptyText}
        </div>
      ) : (
        <ul className="list-none m-0 p-0 flex flex-col gap-2.5">
          {items.map((item) => {
            const pct = Math.max(3, Math.round((Math.max(0, item.value) / maxVal) * 100));
            return (
              <li key={item.label} className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#111111] truncate-line">
                    {item.label}
                    {item.sub ? <span className="text-[#6B7280] font-normal"> ({item.sub})</span> : null}
                  </span>
                  <span className="font-semibold text-[#111111] tabular-nums shrink-0">{formatVal(item.value)}</span>
                </div>
                <div className="h-2 w-full bg-[#F3F4F6] rounded overflow-hidden">
                  <div className="h-full bg-[#111111]" style={{ width: `${pct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
