import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { tf } from '../state/i18n';

const HOLD_DELAY = 400;
const HOLD_EVERY = 60;

const decimals = (v: number): number => (Number(v.toFixed(6)).toString().split('.')[1] ?? '').length;

/**
 * 직접 입력과 ▲▼ 버튼으로 바꾸는 숫자 칸. Enter·포커스 이동으로 적용하고 Esc 로 취소한다.
 * scale 은 저장값과 표시값의 비율이다(0.5 를 50% 로 보여 주면 100).
 */
export function NumberField({
  label,
  value,
  min,
  max,
  step = 0.01,
  scale = 1,
  unit = '',
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  scale?: number;
  unit?: string;
  /** 편집하지 않을 때 보여 줄 글자 */
  display?: string;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // 버튼을 누르고 있는 동안의 반복과 blur 는 렌더보다 먼저 실행될 수 있어 최신 값을 따로 들고 있는다.
  const live = useRef({ value, onChange, draft });
  live.current = { value, onChange, draft };
  const timer = useRef(0);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);

  const places = step * scale >= 1 ? 0 : Math.max(2, decimals(step * scale));
  const format = (v: number): string => (v * scale).toFixed(places);
  // 슬라이더와 같은 눈금에 맞춘다.
  const fit = (v: number): number =>
    Number(Math.min(max, Math.max(min, min + Math.round((v - min) / step) * step)).toFixed(6));
  /** 입력한 글자의 값. 고치지 않았거나 숫자가 아니면 지금 값을 유지한다 */
  const read = (): number => {
    const s = live.current;
    if (s.draft === null || s.draft === format(s.value)) return s.value;
    const n = Number.parseFloat(s.draft.replace(',', '.'));
    return Number.isFinite(n) ? fit(n / scale) : s.value;
  };
  const edit = (text: string | null) => {
    live.current.draft = text;
    setDraft(text);
  };
  const apply = (v: number) => {
    if (v === live.current.value) return;
    live.current.value = v;
    live.current.onChange(v);
  };
  const commit = () => {
    apply(read());
    edit(null);
  };
  const nudge = (by: number) => {
    const editing = live.current.draft !== null;
    apply(fit(read() + by * step));
    if (editing) edit(format(live.current.value));
  };
  const hold = (by: number, delay = HOLD_DELAY) => {
    const before = live.current.value;
    nudge(by);
    // 끝값에 닿으면 버튼이 비활성화되어 pointerup 이 오지 않으므로 여기서 멈춘다.
    if (live.current.value === before) return;
    timer.current = window.setTimeout(() => hold(by, HOLD_EVERY), delay);
  };

  const button = (by: 1 | -1) => (
    <button
      type="button"
      tabIndex={-1}
      aria-label={tf(by > 0 ? '{name} 올리기' : '{name} 내리기', { name: label })}
      disabled={by > 0 ? value >= max : value <= min}
      className="grid h-[9px] w-4 place-items-center text-fg2 hover:text-accent disabled:opacity-30 disabled:hover:text-fg2"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        stop();
        hold(by);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      // 포인터 없이 누른 경우(보조 기술)만 처리한다. 포인터는 위에서 이미 반영했다.
      onClick={(e) => e.detail === 0 && nudge(by)}
    >
      {by > 0 ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
    </button>
  );

  return (
    <span className="flex h-[18px] shrink-0 items-center rounded border border-transparent focus-within:border-line2 focus-within:bg-s2 hover:border-line2 hover:bg-s2">
      <input
        type="text"
        inputMode="decimal"
        role="spinbutton"
        autoComplete="off"
        aria-label={tf('{name} 값', { name: label })}
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        className="w-[68px] bg-transparent px-1 text-right font-mono text-[10.5px] tabular-nums text-fg3 outline-none focus:text-fg"
        value={draft ?? display ?? `${format(value)}${unit}`}
        onFocus={(e) => {
          edit(format(value));
          const el = e.currentTarget;
          requestAnimationFrame(() => el.select());
        }}
        onChange={(e) => edit(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            nudge((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
          } else if (e.key === 'Enter') {
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            // 바깥의 Esc 동작(패널 닫기)까지 실행하지 않는다
            e.stopPropagation();
            edit(null);
            e.currentTarget.blur();
          }
        }}
      />
      <span className="flex flex-col">
        {button(1)}
        {button(-1)}
      </span>
    </span>
  );
}
