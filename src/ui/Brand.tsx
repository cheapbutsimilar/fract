// 브랜드 워드마크 — 승인된 로고(투명 PNG)를 헤더·인트로에서 같은 비율로 쓴다.
// RGB는 순백색이며 가장자리 농도는 알파 채널에만 있다.
import logo from '../assets/fract-logo.png';

export function BrandLogo({ height = 26, className }: { height?: number; className?: string }) {
  return (
    <img
      src={logo}
      alt="FRACT"
      draggable={false}
      width={486}
      height={120}
      style={{ height }}
      className={`w-auto max-w-none select-none object-contain ${className ?? ''}`}
    />
  );
}
