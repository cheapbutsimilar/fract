// 인스펙터 패널 7종. Flow 노드 카드의 Options 에서도 같은 컴포넌트를 재사용한다.
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  PenLine,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, type CSSProperties } from 'react';
import { engine } from '../engine/engine';
import { DEFAULT_WORDS } from '../state/presets';
import { onFrame, runtime } from '../state/runtime';
import { FX_CAT_LABEL, SHADER_DEFS, SHADER_ORDER, type FxCat } from '../state/shaderDefs';
import { DEFAULT_MIX } from '../fx/params';
import { useStore, useT } from '../state/store';
import type { HudLink, HudMode, HudShape, NodeType, ReactSource, ShaderKind } from '../state/types';
import { Btn, ColorRow, cx, IconBtn, Section, Segmented, Select, Slider, Switch, Toggle } from './controls';
import { SourceControls } from './SourceStack';
import { EffectMask } from './EffectMask';

export const NODE_LABEL: Record<NodeType, string> = {
  stretch: 'Grid Stretch',
  typo: 'Swiss Typo',
  hud: 'TrackingHUD',
  shader: 'Signature Shader',
};

function LayerSwitch({ type }: { type: Exclude<NodeType, 'shader'> }) {
  // 원본 싱글턴(id === type)은 항상 메인 체인에 있다(graph.ensureSingletons) — 읽기·쓰기 모두 그 노드를 대상으로 한다
  const enabled = useStore((s) => s.doc.pipeline.find((n) => n.id === type)?.enabled ?? false);
  const setNode = useStore((s) => s.setNode);
  const t = useT();
  return <Switch value={enabled} label={t('{a} 켜기').replace('{a}', NODE_LABEL[type])} onChange={(v) => setNode(type, { enabled: v })} />;
}

// ── 1. Grid Stretch ───────────────────────────────────────────────────
export function StretchPanel() {
  const p = useStore((s) => s.doc.stretch);
  const set = useStore((s) => s.setStretch);
  const cellAction = useStore((s) => s.cellAction);
  const t = useT();
  const overrides = p.pinned.length + p.flipped.length + p.split.length;
  const h = 100 - Math.round(p.balance);
  return (
    <>
      <Section title="Quadtree" right={<LayerSwitch type="stretch" />}>
        <div className="flex items-center gap-2">
          <Btn variant="solid" className="flex-1" onClick={() => engine.analyzeNow()} title={t('현재 프레임으로 다시 분할')}>
            <RefreshCw size={13} />
            {t('다시 분할 · Analyze')}
          </Btn>
          <IconBtn
            title={p.seedLocked ? t('시드 잠금 해제') : t('시드 잠금')}
            active={p.seedLocked}
            onClick={() => set({ seedLocked: !p.seedLocked })}
            className="border border-line"
          >
            {p.seedLocked ? <Lock size={13} className="text-accent" /> : <LockOpen size={13} />}
          </IconBtn>
        </div>
        <div className="flex items-center justify-between font-mono text-[10.5px] text-fg3">
          <span>SEED {String(p.seed).padStart(5, '0')}</span>
          <CellCount />
        </div>
        <Slider label={t('세분화 복잡도')} value={p.complexity} min={0} max={1} def={0.6} onChange={(v) => set({ complexity: v })} />
        <Slider label={t('그리드 밀도')} value={p.density} min={0} max={1} def={0.4} onChange={(v) => set({ density: v })} />
      </Section>
      <Section title="Pixel Stretch">
        <Slider label={t('스트레치 강도')} value={p.strength} min={0} max={100} step={1} unit="%" def={72} onChange={(v) => set({ strength: v })} />
        <Slider
          label={t('스트레치 밸런스')}
          value={p.balance}
          min={0}
          max={100}
          step={1}
          def={25}
          display={`${h}H / ${100 - h}V`}
          onChange={(v) => set({ balance: v })}
        />
        <Slider label={t('재배열 · 반복 오프셋')} value={p.offset} min={0} max={100} step={1} unit="%" def={0} onChange={(v) => set({ offset: v })} />
        <Slider label={t('키네틱 드리프트')} value={p.motion} min={0} max={1} def={0.35} onChange={(v) => set({ motion: v })} />
      </Section>
      <Section
        title="Cell Overrides"
        right={
          overrides > 0 ? (
            <button type="button" className="text-[11px] text-fg3 hover:text-fg" onClick={() => cellAction('', 'reset')}>
              {t('초기화')}
            </button>
          ) : undefined
        }
      >
        <p className="text-[11.5px] leading-relaxed text-fg3">
          {t('캔버스의 셀을 클릭하면 원본 고정 · 방향 반전(H↔V) · 추가 분할을 적용할 수 있습니다.')}
        </p>
        <div className="grid grid-cols-3 gap-1.5 font-mono text-[10.5px] text-fg3">
          <span className="rounded-md bg-s2 px-2 py-1.5">PIN {p.pinned.length}</span>
          <span className="rounded-md bg-s2 px-2 py-1.5">FLIP {p.flipped.length}</span>
          <span className="rounded-md bg-s2 px-2 py-1.5">SPLIT {p.split.length}</span>
        </div>
      </Section>
    </>
  );
}

function CellCount() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let last = -1;
    return onFrame(() => {
      if (runtime.cellCount !== last && ref.current) {
        last = runtime.cellCount;
        ref.current.textContent = `${last} CELLS`;
      }
    });
  }, []);
  return <span ref={ref}>— CELLS</span>;
}

// ── 2. Swiss Typo ─────────────────────────────────────────────────────
export function TypoPanel() {
  const p = useStore((s) => s.doc.typo);
  const set = useStore((s) => s.setTypo);
  const t = useT();
  return (
    <>
      <Section title="Wireframe" right={<LayerSwitch type="typo" />}>
        <Toggle label={t('그리드 와이어프레임')} value={p.wireframe} onChange={(v) => set({ wireframe: v })} />
        <Slider label={t('선 두께')} value={p.lineWidth} min={0.5} max={4} step={0.1} def={1} onChange={(v) => set({ lineWidth: v })} />
        <Slider label={t('선 불투명도')} value={p.lineOpacity} min={0} max={1} def={0.55} onChange={(v) => set({ lineOpacity: v })} />
        <ColorRow label={t('선 색상')} value={p.lineColor} onChange={(v) => set({ lineColor: v })} />
      </Section>
      <Section title="Micro Type">
        <Toggle label={t('블록 인덱스 (1-, 2-)')} value={p.indices} onChange={(v) => set({ indices: v })} />
        <Toggle label={t('단어 자동 배치')} value={p.words} onChange={(v) => set({ words: v })} />
        <Slider label={t('단어 밀도')} value={p.wordDensity} min={0} max={1} def={0.35} onChange={(v) => set({ wordDensity: v })} />
        <Slider label={t('글자 크기')} value={p.fontScale} min={0.5} max={2.5} def={1} onChange={(v) => set({ fontScale: v })} />
        <ColorRow label={t('글자 색상')} value={p.textColor} onChange={(v) => set({ textColor: v })} />
      </Section>
      <Section title="Highlight Bar">
        <Toggle label={t('솔리드 하이라이트 바')} value={p.bars} onChange={(v) => set({ bars: v })} />
        <Slider label={t('바 밀도')} value={p.barDensity} min={0} max={1} def={0.3} onChange={(v) => set({ barDensity: v })} />
        <Toggle label={t('멀티 컬러 바')} value={p.barMulti} onChange={(v) => set({ barMulti: v })} />
        {p.barMulti ? (
          <div className="flex flex-col gap-2" data-bar-palette="">
            {p.barColors.map((c, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <div className="min-w-0 flex-1">
                  <ColorRow
                    label={`${t('바 색상')} ${i + 1}`}
                    value={c}
                    onChange={(v) => set({ barColors: p.barColors.map((x, j) => (j === i ? v : x)) })}
                  />
                </div>
                {p.barColors.length > 2 && (
                  <IconBtn
                    title={t('이 색 빼기')}
                    onClick={() => set({ barColors: p.barColors.filter((_, j) => j !== i) })}
                    className="border border-line"
                  >
                    <X size={12} />
                  </IconBtn>
                )}
              </div>
            ))}
            {p.barColors.length < 4 && (
              <Btn
                onClick={() =>
                  set({ barColors: [...p.barColors, p.barColors[p.barColors.length - 1] ?? p.barColor] })
                }
              >
                <Plus size={12} /> {t('색 추가')}
              </Btn>
            )}
            <p className="text-[11px] text-fg3">{t('바마다 이 색이 번갈아 그려집니다 (최대 4색)')}</p>
          </div>
        ) : (
          <ColorRow label={t('바 색상')} value={p.barColor} onChange={(v) => set({ barColor: v })} />
        )}
      </Section>
      <Section
        title="Word List"
        right={
          <button type="button" className="text-[11px] text-fg3 hover:text-fg" onClick={() => set({ wordList: DEFAULT_WORDS })}>
            {t('기본값')}
          </button>
        }
      >
        <textarea
          className="h-28 w-full resize-none rounded-md border border-line bg-s2 p-2 font-mono text-[11px] leading-relaxed text-fg outline-none select-text focus:border-line2"
          value={p.wordList}
          spellCheck={false}
          aria-label={t('커스텀 단어장')}
          placeholder={t('한 줄에 한 단어 (한/영/일)')}
          onChange={(e) => set({ wordList: e.target.value })}
        />
        <p className="text-[11px] text-fg3">{t('줄바꿈 또는 쉼표로 구분 · 한국어 / English / 日本語')}</p>
      </Section>
    </>
  );
}

// ── 3. TrackingHUD ──────────────────────────────────────────────────
export function HudPanel() {
  const p = useStore((s) => s.doc.hud);
  const set = useStore((s) => s.setHud);
  const t = useT();
  return (
    <>
      <Section title="Detection" right={<LayerSwitch type="hud" />}>
        <Select<HudMode>
          label="Mode"
          value={p.mode}
          onChange={(v) => set({ mode: v })}
          options={[
            { value: 'subject', label: 'Subject' },
            { value: 'feature', label: 'Corners' },
            { value: 'brightness', label: 'Bright' },
            { value: 'motion', label: 'Motion' },
            { value: 'edge', label: 'Edge' },
          ]}
        />
        <Slider label={t('임계값')} value={p.threshold} min={0.02} max={0.98} def={0.55} onChange={(v) => set({ threshold: v })} />
        {p.mode === 'brightness' && <Toggle label={t('어두운 영역 추적')} value={p.invert} onChange={(v) => set({ invert: v })} />}
        <Slider label={t('최소 블롭 크기')} value={p.minArea} min={0.05} max={8} step={0.05} unit="%" def={0.4} onChange={(v) => set({ minArea: v })} />
        <Slider label={t('최대 블롭 수')} value={p.maxBlobs} min={1} max={16} step={1} def={8} onChange={(v) => set({ maxBlobs: v })} />
        <Slider label={t('EMA 스무딩')} value={p.smoothing} min={0} max={1} def={0.6} onChange={(v) => set({ smoothing: v })} />
        <TrackCount />
      </Section>
      <Section title="Reticle">
        <Select<HudShape>
          label={t('박스 스타일')}
          value={p.shape}
          onChange={(v) => set({ shape: v })}
          options={[
            { value: 'rect', label: 'Rectangle' },
            { value: 'lframe', label: 'L-Frame' },
            { value: 'cross', label: 'Crosshair' },
            { value: 'ellipse', label: 'Ellipse' },
            { value: 'reticle', label: 'Reticle' },
          ]}
        />
        <Select<HudLink>
          label={t('블롭 연결선')}
          value={p.link}
          onChange={(v) => set({ link: v })}
          options={[
            { value: 'none', label: 'Off' },
            { value: 'line', label: 'Line' },
            { value: 'curve', label: 'Curve' },
            { value: 'elbow', label: 'Elbow · 90°' },
            { value: 'chamfer', label: 'Chamfer · 45°' },
            { value: 'bolt', label: 'Bolt' },
          ]}
        />
        <ColorRow label={t('HUD 색상')} value={p.color} onChange={(v) => set({ color: v })} />
        <Slider label={t('선 두께')} value={p.lineWidth} min={0.5} max={5} step={0.1} def={1.5} onChange={(v) => set({ lineWidth: v })} />
        <Slider label={t('블룸 · 글로우')} value={p.glow} min={0} max={2} def={0.6} onChange={(v) => set({ glow: v })} />
      </Section>
      <Section title="Readout">
        <Toggle label="Hex ID" value={p.showId} onChange={(v) => set({ showId: v })} />
        <Toggle label={t('X / Y 좌표')} value={p.showCoords} onChange={(v) => set({ showCoords: v })} />
        <Toggle label={t('신뢰도 (CONF)')} value={p.showConf} onChange={(v) => set({ showConf: v })} />
        <Slider label={t('텍스트 크기')} value={p.textScale} min={0.6} max={2.5} def={1} onChange={(v) => set({ textScale: v })} />
      </Section>
    </>
  );
}

function TrackCount() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let last = -1;
    return onFrame(() => {
      if (runtime.trackCount !== last && ref.current) {
        last = runtime.trackCount;
        ref.current.textContent = `${last} TRACKS LOCKED`;
      }
    });
  }, []);
  return <span ref={ref} className="font-mono text-[10.5px] text-fg3" />;
}

// ── 4. Signature Shader ───────────────────────────────────────────────
/** 이펙트 선택 그리드: SHADER_ORDER 를 카테고리(FX_CAT_LABEL 순서)별로 묶는다 */
const EFFECT_GROUPS: { cat: FxCat; kinds: ShaderKind[] }[] = (Object.keys(FX_CAT_LABEL) as FxCat[])
  .map((cat) => ({ cat, kinds: SHADER_ORDER.filter((k) => (SHADER_DEFS[k].cat ?? 'composite') === cat) }))
  .filter((g) => g.kinds.length > 0);

export function ShaderPanel({ nodeId }: { nodeId?: string }) {
  const nodes = useStore((s) => s.doc.pipeline).filter((n) => n.type === 'shader');
  const sel = useStore((s) => s.shaderSel);
  const tool = useStore((s) => s.tool);
  const pen = useStore((s) => s.doc.pen);
  const t = useT();
  const a = useStore.getState();
  const node = nodes.find((n) => n.id === (nodeId ?? sel)) ?? nodes.find((n) => n.enabled) ?? nodes[0];
  if (!node?.shader) return (
    <Section title="Shader Stack">
      <Btn onClick={() => a.addShader()}><Plus size={12} /> {t('레이어')}</Btn>
    </Section>
  );
  const st = node.shader;
  const def = SHADER_DEFS[st.kind];
  return (
    <>
      {!nodeId && (
        <Section
          title="Shader Stack"
          right={
            <button type="button" className="flex items-center gap-1 text-[11px] text-fg3 hover:text-fg" onClick={() => a.addShader()}>
              <Plus size={12} /> {t('레이어')}
            </button>
          }
        >
          <div className="flex flex-wrap gap-1.5">
            {nodes.map((n, i) => (
              <button
                key={n.id}
                type="button"
                onClick={() => a.ui({ shaderSel: n.id })}
                className={cx(
                  'flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11.5px] transition-colors',
                  n.id === node.id ? 'border-line2 bg-s3 text-fg' : 'border-line text-fg3 hover:text-fg2',
                )}
              >
                <i className={cx('block h-1.5 w-1.5 rounded-full', n.enabled ? 'bg-accent' : 'bg-white/20')} />
                {i + 1} · {SHADER_DEFS[n.shader!.kind].label}
              </button>
            ))}
          </div>
        </Section>
      )}
      <Section
        title="Effect"
        right={<Switch value={node.enabled} label={t('셰이더 켜기')} onChange={(v) => a.setNode(node.id, { enabled: v })} />}
      >
        <div className="flex flex-col gap-2.5">
          {EFFECT_GROUPS.map((g) => (
            <div key={g.cat} role="group" aria-label={FX_CAT_LABEL[g.cat]}>
              <div className="mb-1 text-[10px] uppercase tracking-[0.08em] text-fg3">{FX_CAT_LABEL[g.cat]}</div>
              <div className="grid grid-cols-2 gap-1.5">
                {g.kinds.map((k) => (
                  <button
                    key={k}
                    type="button"
                    title={t(SHADER_DEFS[k].blurb)}
                    aria-pressed={k === st.kind}
                    onClick={() => a.setShaderKind(node.id, k)}
                    className={cx(
                      'min-h-8 rounded-md border px-2 py-1 text-left text-[11.5px] leading-tight transition-colors',
                      k === st.kind ? 'border-accent/70 bg-accent/10 text-fg' : 'border-line text-fg2 hover:border-line2 hover:text-fg',
                    )}
                  >
                    {SHADER_DEFS[k].label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="text-[11.5px] text-fg3">{t(def.blurb)}</p>
        <Slider label="Mix" value={st.mix} min={0} max={1} def={DEFAULT_MIX[def.cat]} onChange={(v) => a.setShaderMix(node.id, v)} />
      </Section>
      <div id="inspector-mask"><EffectMask key={node.id} node={node} /></div>
      <Section title={def.label}>
        {def.params.map((d) =>
          d.options ? (
            <Select<number>
              key={d.key}
              label={d.label}
              value={Math.round(st.p[d.key] ?? d.def)}
              options={d.options.map((o, i) => ({ value: i, label: t(o) }))}
              onChange={(v) => a.setShaderParam(node.id, d.key, v)}
            />
          ) : d.toggle ? (
            <Toggle
              key={d.key}
              label={t(d.label)}
              value={(st.p[d.key] ?? d.def) > 0.5}
              onChange={(v) => a.setShaderParam(node.id, d.key, v ? 1 : 0)}
            />
          ) : (
            <Slider
              key={d.key}
              label={t(d.label)}
              value={st.p[d.key] ?? d.def}
              min={d.min}
              max={d.max}
              step={d.step}
              unit={d.unit}
              def={d.def}
              onChange={(v) => a.setShaderParam(node.id, d.key, v)}
            />
          ),
        )}
        {def.colors.map((c) => (
          <ColorRow key={c.key} label={c.label} value={st.c[c.key] ?? c.def} onChange={(v) => a.setShaderColor(node.id, c.key, v)} />
        ))}
      </Section>
      {st.kind === 'rim' && (
        <Section title="Pen Path">
          <div className="flex items-center gap-2">
            <Btn
              variant={tool === 'pen' ? 'accent' : 'solid'}
              className="flex-1"
              onClick={() => a.ui({ tool: tool === 'pen' ? 'select' : 'pen', view: 'studio', cellMenu: null })}
            >
              <PenLine size={13} />
              {tool === 'pen' ? t('그리는 중 · 완료') : t('캔버스에 패스 그리기')}
            </Btn>
            <IconBtn title={t('패스 모두 지우기')} disabled={!pen.strokes.length} onClick={() => a.clearStrokes()} className="border border-line">
              <Trash2 size={13} />
            </IconBtn>
          </div>
          <Slider
            label={t('펜 두께')}
            value={pen.width}
            min={1}
            max={30}
            step={0.5}
            def={6}
            onChange={(v) => a.mutate((d) => ({ ...d, pen: { ...d.pen, width: v } }))}
          />
          <p className="text-[11px] text-fg3">{t('패스 {n}개 · 캔버스를 클릭·드래그하면 그 궤적을 따라 림라이트가 투사됩니다.').replace('{n}', String(pen.strokes.length))}</p>
        </Section>
      )}
    </>
  );
}

// ── 5. Audio Reactive ─────────────────────────────────────────────────
const SRC_OPTS: { value: ReactSource; label: string }[] = [
  { value: 'bass', label: 'Bass' },
  { value: 'treble', label: 'Treble' },
  { value: 'level', label: 'Level' },
];

function Meter({ get }: { get: () => number }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(
    () =>
      onFrame(() => {
        if (ref.current) ref.current.style.transform = `scaleX(${Math.max(0, Math.min(1, get())).toFixed(3)})`;
      }),
    [get],
  );
  return (
    <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/10">
      <i ref={ref} className="block h-full w-full origin-left bg-accent" style={{ transform: 'scaleX(0)' }} />
    </div>
  );
}

const getGlow = () => runtime.reactGlow;
const getStretch = () => runtime.reactStretch;
const getHud = () => runtime.reactHud;

export function MappingRows() {
  const r = useStore((s) => s.doc.reactive);
  const set = useStore((s) => s.setReactive);
  const rows = [
    { key: 'glow' as const, label: 'Shader Glow', get: getGlow },
    { key: 'stretch' as const, label: 'Stretch Strength', get: getStretch },
    { key: 'hud' as const, label: 'HUD Pulse', get: getHud },
  ];
  return (
    <div className="flex flex-col gap-3">
      {rows.map((row) => (
        <div key={row.key} className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-fg">{row.label}</span>
            <span className="font-mono text-[10.5px] text-fg3">{Math.round(r[row.key].amount * 100)}%</span>
          </div>
          <Segmented<ReactSource>
            value={r[row.key].src}
            options={SRC_OPTS}
            onChange={(v) => set({ [row.key]: { ...r[row.key], src: v } })}
          />
          <input
            type="range"
            className="kx-range"
            min={0}
            max={1}
            step={0.01}
            value={r[row.key].amount}
            aria-label={`${row.label} amount`}
            style={{ '--p': `${r[row.key].amount * 100}%` } as CSSProperties}
            onChange={(e) => set({ [row.key]: { ...r[row.key], amount: Number(e.target.value) } })}
          />
          <Meter get={row.get} />
        </div>
      ))}
    </div>
  );
}

export function LfoControls() {
  const r = useStore((s) => s.doc.reactive);
  const set = useStore((s) => s.setReactive);
  const t = useT();
  return (
    <>
      <Segmented<'sine' | 'step'>
        label={t('리듬 (오디오 없을 때)')}
        value={r.lfoShape}
        onChange={(v) => set({ lfoShape: v })}
        options={[
          { value: 'sine', label: 'Sine Wave' },
          { value: 'step', label: 'Step Rhythm' },
        ]}
      />
      <Slider label={t('키네틱 루프 길이')} value={r.loopSec} min={4} max={8} step={0.5} unit="s" def={8} display={`${r.loopSec.toFixed(1)}s`} onChange={(v) => set({ loopSec: v })} />
      <Segmented<number>
        label={t('루프당 스텝')}
        value={r.steps}
        onChange={(v) => set({ steps: v })}
        options={[
          { value: 4, label: '4' },
          { value: 8, label: '8' },
          { value: 16, label: '16' },
        ]}
      />
    </>
  );
}

export function ReactivePanel() {
  const audio = useStore((s) => s.audio);
  const gain = useStore((s) => s.doc.reactive.gain);
  const t = useT();
  const a = useStore.getState();
  return (
    <>
      <Section title="Signal">
        <div className="flex items-center justify-between rounded-md bg-s2 px-2.5 py-2">
          <span className="truncate text-[12px] text-fg2">{audio ? audio.name : t('오디오 없음 · LFO 리듬 사용')}</span>
          <LiveBadge />
        </div>
        <Slider label={t('감도')} value={gain} min={0.2} max={3} def={1} onChange={(v) => a.setReactive({ gain: v })} />
        <Btn variant="solid" onClick={() => a.ui({ timelineOpen: true })}>
          {t('Audio / Motion 패널 열기')}
        </Btn>
      </Section>
      <Section title="Mapping">
        <MappingRows />
      </Section>
      <Section title="Kinetic Loop">
        <LfoControls />
      </Section>
    </>
  );
}

function LiveBadge() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let last: boolean | null = null;
    return onFrame(() => {
      if (runtime.liveAudio !== last && ref.current) {
        last = runtime.liveAudio;
        ref.current.textContent = last ? 'FFT' : 'LFO';
      }
    });
  }, []);
  return <span ref={ref} className="ml-2 shrink-0 rounded bg-accent px-1.5 py-px font-mono text-[10px] text-accent-ink" />;
}

// ── 6. Layers ─────────────────────────────────────────────────────────
export function LayersPanel() {
  const pipeline = useStore((s) => s.doc.pipeline);
  const t = useT();
  const a = useStore.getState();
  return (
    <>
      <Section
        title="Pipeline Order"
        right={
          <button type="button" className="flex items-center gap-1 text-[11px] text-fg3 hover:text-fg" onClick={() => a.addShader()}>
            <Plus size={12} /> {t('셰이더')}
          </button>
        }
      >
        <div className="rounded-md bg-s2 px-2.5 py-1.5 font-mono text-[10.5px] text-fg3">SOURCE</div>
        {pipeline.map((n, i) => (
          <div
            key={n.id}
            className={cx(
              'flex h-9 items-center gap-1 rounded-md border pl-2.5 pr-1 transition-colors',
              n.enabled ? 'border-line2 bg-s2' : 'border-line bg-transparent',
            )}
          >
            <span className="w-4 font-mono text-[10px] text-fg3">{i + 1}</span>
            <span className={cx('flex-1 truncate text-[12px]', n.enabled ? 'text-fg' : 'text-fg3')}>
              {n.type === 'shader' && n.shader ? SHADER_DEFS[n.shader.kind].label : NODE_LABEL[n.type]}
            </span>
            <IconBtn title={t('위로 (먼저 적용)')} disabled={i === 0} onClick={() => a.moveNode(n.id, i - 1)}>
              <ArrowUp size={13} />
            </IconBtn>
            <IconBtn title={t('아래로 (나중에 적용)')} disabled={i === pipeline.length - 1} onClick={() => a.moveNode(n.id, i + 1)}>
              <ArrowDown size={13} />
            </IconBtn>
            <IconBtn title={n.enabled ? t('레이어 끄기') : t('레이어 켜기')} onClick={() => a.setNode(n.id, { enabled: !n.enabled })}>
              {n.enabled ? <Eye size={13} /> : <EyeOff size={13} />}
            </IconBtn>
            {n.type === 'shader' && (
              <IconBtn title={t('레이어 삭제')} onClick={() => a.removeNode(n.id)}>
                <X size={13} />
              </IconBtn>
            )}
          </div>
        ))}
        <div className="rounded-md bg-s2 px-2.5 py-1.5 font-mono text-[10.5px] text-fg3">OUTPUT</div>
        <p className="text-[11.5px] leading-relaxed text-fg3">
          {t(
            '위에서 아래 순서로 적용됩니다. 순서를 바꾸면 같은 엔진 조합으로도 전혀 다른 룩이 나옵니다. Flow 탭에서 노드로도 편집할 수 있습니다.',
          )}
        </p>
      </Section>
    </>
  );
}

// ── 7. Output ─────────────────────────────────────────────────────────
export function OutputPanel() {
  const balance = useStore((s) => s.doc.autoBalance);
  const bg = useStore((s) => s.doc.bg);
  const source = useStore((s) => s.source);
  const t = useT();
  const a = useStore.getState();
  return (
    <>
      <Section title={t('Source')}>
        <SourceControls label={false} />
        {source ? (
          <>
            <div className="rounded-md bg-s2 px-2.5 py-2">
              <div className="truncate text-[12px] text-fg">{source.name}</div>
              <div className="mt-0.5 font-mono text-[10.5px] text-fg3">
                {source.kind.toUpperCase()} · {source.w}×{source.h}
                {source.kind === 'video' ? ` · ${source.duration.toFixed(1)}s` : ''}
                {source.hasAlpha ? ' · ALPHA' : ''}
              </div>
            </div>
            <Btn onClick={() => engine.clearSource()}>
              <Trash2 size={13} /> {t('소스 비우기')}
            </Btn>
          </>
        ) : (
          <p className="text-[11.5px] text-fg3">{t('아직 소스가 없습니다. 파일을 끌어다 놓거나 Inspire 를 눌러 보세요.')}</p>
        )}
      </Section>
      <Section title="Canvas">
        <Toggle label="Adaptive Auto-Balance" value={balance} onChange={(autoBalance) => a.mutate((d) => ({ ...d, autoBalance }))} />
        <ColorRow
          label={t('배경 (투명 영역)')}
          value={bg}
          onChange={(v) => a.mutate((d) => ({ ...d, bg: v }))}
        />
      </Section>
      <Section title="Shortcuts">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[11.5px] text-fg3">
          {[
            ['Space', t('재생 / 일시정지')],
            ['Ctrl Z · Ctrl ⇧ Z', t('실행 취소 / 다시 실행')],
            ['I · S', 'Inspire / Shuffle'],
            ['\\', t('Before / After 비교')],
            ['A', t('Audio / Motion 패널')],
            ['B', t('전체 효과 켜기/끄기')],
            ['1 · 2', 'Studio / Flow'],
            ['← · →', t('1프레임 이동 (Shift 5프레임)')],
          ].map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-mono text-[10.5px] text-fg2">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section title="About">
        <p className="text-[11.5px] leading-relaxed text-fg3">
          {t(
            '게스트 파일은 이 기기에 저장되며 로그인 후 업로드는 계정에 동기화됩니다.',
          )}
        </p>
      </Section>
    </>
  );
}
