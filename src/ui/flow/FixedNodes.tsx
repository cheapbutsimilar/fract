// 고정 노드 카드: Source · Audio(신호 출력) · Output(라이브 캔버스) · Branch Output(브랜치 결과 미니 프리뷰)
import { ArrowUpToLine, Trash2 } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { MOD_SOURCES } from '../../engine/mods';
import { AUDIO_ID, LFO_ID, OUTPUT_ID, SOURCE_ID, branchOutId } from '../../state/graph';
import { T } from '../../state/i18n';
import { useStore } from '../../state/store';
import { DEFAULT_LFO, WAVEFORMS, type Oscillator, type Branch } from '../../state/types';
import { AUDIO_ACCEPT, MEDIA_ACCEPT, pickFiles } from '../actions';
import { Btn, Select, Slider } from '../controls';
import { Badge } from './Category';
import { CanvasHost } from '../Stage';
import { MiniPreview } from './MiniPreview';
import { NodeFrame } from './NodeFrame';
import { ImagePort, SignalPort } from './Ports';

interface At {
  x: number;
  y: number;
  selected: boolean;
}

export const SourceCard = memo(function SourceCard({ x, y, selected }: At) {
  const source = useStore((s) => s.source);
  return (
    <NodeFrame
      id={SOURCE_ID}
      kind="source"
      x={x}
      y={y}
      selected={selected}
      tag={<Badge name="Source" />}
      title={source ? source.name : T('비어 있음')}
      ports={<ImagePort node={SOURCE_ID} side="out" title={T('소스 출력 — 빈 곳에 놓으면 새 브랜치(병렬 비교)')} />}
    >
      <MiniPreview k="source" />
      <div className="flex items-center justify-between px-3 py-2.5">
        <span className="font-mono text-[10px] text-fg3">
          {source ? `${source.kind.toUpperCase()} · ${source.w}×${source.h}` : 'PNG · JPG · MP4 · WEBM'}
        </span>
        <Btn className="h-6 px-2 text-[11px]" onClick={() => useStore.getState().ui({ view: 'media' })}>+ {T('미디어')}</Btn>
        <Btn className="h-6 px-2 text-[11px]" onClick={() => pickFiles(MEDIA_ACCEPT)}>
          {source ? T('교체') : T('업로드')}
        </Btn>
      </div>
    </NodeFrame>
  );
});

const AUDIO_SIGS = MOD_SOURCES.filter((m) => m.from === 'audio');

export const AudioCard = memo(function AudioCard({ x, y, selected }: At) {
  const audio = useStore((s) => s.audio);
  return (
    <NodeFrame id={AUDIO_ID} kind="audio" x={x} y={y} selected={selected} tag={<Badge name="Signal" />} title={audio ? audio.name : T('LFO 합성')}>
      <div className="py-1.5">
        <div className="kx-label px-3 pb-1">Signal Out</div>
        {AUDIO_SIGS.map((s) => (
          <SignalPort key={s.src} node={AUDIO_ID} src={s.src} label={s.label} />
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-line px-3 py-2.5">
        <span className="font-mono text-[10px] text-fg3">{audio ? (audio.fromVideo ? 'VIDEO TRACK' : 'FFT LIVE') : 'NO AUDIO · LFO'}</span>
        <Btn className="h-6 px-2 text-[11px]" onClick={() => pickFiles(AUDIO_ACCEPT)}>
          {T('오디오')}
        </Btn>
      </div>
    </NodeFrame>
  );
});

export const LfoCard = memo(function LfoCard({ x, y, selected }: At) {
  const lfo = useStore((s) => s.doc.lfo ?? DEFAULT_LFO);
  const set = (patch: Partial<Oscillator>) => useStore.getState().mutate((d) => ({
    ...d, lfo: { ...(d.lfo ?? DEFAULT_LFO), ...patch },
  }));
  return (
    <NodeFrame id={LFO_ID} kind="lfo" x={x} y={y} selected={selected} tag={<Badge name="Signal" />} title="LFO / Signal">
      <div className="flex flex-col gap-2 p-3">
        <Select label="Wave" value={lfo.wave} options={WAVEFORMS.map((wave) => ({ label: wave, value: wave }))}
          onChange={(wave) => set({ wave })} />
        <Slider label="Speed" value={lfo.speed} min={0} max={20} unit=" Hz" def={1} onChange={(speed) => set({ speed })} />
        <Slider label="Phase" value={lfo.phase} min={0} max={1} def={0} onChange={(phase) => set({ phase })} />
      </div>
      <SignalPort node={LFO_ID} src="lfo" label="LFO" />
    </NodeFrame>
  );
});

export const OutputCard = memo(function OutputCard({ x, y, selected, docked }: At & { docked: boolean }) {
  const source = useStore((s) => s.source);
  return (
    <NodeFrame
      id={OUTPUT_ID}
      kind="output"
      x={x}
      y={y}
      selected={selected}
      tag={<Badge name="Output" />}
      title="Main · Live"
      chip="MAIN"
      ports={<ImagePort node={OUTPUT_ID} side="in" />}
    >
      <div className="grid min-h-[200px] place-items-center bg-black [&_canvas]:!h-auto [&_canvas]:!w-full">
        {source && docked ? <MiniPreview k="output" /> : source ? <CanvasHost className="w-full" /> : <span className="text-[11.5px] text-fg3">{T('이미지나 영상을 불러오면 여기에 결과가 보입니다')}</span>}
      </div>
      <div className="px-3 py-2.5 font-mono text-[10px] text-fg3">60 FPS · WEBGL2 · Studio · {T('Export 결과')}</div>
    </NodeFrame>
  );
});

function BranchName({ branch }: { branch: Branch }) {
  const [v, setV] = useState(branch.name);
  const cancel = useRef(false);
  useEffect(() => setV(branch.name), [branch.name]);
  // blur() 는 같은 이벤트 안에서 동기로 onBlur 를 부르므로 닫힌 v 대신 입력값을 읽고, Escape 는 ref 로 취소를 알린다
  const commit = (e: React.FocusEvent<HTMLInputElement>) => {
    if (cancel.current) {
      cancel.current = false;
      setV(branch.name);
      return;
    }
    const name = e.currentTarget.value.trim() || branch.name;
    setV(name);
    if (name !== branch.name) useStore.getState().flowRenameBranch(branch.id, name);
  };
  return (
    <input
      value={v}
      aria-label={T('브랜치 이름')}
      spellCheck={false}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          cancel.current = true;
          (e.target as HTMLInputElement).blur();
        }
      }}
      className="h-6 w-full min-w-0 rounded-md border border-transparent bg-transparent px-1 text-[12.5px] text-fg outline-none hover:border-line focus:border-line2 focus:bg-s2"
    />
  );
}

export const BranchOutCard = memo(function BranchOutCard({
  branch,
  x,
  y,
  selected,
  color,
}: At & { branch: Branch; color: string }) {
  const a = useStore.getState();
  const id = branchOutId(branch.id);
  return (
    <NodeFrame
      id={id}
      kind="branchOut"
      x={x}
      y={y}
      selected={selected}
      tag={<Badge name="Branch" />}
      title={<BranchName branch={branch} />}
      chip={`${branch.pipeline.length} FX`}
      chipColor={color}
      ports={<ImagePort node={id} side="in" />}
    >
      <MiniPreview k={id} />
      <div className="flex items-center gap-1.5 px-3 py-2.5">
        <Btn variant="solid" className="h-7 flex-1 text-[11.5px]" title={T('이 브랜치를 메인 체인과 맞바꿉니다')} onClick={() => a.flowPromote(branch.id)}>
          <ArrowUpToLine size={12} />
          {T('메인으로 승격')}
        </Btn>
        <Btn className="h-7 px-2 text-[11.5px]" title={T('브랜치 삭제')} onClick={() => a.flowRemoveBranch(branch.id)}>
          <Trash2 size={12} />
          {T('브랜치 삭제')}
        </Btn>
      </div>
    </NodeFrame>
  );
});
