// 브랜드 워드마크 — 승인된 로고(투명 PNG)를 헤더·인트로에서 같은 비율로 쓴다.
// 원본은 검은 배경 PNG 이고, 알파를 뽑아낸 자산(src/assets/fract-logo.png)을 그대로 번들한다.
import logo from '../assets/fract-logo.png';

export function BrandLogo({ height = 26, className }: { height?: number; className?: string }) {
  return (
    <img
      src={logo}
      alt="FRACT"
      draggable={false}
      style={{ height }}
      className={className ? `w-auto select-none object-contain ${className}` : 'w-auto select-none object-contain'}
    />
  );
}
