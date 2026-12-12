# FRACT

브라우저에서 바로 도는 키네틱 비주얼 이펙트 스튜디오입니다. 이미지나 영상을 올리면 그리드 스트레치, 스위스 타이포, CV 트래킹 HUD, 시그니처 셰이더를 레이어로 쌓고, 오디오에 반응시키고, PNG / JPG / SVG / 60fps MP4로 내보낼 수 있습니다.

서버가 없습니다. 모든 처리는 클라이언트(WebGL2, Web Audio, WebCodecs)에서 이루어지며 올린 파일은 기기를 떠나지 않습니다.

## 시작하기

Node 20 이상이 필요합니다.

```bash
npm install
npm run dev        # http://localhost:5183
```

| 명령 | 설명 |
| --- | --- |
| `npm run dev` | 개발 서버 (포트 5183) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | 타입체크 후 `dist/` 에 정적 빌드 |
| `npm run preview` | 빌드 결과 미리보기 |

## 기능

- **Grid Stretch & Swiss Typo** — Sobel 엣지와 명암/알파 분산 기반 쿼드트리로 화면을 나누고 셀 단위로 픽셀을 늘립니다. 시드 잠금, 셀 클릭(원본 고정 / 방향 반전 / 추가 분할), 와이어프레임·인덱스·단어 자동 배치(한/영/일 커스텀 단어장), 하이라이트 바.
- **Signature Looks** — Inspire(I)가 시그니처 룩과 어울리는 샘플을 함께 골라 바로 보여 줍니다(Luminous ASCII · LEGO Brick · Disco Sparkle · Pixel Mosaic · Crosshatch Print · Diagonal Print).
- **Tracking HUD** — 밝기 / 모션 / 엣지 임계값으로 블롭을 검출하고 EMA 스무딩과 지속 ID로 추적합니다. 사각·L-프레임·크로스헤어·타원·레티클 스타일, 직선·곡선·번개 연결선, 블룸.
- **셰이더 24종** — 코어 8종(Rim Light, Shadow + Reflection, Color Threshold, Dual Bitmap, Liquid Chrome, Thermal Heat Trace, Acid Negative, Night Vision & CRT 98)에 더해 ASCII·하프톤·디더·픽셀소트·데이터모시·유리 굴절·색수차·블룸·블렌드·글리치·듀오톤·만화경·스케치, 그리고 **Pixel Art / Mosaic · LEGO · Disco** 머티리얼까지.
- **오디오 / 모션** — MP3·WAV 또는 영상 자체 오디오의 FFT(24밴드)를 글로우·스트레치·HUD 펄스에 매핑합니다. 오디오가 없으면 사인/스텝 LFO로 4~8초 루프를 만듭니다.
- **Flow 뷰** — Source → 레이어 → Output 노드 그래프에서 레이어 순서를 바꿉니다.
- **내보내기** — PNG 1×/2×/4×, JPG, 편집 가능한 SVG(그리드선 + 타이포 + 슬라이스), 60fps MP4(오디오 포함).

### 단축키

| 키 | 동작 |
| --- | --- |
| `Space` | 재생 / 정지 |
| `I` / `S` | Inspire / Shuffle |
| `\` | Before / After |
| `A` | Audio / Motion 드로어 |
| `B` | 전체 효과 ON / OFF (원본 보기) |
| `1` / `2` | Studio / Flow |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / Redo |

## 브라우저 지원

WebGL2가 필요합니다. MP4 내보내기는 WebCodecs(`VideoEncoder`)를 쓰므로 Chrome / Edge 계열을 권장합니다. 개발 중 검증은 데스크톱 Chrome에서만 했습니다.

## 배포

빌드 결과는 상대 경로(`base: './'`)를 쓰는 순수 정적 파일이라 어느 정적 호스팅에나 올릴 수 있습니다.

- **GitHub Pages** — `.github/workflows/deploy.yml` 이 `main` 브랜치 푸시마다 빌드해 배포합니다. 저장소 Settings → Pages → Source 를 **GitHub Actions** 로 한 번 바꿔 주세요.
- **Vercel / Netlify** — 저장소를 연결하면 됩니다. Build command `npm run build`, output directory `dist`.

## 구조

```
src/
  engine/   WebGL2 렌더러, 쿼드트리, 트래커, 오디오 FFT, 내보내기
  state/    zustand 스토어(문서 + undo/redo), 프리셋, 60Hz 런타임 값
  ui/       상단 바, 룩 탐색기, 인스펙터, 스테이지, 타임라인, Flow 뷰
public/samples/   기본 샘플 이미지
```

렌더 루프는 `requestAnimationFrame` 과 ref 로 React 와 분리되어 돌고, 타임라인·FFT 같은 60Hz 값은 React 상태를 거치지 않습니다.

## 샘플 이미지

기본 샘플 34종은 FRACT 용으로 생성한 오리지널 이미지입니다. 파일 목록은 [public/samples/CREDITS.md](public/samples/CREDITS.md) 를 참고하세요.

## 라이선스

GNU Affero General Public License v3.0 (**AGPL-3.0**). 전문은 [LICENSE](LICENSE) 에 있습니다.

Copyright (C) 2026 임성진 / cheapbutsimilar
