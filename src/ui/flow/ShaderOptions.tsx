// Flow 카드용 셰이더 Options — 메인·분기·떠 있는 노드 어디에 있든 이 노드 하나를 편집한다.
import { PenLine } from 'lucide-react';
import { useStore, useT } from '../../state/store';
import { SHADER_DEFS } from '../../state/shaderDefs';
import type { PipeNode, ShaderKind } from '../../state/types';
import { Btn, ColorRow, Section, Select, Slider, Toggle } from '../controls';
import { catalog } from './nodeCatalog';

export function ShaderOptions({ node }: { node: PipeNode }) {
  const st = node.shader;
  const tool = useStore((s) => s.tool);
  const t = useT();
  if (!st) return null;
  const a = useStore.getState();
  const def = SHADER_DEFS[st.kind];
  const groups = catalog().filter((g) => g.id !== 'layers');
  return (
    <>
      <Section title="Effect">
        <label className="flex items-center justify-between gap-3">
          <span className="text-[12px] text-fg2">{t('이펙트')}</span>
          <select
            className="h-7 max-w-[170px] rounded-md border border-line bg-s2 px-2 text-[12px] text-fg outline-none hover:border-line2"
            value={st.kind}
            onChange={(e) => a.setShaderKind(node.id, e.target.value as ShaderKind)}
          >
            {groups.map((g) => (
              <optgroup key={g.id} label={g.label}>
                {g.entries.map((e) => (
                  <option key={e.key} value={e.spec.kind}>
                    {e.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        {def.blurb && <p className="text-[11.5px] text-fg3">{t(def.blurb)}</p>}
        <Slider label="Mix" value={st.mix} min={0} max={1} def={1} onChange={(v) => a.setShaderMix(node.id, v)} />
      </Section>
      {(def.params.length > 0 || def.colors.length > 0) && (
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
      )}
      {st.kind === 'rim' && (
        <Section title="Pen Path">
          <Btn
            variant={tool === 'pen' ? 'accent' : 'solid'}
            onClick={() => a.ui({ tool: tool === 'pen' ? 'select' : 'pen', view: 'studio', cellMenu: null })}
          >
            <PenLine size={13} />
            {t('Studio 캔버스에 패스 그리기')}
          </Btn>
        </Section>
      )}
    </>
  );
}
