import type { CSSProperties, ReactNode } from 'react';
import { T } from '../state/i18n';
import { NumberField } from './NumberField';

export const cx = (...a: (string | false | null | undefined)[]): string => a.filter(Boolean).join(' ');

export function Section({
  title,
  right,
  children,
}: {
  title: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-line px-4 py-3.5">
      <header className="mb-3 flex h-4 items-center justify-between">
        <span className="kx-label flex items-center gap-2">
          <i className="block h-1 w-1 bg-accent" />
          {title}
        </span>
        {right}
      </header>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 0.01,
  unit,
  scale,
  def,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** 저장값 → 표시값 비율 (NumberField) */
  scale?: number;
  def?: number;
  display?: string;
  onChange: (v: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div>
      <span className="flex items-center justify-between gap-2">
        <span
          className="text-[12px] text-fg2"
          title={def !== undefined ? T('더블클릭: 기본값으로') : undefined}
          onDoubleClick={() => def !== undefined && onChange(def)}
        >
          {label}
        </span>
        <NumberField label={label} value={value} min={min} max={max} step={step} scale={scale} unit={unit} display={display} onChange={onChange} />
      </span>
      <input
        type="range"
        className="kx-range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        style={{ '--p': `${Math.max(0, Math.min(100, pct))}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex h-5 items-center justify-between">
      <span className="text-[12px] text-fg2">{label}</span>
      <Switch value={value} onChange={onChange} label={label} />
    </div>
  );
}

export function Switch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!value);
      }}
      className={cx(
        'relative h-[16px] w-[28px] shrink-0 rounded-full transition-colors duration-150',
        value ? 'bg-accent' : 'bg-white/15',
      )}
    >
      <i
        className={cx(
          'absolute top-[2px] block h-[12px] w-[12px] rounded-full transition-[left,background] duration-150',
          value ? 'left-[14px] bg-accent-ink' : 'left-[2px] bg-fg',
        )}
      />
    </button>
  );
}

export function Select<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span className="text-[12px] text-fg2">{label}</span>
      <select
        className="h-7 max-w-[150px] rounded-md border border-line bg-s2 px-2 text-[12px] text-fg outline-none hover:border-line2"
        aria-label={label}
        value={String(value)}
        onChange={(e) => {
          const raw = e.target.value;
          const hit = options.find((o) => String(o.value) === raw);
          if (hit) onChange(hit.value);
        }}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div>
      {label && <div className="mb-1.5 text-[12px] text-fg2">{label}</div>}
      <div className="flex rounded-md border border-line bg-s2 p-0.5" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            onClick={() => onChange(o.value)}
            className={cx(
              'h-6 flex-1 rounded-[5px] px-1 text-[11.5px] transition-colors',
              o.value === value ? 'bg-s4 text-fg' : 'text-fg3 hover:text-fg2',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ColorRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex h-6 items-center justify-between">
      <span className="text-[12px] text-fg2">{label}</span>
      <span className="flex items-center gap-2">
        <span className="font-mono text-[10.5px] uppercase text-fg3">{value}</span>
        <input type="color" className="kx-color" value={value} aria-label={label} onChange={(e) => onChange(e.target.value)} />
      </span>
    </label>
  );
}

export function IconBtn({
  title,
  onClick,
  active,
  disabled,
  children,
  className,
}: {
  title: string;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'grid h-7 w-7 place-items-center rounded-md transition-colors',
        active ? 'bg-s3 text-fg' : 'text-fg2 hover:bg-s2 hover:text-fg',
        disabled && 'pointer-events-none opacity-30',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Btn({
  children,
  onClick,
  variant = 'ghost',
  className,
  disabled,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'ghost' | 'solid' | 'accent';
  className?: string;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2.5 text-[12px] transition-colors',
        variant === 'ghost' && 'border border-line text-fg2 hover:border-line2 hover:text-fg',
        variant === 'solid' && 'bg-s3 text-fg hover:bg-s4',
        variant === 'accent' && 'bg-accent font-medium text-accent-ink hover:brightness-110',
        disabled && 'pointer-events-none opacity-40',
        className,
      )}
    >
      {children}
    </button>
  );
}
