import { useRef } from 'react';
import { Pencil } from 'lucide-react';
import { engine } from '../engine/engine';
import { segmentSubject, useSubject } from '../engine/subject';
import { MASK, MASK_LABELS, maskControls } from '../fx/params';
import { updateNode } from '../state/graph';
import { saveEntry, useLibrary } from '../state/library';
import { useStore, useT } from '../state/store';
import { SHADER_DEFS } from '../state/shaderDefs';
import type { PipeNode } from '../state/types';
import { Btn, Section, Select, Slider, Toggle } from './controls';
import { openMaskStudio } from './flow/MaskStudio';

function MediaPicker({ id, mediaId, silhouette = false }: { id: string; mediaId?: string; silhouette?: boolean }) {
  const choose = (key: string) => useStore.getState().mutate((d) => updateNode(d, id, (n) => {
    const s = n.shader;
    if (!s || s.kind !== (silhouette ? 'gen-particles' : 'overlay')) return n;
    const p = silhouette && key && s.p.from !== 3 ? { ...s.p, to: 3 } : s.p;
    return { ...n, shader: { ...s, mediaId: key || undefined, p } };
  }), { fresh: true });
  const items = useLibrary((s) => s.items);
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const accepted = silhouette ? /^image\// : /^(image|video)\//;
  const options = items.filter((i) => i.kind === 'media' && accepted.test(i.mime))
    .map((i) => ({ label: i.name, value: i.id }));
  const missing = mediaId && !options.some((i) => i.value === mediaId);
  return (
    <Section title={silhouette ? t('Silhouette') : 'Overlay Media'}>
      <Select label={silhouette ? t('SVG / Alpha') : 'Layer'} value={mediaId ?? ''} options={[
        { label: t('None'), value: '' },
        ...(missing ? [{ label: t('Missing media'), value: mediaId }] : []),
        ...options,
      ]} onChange={choose} />
      <input hidden ref={input} type="file" accept={silhouette ? 'image/*,.svg' : 'image/*,video/*'} aria-label={silhouette ? t('Upload silhouette') : 'Upload overlay'} onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file || !accepted.test(file.type)) return;
        const key = await saveEntry({ kind: 'media', name: file.name, size: file.size, mime: file.type }, file);
        if (key) choose(key);
      }} />
      <Btn onClick={() => input.current?.click()}>+ {t('라이브러리에 추가')}</Btn>
    </Section>
  );
}

export function EffectMask({ node }: { node: PipeNode }) {
  const t = useT();
  const still = useStore((s) => s.source?.kind === 'image');
  const status = useSubject((s) => s.status);
  const st = node.shader!;
  const text = SHADER_DEFS[st.kind].text;
  const mode = st.p.fxMask ?? MASK.off;
  const set = (key: string, v: number) => useStore.getState().setShaderParam(node.id, key, v);
  const choose = (next: number) => {
    if (next === MASK.subject) {
      if (!still || !engine.image) return;
      void segmentSubject(engine.image).catch(() => useStore.getState().notify(t('피사체를 분리할 수 없습니다. 다시 시도하세요.')));
    }
    set('fxMask', next);
  };
  return (
    <>
      {text && <Section title={t(text.label)}>
        <textarea className="w-full resize-y rounded-md border border-line bg-s2 p-2 text-xs text-fg select-text"
          aria-label={t(text.label)} rows={st.kind === 'gen-type' ? 3 : 1} maxLength={512}
          value={st.text ?? text.def} onChange={e => useStore.getState().setNode(node.id, { shader: { ...st, text: e.target.value } })} />
      </Section>}
      {st.kind === 'gen-particles' && <MediaPicker id={node.id} mediaId={st.mediaId} silhouette />}
      {st.kind === 'overlay' && (st.sequence
        ? <Btn onClick={() => useStore.getState().ui({ view: 'media', shaderSel: node.id })}>{t('시퀀스 편집')}</Btn>
        : <MediaPicker id={node.id} mediaId={st.mediaId} />)}
      <Section title="Effect Mask">
        <Select label="Mask Mode" value={mode} options={MASK_LABELS.map((label, value) => ({ label, value }))
          .filter((o) => still || o.value !== MASK.subject || mode === MASK.subject)} onChange={choose} />
        <Btn variant={mode === MASK.subject && still ? 'accent' : 'solid'} disabled={!still || status === 'loading'}
          title={still ? t('피사체 누끼') : t('정지 이미지에서만 사용할 수 있습니다')} onClick={() => choose(MASK.subject)}>
          {status === 'loading' ? t('피사체 분리 중…') : t('피사체 누끼')}
          {mode === MASK.subject && status === 'ready' && ' ✓'}
        </Btn>
        {mode === MASK.subject && !still && <p className="text-xs text-fg3">{t('정지 이미지에서만 사용할 수 있습니다')}</p>}
        {mode === MASK.subject && status === 'error' && <p className="text-xs text-danger">{t('피사체를 분리할 수 없습니다. 다시 시도하세요.')}</p>}
        {maskControls(st.p).map((d) => {
          const value = st.p[d.key] ?? d.def;
          const onChange = (v: number) => set(d.key, v);
          if (d.options) return <Select key={d.key} label={d.label} value={value} onChange={onChange}
            options={d.options.map((label, i) => ({ value: i, label }))} />;
          if (d.toggle) return <Toggle key={d.key} label={d.label} value={!!value} onChange={(v) => onChange(+v)} />;
          return <Slider key={d.key} label={d.label} min={d.min} max={d.max} value={value}
            def={d.def} unit={d.unit} step={d.step} onChange={onChange} />;
        })}
        {mode !== MASK.off && mode !== MASK.subject && (
          <Btn onClick={() => openMaskStudio(node.id)} title={t('이 노드의 마스크를 캔버스 위에 직접 그립니다')}>
            <Pencil size={12} />
            {t('마스크 그리기')}
            {mode === MASK.shape && st.p.fxShape === 2 ? ` · ${st.brush?.length ?? 0}` : ''}
          </Btn>
        )}
      </Section>
    </>
  );
}
