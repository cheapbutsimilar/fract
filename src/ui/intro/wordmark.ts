// 워드마크 마스크 래스터화 — DOM 제목(투명 텍스트)의 박스에 맞춰 같은 폰트로 2D 캔버스에 그린다.
// 셰이더는 이 마스크를 쿼드트리 블록으로 샘플링해 키네틱 픽셀 워드마크를 만든다.

export interface WordmarkMask {
  canvas: HTMLCanvasElement;
  /** CSS px, 뷰포트 기준 (패딩 포함) */
  left: number;
  top: number;
  width: number;
  height: number;
  /** 제목 박스 바깥 여백(CSS px) — 스크롤 시 위치 재계산용 */
  pad: number;
}

export async function rasterizeWordmark(el: HTMLElement, scale: number): Promise<WordmarkMask | null> {
  const cs = getComputedStyle(el);
  const font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  try {
    await document.fonts.load(font, el.textContent ?? 'FRACT');
  } catch {
    /* 폰트 로딩 실패 시 시스템 폰트로 진행 */
  }
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return null;
  const size = parseFloat(cs.fontSize);
  const pad = size * 0.12;
  const width = r.width + pad * 2;
  const height = r.height + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#fff';
  ctx.font = font;
  ctx.textBaseline = 'alphabetic';
  const text = el.textContent ?? 'FRACT';
  const tracking = parseFloat(cs.letterSpacing) || 0;
  const m = ctx.measureText(text);
  const asc = m.fontBoundingBoxAscent || size * 0.97;
  const desc = m.fontBoundingBoxDescent || size * 0.24;
  const lineH = parseFloat(cs.lineHeight) || size;
  const baseline = pad + (lineH - (asc + desc)) / 2 + asc;
  const c2 = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if (typeof c2.letterSpacing === 'string') {
    c2.letterSpacing = `${tracking}px`;
    ctx.fillText(text, pad, baseline);
  } else {
    // ctx.letterSpacing 미지원 브라우저: 글자별로 자간 적용
    let x = pad;
    for (const ch of text) {
      ctx.fillText(ch, x, baseline);
      x += ctx.measureText(ch).width + tracking;
    }
  }
  return { canvas, left: r.left - pad, top: r.top - pad, width, height, pad };
}
