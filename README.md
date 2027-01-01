# FRACT

브라우저에서 바로 도는 키네틱 비주얼 이펙트 스튜디오입니다. 이미지나 영상을 올리거나 3D ASCII·Hypnotic 소스로 시작하고, 그리드 스트레치, 스위스 타이포, CV 트래킹 HUD, 시그니처 셰이더를 레이어로 쌓고, 오디오에 반응시키고, PNG / JPG / SVG / 60fps MP4로 내보낼 수 있습니다.

렌더링은 브라우저에서 WebGL2, Web Audio, WebCodecs로 처리됩니다. 로그인 없이 전체 편집기와 로컬 라이브러리를 사용할 수 있습니다. Supabase를 설정하고 로그인하면 새 룩과 업로드한 미디어가 계정에 동기화됩니다.

**[▶ FRACT 웹 스튜디오 바로 열기](https://cheapbutsimilar.github.io/fract/)**

<p align="center"><img src="docs/screenshots/studio.webp" width="860" alt="FRACT Studio 첫 화면 — 06-monitor-garden.jpg 위에 Thermal Magpie가 적용되고, 왼쪽 탐색기에 룩 80종과 단일 효과 룩 카드가 4:3 카드로 보이는 화면"></p>

## 시작하기

Node 22 이상을 권장합니다.

```bash
npm install
npm run dev        # http://localhost:5183
```

| 명령 | 설명 |
| --- | --- |
| `npm run dev` | 개발 서버 (포트 5183) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | 타입체크 후 `dist/` 에 정적 빌드 |
| `npm run build:cards` | Chromium에서 내장 샘플과 WebGL 셰이더로 `public/effects/`의 288×216 미리보기 갱신 |
| `npm run preview` | 빌드 결과 미리보기 |

## 기능

- **Grid Stretch & Swiss Typo** — Sobel 엣지와 명암/알파 분산 기반 쿼드트리로 화면을 나누고 셀 단위로 픽셀을 늘립니다. 시드 잠금, 셀 클릭(원본 고정 / 방향 반전 / 추가 분할), 와이어프레임·인덱스·단어 자동 배치(한/영/일 커스텀 단어장), 하이라이트 바.
- **Signature Looks** — 첫 화면은 `Thermal Magpie`(06-monitor-garden 위에 열화상 확대 상자 + 45° 연결선)로 시작합니다. Inspire(I)는 38개 샘플 미디어(영상 4편 + 이미지 34장)에 그 색감·피사체에 맞춰 손으로 고른 룩을 1:1로 짝지어 함께 보여 줍니다(Luminous ASCII · LEGO Brick · Disco Sparkle · Pixel Mosaic · Crosshatch Print · Diagonal Print 등). 같은 순서로 돌면 같은 결과가 나오고, 매체마다 영상과 이미지가 번갈아 나옵니다. 내장 룩은 단일 효과 룩 8종을 포함해 80종입니다.
- **4:3 이펙트 카드** — 왼쪽 탐색기의 **Effects** 탭(Studio)은 셰이더 44종을, **Nodes** 탭(Flow)은 레이어 3종(Grid Stretch · Swiss Typo · TrackingHUD)을 더한 47장을 4:3 카드 그리드로 보여 줍니다. 카드를 누르면 현재 셰이더 레이어의 종류가 바로 바뀌고 Flow에서는 끌어다 놓아 새 카드로 추가합니다. 카테고리 칩·검색어는 탐색기를 접었다 펴도 유지되고, `\`를 누르면 탐색기가 292px ↔ 72px **콤팩트 레일**로 접혀 캔버스를 넓게 씁니다.
- **Tracking HUD** — 배경과의 명암 차이로 피사체를 추정하고, 움직임 에너지와 Shi–Tomasi 코너를 추적합니다. 밝기와 엣지 모드도 사용할 수 있습니다. EMA와 히스테리시스로 위치와 ID를 안정화합니다. 사각·L-프레임·크로스헤어·타원·레티클 스타일, 직선·곡선·번개·직각·45° 모따기 연결선, 블룸.
- **셰이더 44종** — 코어 8종(Rim Light, Shadow + Reflection, Color Threshold, Dual Bitmap, Liquid Chrome, Thermal Heat Trace, Acid Negative, Night Vision & CRT 98)에 더해 ASCII / Glyph Matrix·하프톤·디더·픽셀소트·데이터모시·유리 굴절·색수차·블룸·블렌드·글리치·듀오톤·만화경·스케치·**Pixel Art / Mosaic · LEGO · Disco**, 그리고 **Magpie · Afterglow · Slipstream · Codeveil · Opaline · Tremor · Risograph · Linocut · Slit-Scan · Specimen HUD · Optical Pentone**을 지원합니다. 노출·대비, 레벨·커브, 색상·채도, 컬러 그레이딩, 미디어 합성, 변형·타일, 블러·그레인, 피드백, 노이즈 변위도 추가할 수 있습니다.
- **단일 효과 룩** — Looks에서 Magpie(화면 일부를 확대해 연결선·숫자가 달린 추적 상자), Afterglow(밝은 윤곽에서 번지는 빛과 잔상), Slipstream(방사형 빛줄기), Codeveil(코드·블록 글리치), Opaline(등고선), Tremor(파형 왜곡과 색 채널 분리), Risograph(2·3도 별색 망점 인쇄), Linocut(목판화 해칭)을 검색하세요. 현재 소스로 만든 4:3 카드를 누르면 해당 효과를 바로 편집할 수 있습니다.
- **Magpie 연결선** — `Connector Lines`에서 잇는 방식(순서대로 · 원본 지점으로 · 중심으로 · 없음)을, `Link Style`에서 모양(직선 · 직각 · 45° 모따기 · 곡선 · 번개)을 고르고 두께와 색상을 바꿉니다. TrackingHUD와 같은 벡터 경로로 그리며 항상 확대 상자 뒤에 놓입니다.
- **Slit-Scan** — 화면을 슬릿으로 나누고 슬릿마다 다른 순간을 읽어 X-ray 필름과 크롬 톤으로 이어 붙입니다. 영상에서는 `Time Delay`가 스캔 방향으로 갈수록 최대 1초 전의 프레임을 보여 주고, 정지 이미지에서는 `Displacement`가 슬릿마다 읽는 위치를 옮겨 같은 결을 만듭니다. 방향은 가로·세로·방사형입니다.
- **Specimen HUD** — 명암을 Cold → Hot 팔레트(Ironbow · Spectrum · X-Ray)로 바꾸고 `Threshold`보다 뜨거운 영역에 추적 상자, 눈금자, 좌표와 최고점을 표시합니다. 열화상은 화면 전체, 원본과 혼합, 뜨거운 영역만 중에서 고릅니다. TrackingHUD와 같은 추적기를 쓰며, TrackingHUD를 함께 켜면 그 설정과 추적 결과를 공유합니다.
- **Optical Pentone** — 방사형 블러와 반복 잔상으로 번진 명암을 5색 톤(Shadows · Darktones · Midtones · Brights · Highlights)으로 계단화하고, `Source Mix`로 원본을 Screen 또는 Hard Mix 합성합니다. `Trim Ring`을 켜면 기울어져 도는 3D 호가 겹치고, 마지막에 거친 그레인이나 하프톤 망점을 얹습니다. Looks의 `Resonance Pentone`은 인디고 × 아이보리 조합입니다. Hard Mix는 Blend / Mix에서도 고를 수 있습니다.
- **ASCII 문자 세트 6종** — 아스키 명암·블록·0/1·매트릭스·점자에 **Alphanum**(영숫자 + 기호, `c a b 7 + 2 4 0 …`)을 더했습니다. Alphanum은 `Cell Padding`으로 글리프 사이를 띄우고, `Noise Amount`·`Noise Speed`로 셀마다 글리프를 흩어 성기게 만들며, `Black Cutoff`로 어두운 셀을 아예 비웁니다. 컷오프는 **원본 휘도**로 판단해서 `Auto Levels`·대비가 켜져 있어도 검은 배경이 글리프로 메워지지 않고, 비운 셀은 검은 판 대신 원본을 그대로 남깁니다.
- **오디오 / 모션** — MP3·WAV 또는 영상 자체 오디오의 FFT(24밴드)를 글로우·스트레치·HUD 펄스에 매핑합니다. 오디오가 없으면 사인/스텝 LFO로 4~8초 루프를 만듭니다(기본값 Sine Wave · 8.0s · 4스텝, Shader Glow=Level 100% · Stretch Strength=Treble 73%). 드로어 상단 경계선을 끌면 높이가, 재생 열과 매핑 열의 경계선을 끌면 좌우 폭이 바뀌고(더블클릭 또는 Home으로 기본값, 마지막 크기는 기기에 저장), 상단 가운데에 현재/끝 프레임을 Export FPS 기준으로 표시합니다.
- **Flow 뷰** — Nodes 팔레트에서 더블클릭하거나 빈 곳에 드롭하면 미연결 카드가 생깁니다. 선 위에 드롭하거나 선의 `+`를 누르면 해당 위치에 삽입됩니다. 하단 Insert on Main은 메인 체인 끝에 삽입합니다. 오른쪽 위 버튼으로 그래프, 좌우 분할, 배경 미리보기를 순환합니다. Split View에서는 경계선을 드래그해 프리뷰와 캔버스 비율을 20~75% 안에서 조절하고(더블클릭 또는 Home으로 50%), 마지막 비율은 기기에 저장됩니다.
- **LFO / Signal** — Audio 아래 카드에서 파형, 속도(Hz), 위상을 고릅니다. 신호 포트를 효과 카드에 끌어다 놓고 파라미터를 선택합니다. Random과 Noise는 같은 타임라인 시각에 같은 값을 만듭니다.
- **Effect Mask** — Studio의 Signature Shaders 또는 Flow 카드의 Options에서 휘도, 색상·윤곽선, 트래킹 박스·모션, 도형·브러시, AI 피사체를 선택합니다. Invert Mask로 적용 영역을 뒤집고 Feather로 가장자리를 부드럽게 만듭니다. 브러시 경로는 노드별로 저장됩니다.
- **기본 마스크** — 표면·텍스처 이펙트(Disco · ASCII · Halftone · Dither · Mosaic · LEGO · Glitch · Pixel Sort · Chroma · Bloom · Slit-Scan)는 새로 추가해도 **Luma Range 마스크**로 시작합니다. 어두운 실루엣은 원본 그대로 두고 밝은 하이라이트에만 이펙트가 얹혀 훨씬 정리된 화면이 나옵니다(Disco 기본값 `Luma Min 0.30 · Luma Max 1.00 · Feather 0.10`). 색보정·톤 대체(노출·레벨·색상·그레이딩·듀오톤·임계값·열화상)와 전체 프레임 질감(크롬·유리·만화경·CRT·블렌드·피드백)은 `Off (Full)`이 자연스러워 기본값을 그대로 둡니다. 한 장면만 다르게 보고 싶으면 Effect Mask에서 `Off (Full)`로 바꾸면 됩니다.
- **피사체 누끼** — 정지 이미지에서만 [U²-NetP](https://github.com/xuebinqin/U-2-Net)와 ONNX Runtime Web을 불러옵니다. 브라우저 워커가 320×320 입력을 한 번 처리하고 프리뷰와 내보내기가 결과를 공유합니다. 다른 이미지로 바꾸면 새 마스크를 만들고, 영상에서는 AI 마스크가 설정된 효과를 건너뜁니다.
- **Image / Video Overlay** — 라이브러리에서 보조 레이어를 선택하거나 새 파일을 추가합니다. 보조 영상은 음소거 상태로 타임라인에 맞춰 반복됩니다. 룩 JSON은 라이브러리 ID만 저장하므로 다른 라이브러리에서는 파일을 다시 연결하세요.
- **내보내기** — PNG 1×/2×/4×, JPG, 편집 가능한 SVG(그리드선 + 타이포 + 슬라이스), 60fps MP4(오디오 포함).

### 룩과 타임라인

- 왼쪽 **Looks**는 현재 소스로 만든 룩 카드 80종과 **My Looks**를, **Effects**는 기본 샘플로 렌더한 개별 효과 카드 44종을 4:3 그리드로 보여 줍니다. Effects에서 카드를 선택하면 현재 셰이더 레이어의 종류가 바뀌고, 카테고리와 검색어는 탐색기를 접었다 펴도 유지됩니다.
- **Shuffle**(`Shift+S`)은 켜진 효과의 수치만 흔들고 **Remix**(`Shift+R`)는 기존 룩 중 효과 1~3개 조합을 골라 변주합니다. 두 작업 모두 한 번의 Undo로 되돌릴 수 있고, 분할 비교와 원본 미리보기는 내보내기에 반영되지 않습니다.
- 슬라이더 옆 **숫자 칸**에 값을 직접 입력하거나 ▲▼ 버튼으로 한 단계씩 바꿉니다. 버튼은 누르고 있으면 반복하고, 입력 중에는 `↑` `↓`(`Shift`는 10단계), `Enter` 적용, `Esc` 취소를 쓸 수 있습니다.
- 상단 **분할 비교** 버튼을 켜면 세로 비교선 왼쪽에 원본(BEFORE), 오른쪽에 적용 결과(AFTER)가 나뉘어 보이고 경계를 드래그할 수 있습니다. `Space`를 누르는 동안에는 전체 원본이 보이고 손을 떼면 되돌아옵니다.

<p align="center"><img src="docs/screenshots/effects-cards.webp" width="860" alt="Effects 탭 — 셰이더가 4:3 카드 그리드로 보이고 카테고리 칩과 검색창이 있는 화면"></p>
<p align="center"><img src="docs/screenshots/effect-magpie.webp" width="860" alt="Magpie 적용 화면 — 화면 일부를 확대한 추적 상자와 연결선·숫자가 표시됨"></p>

<p align="center"><img src="docs/screenshots/magpie-links.webp" width="860" alt="Magpie 연결선 비교 — Elbow, Chamfer, Curve, Bolt"></p>
<p align="center"><img src="docs/screenshots/effect-linocut.webp" width="860" alt="Linocut 적용 화면 — 판화 해칭으로 변환된 결과"></p>
<p align="center"><img src="docs/screenshots/split-compare.webp" width="860" alt="분할 비교 — 원본 BEFORE와 Linocut이 적용된 AFTER를 비교선으로 나눠 보는 화면"></p>

- Output → Canvas에서 Adaptive Auto-Balance를 전환합니다. 소스를 열 때 축소 프레임의 알파 가중 휘도 분포를 계산합니다. 영상은 프레임마다 밝기가 흔들리지 않도록 같은 프로필을 사용합니다.
- Audio / Motion(`A`) → Look Markers에서 기본 그래프, 내장 룩 또는 My Looks를 선택합니다. 초 단위 시각을 입력하거나 비워 두고 현재 위치에서 `+ Marker`를 누릅니다. 예를 들어 0초에 Tracker Mono, 2초에 Duo Pop을 추가하면 2초부터 Duo Pop으로 즉시 전환됩니다. MP4도 같은 경계를 사용합니다.
- 첫 마커 전에는 기본 그래프가 적용됩니다. 마커는 추가 당시 그래프를 복사하며 내부 마커는 제외합니다. 구간을 누르면 해당 위치로 이동하고 같은 시각에 다시 추가하면 교체됩니다. ×로 지우거나 Markers on을 눌러 마커를 잠시 끄고 기본 그래프를 편집할 수 있습니다. 길이 밖의 마커는 보존됩니다.
- 스크러버 위의 마커 전용 트랙에서 마커를 좌우로 끌면 그 시각이 바뀝니다(끄는 동안 시각이 실시간으로 보이고, 놓을 때 한 번에 반영). 마커 룩 드롭다운은 열지 않고 휠 올리기/내리기로 이전·다음 룩을 고릅니다.
- Looks 상단의 `+ 룩 저장`을 누르면 지금 화면(썸네일 + 노드·설정·마커)이 `My Looks`에 바로 들어갑니다. 이름은 `Custom Look #1`처럼 차례로 붙고, 탭을 옮겨 이름을 칠 필요가 없습니다. 이름을 직접 정하거나 기존 항목을 덮어쓸 때는 `My Looks` 안의 이름 입력 폼을 씁니다. 저장한 룩을 적용하거나 복제, 이름 변경, 삭제, JSON 내보내기와 가져오기를 할 수 있습니다. JSON에는 원본 미디어가 포함되지 않습니다.
- 상단 파일 아이콘(Media Library)에서 업로드한 이미지, 영상, 오디오를 다시 열거나 이름을 바꾸고 삭제합니다. 게스트 라이브러리는 브라우저의 IndexedDB에 저장되며 작업 중인 그래프는 로그인한 경우에만 계정별로 localStorage에 자동 저장됩니다. 사이트 데이터를 지우면 로컬 사본도 지워집니다.

### 선택 사항 — Supabase 설정

1. Supabase 프로젝트의 SQL Editor에서 [supabase/schema.sql](supabase/schema.sql)을 실행합니다. `fract_library` 테이블과 비공개 `fract-media` 버킷을 만들고 사용자별 행 및 폴더 접근 정책을 적용합니다.
2. `.env.example`을 `.env.local`로 복사한 뒤 프로젝트 URL과 브라우저용 anon 또는 publishable 키를 입력하고 개발 서버를 다시 시작합니다. service_role 또는 secret 키를 넣지 마세요. GitHub Pages 빌드는 저장소 Actions 변수에 같은 이름으로 지정합니다.
3. Authentication → URL Configuration에서 Site URL과 Redirect URLs에 실제 스튜디오 주소를 경로와 끝 슬래시까지 등록합니다. 개발 기본 주소는 `http://localhost:5183/`입니다. Pages 배포 시 저장소 하위 경로를 포함하세요.
4. Authentication → Providers에서 Email 및 사용할 Google, GitHub, X(OAuth 2.0, provider ID `x`), Apple, Facebook을 활성화합니다. 각 공급자 콘솔에 Supabase가 표시하는 콜백 URL(`https://<project-ref>.supabase.co/auth/v1/callback`)을 등록하고 발급한 클라이언트 정보를 Supabase에 입력합니다. 이메일 확인 및 Magic Link는 기본 확인 링크 템플릿을 사용하고, PKCE를 시작한 브라우저에서 링크를 엽니다. 운영 전에는 발송 메일 서버와 파일 크기 제한을 확인하세요.
5. 로그인한 뒤 Account에서 동기화 상태를 확인합니다. 계정별 로컬 캐시와 게스트 라이브러리는 분리됩니다. 게스트 파일은 Account에서 복사를 선택해야 올라갑니다. 오프라인 편집은 로컬에 남고 연결 복구, 창 포커스 또는 Sync now에서 다시 동기화됩니다. 같은 항목은 최신 수정 시각을 우선하며 삭제 표식을 유지합니다. 다른 기기의 미디어 원본은 처음 열 때 내려받습니다. 로그아웃해도 현재 작업 캔버스와 자동 저장본은 유지됩니다.

### 회귀 검사

루트에서 `npm ci --prefix packages/fract-mcp`와 `npm run build --prefix packages/fract-mcp`로 브리지를 준비하세요. `npm test`는 Studio, Flow, MCP, UI, 미디어, 프로시저럴 소스, 단일 효과 룩 픽셀 검사를 차례로 실행합니다. 브리지 패키지 자체는 `npm test --prefix packages/fract-mcp`로 검사합니다.

`npm run test:ui`는 4:3 이펙트 카드(44장), `\` 콤팩트 레일, `Space` 홀드·분할 비교, `K` 재생 / 정지, `Shift+S` Shuffle · `Shift+R` Remix와 Undo 기록을 검사합니다.

`npm run test:effects`는 WebGL2에서 단일 효과 룩 8종과 Slit-Scan·Specimen HUD·Optical Pentone의 Mix, 슬라이더 양 끝값, 선택 모드와 잉크·종이 색상을 검사합니다. Slit-Scan의 영상 시간 지연과 Specimen HUD의 최고점 추적, Pentone의 5색 톤과 Hard Mix, Magpie 연결선 5종 × 4방식의 배치와 레이어 순서도 확인합니다. `FRACT_CARDS=/tmp/fract-cards npm run test:effects`로 실행하면 샘플 05를 적용한 480×360 WebP 카드도 저장합니다.

`FRACT_BENCH=1 npm run test:effects`는 Chromium의 기본 GPU 설정에서 원본과 각 룩의 480×360 프리뷰를 측정합니다. 20프레임을 예열한 뒤 90프레임의 평균 FPS와 프레임 간격의 95백분위수를 출력합니다. 출력에 표시된 WebGL 렌더러 이름으로 하드웨어 가속 여부를 확인하세요.

`npm run test:studio`는 헤드리스 Chromium에서 게스트 편집, 라이브러리, 그래프 복원, 추적과 MP4 전환 프레임을 확인합니다. Chromium 경로는 `CHROMIUM_PATH`로 지정할 수 있습니다. 시스템 Chromium이 없으면 `npx playwright install chromium`으로 준비하세요. 오디오 패널의 기본값(Sine Wave · 8.0s · 4스텝 · Level 100% / Treble 73%), 프레임 표시, 룩 드롭다운 휠 전환, 마커 트랙 드래그, 높이·좌우 폭 드래그와 저장·기본값 복귀, 방향키 1/5프레임 이동도 함께 검사합니다.

`npm run test:flow`는 배치, 단축키, 드롭, Split View 경계선 드래그(비율·클램프·더블클릭 복귀·저장), LFO 연결, 추론 재사용, 모든 셰이더의 마스크 경로와 60fps MP4를 검사합니다. `FRACT_MOVIE`에 경로를 지정하면 검사용 영상을 남깁니다.

### Flow 뷰와 노드 카드

Nodes 팔레트도 Effects와 같은 4:3 카드 그리드를 쓰며, 카드를 더블클릭하거나 빈 캔버스에 끌어다 놓으면 노드가 생깁니다. 선 위에 드롭하거나 선의 `+`를 누르면 그 위치에 삽입되고, 노드 카드의 Options에서 Effect Mask와 LFO 연결을 편집합니다. 노드마다 적용 후·적용 전 미리보기를 번갈아 볼 수 있고, `\`로 콤팩트 레일(72px)로 접으면 캔버스를 더 넓게 씁니다.

<p align="center"><img src="docs/screenshots/flow.webp" width="860" alt="Flow 뷰 — Hypnotic 소스 위에 Afterglow·Grid Stretch·Swiss Typo·TrackingHUD 노드가 이어지고 왼쪽 Nodes 팔레트에 4:3 카드가 보이는 화면"></p>

### 미디어 탭과 소스 노드

- **미디어(3)** 탭에 여러 파일을 놓으면 현재 화면을 유지한 채 저장하고 업로드 순서로 선택합니다. 폴더, 이름 검색, 종류 필터와 일괄 이동을 사용할 수 있습니다. 파일이 있는 폴더는 미디어와 함께 동기화하고 빈 폴더는 이 브라우저에 보관합니다.
- Studio나 Flow에 여러 파일을 놓으면 첫 이미지나 영상이 주 소스가 되고 나머지 화면은 각각 Mix 50% 노드로 추가됩니다. 주 소스가 출력 비율과 재생 길이를 결정합니다. 추가 영상은 음소거로 반복 재생하고 외부 오디오는 한 트랙을 사용합니다.
- **Mix**로 겹치거나 **텍스처**로 반복 배치합니다. **병렬 브랜치**는 선택한 소스마다 독립적인 비교 체인을 만듭니다. Flow에서 효과를 연결한 뒤 미디어 탭에서 브랜치 불투명도와 합성 방식을 조정합니다. 기본 불투명도 0은 비교 전용입니다.
- **시퀀스**는 선택 순서대로 이미지를 재생합니다. 번호가 붙은 파일은 이름순으로 정렬한 뒤 전체 선택하세요. 시작 프레임은 0부터 세고 각 이미지의 길이, 순서, 반복과 FPS를 조절할 수 있습니다. 기본 FPS는 추가 시점의 내보내기 설정을 따릅니다. 타임라인에 맞춰 프레임 단위로 내보내려면 MP4의 FPS와 동일하게 설정하세요.
- **My Looks**에 저장한 소스 노드와 시퀀스는 라이브러리의 파일 ID를 참조합니다. JSON을 다른 기기로 옮길 때는 같은 계정의 미디어도 동기화해야 합니다.

`npm run test:media`는 폴더와 파일 복원, 소스 추가, 텍스처, Undo, 시퀀스 경계와 MP4의 실제 픽셀을 검사합니다.

### 프로시저럴 소스

**미디어(3) → 소스** 또는 **Studio → Output → Source**에서 3D ASCII나 최면 패턴(Hypnotic)을 선택하세요. 현재 효과와 Flow 연결을 유지한 채 주 소스만 전환합니다. `B`로 원본을 확인할 수 있습니다. **미디어**를 다시 선택하면 원본과 재생 위치가 복원됩니다. 생성기 설정은 탭을 연 동안 유지되며 룩에 저장되지 않습니다.

- **3D ASCII**는 장면 9종(Octopus · Planet · Tree · Donut · DNA · Black Hole · Crystal · Knot · Galaxy)과 입력 3종(Text · Image · SVG), 문자셋 14종, 애니메이션 12종을 제공합니다. 캔버스를 드래그하면 시점이 바뀌고 휠이나 핀치로 확대한 뒤 **시점 초기화**로 돌아옵니다. 텍스트를 입력하거나 SVG 파일 또는 코드를 넣을 수 있습니다. 이미지 장면과 Hypnotic의 사진 표시는 현재 미디어를 사용하며, 영상은 생성기로 전환한 시점의 프레임을 사용합니다.
- **Hypnotic**은 9개 프리셋(Amethyst Facets · Honey Lattice · Toy Vortex · Petal Spiral · Rope Spiral · Op Art · Wavy Neon · Lotus Bloom · Crystal Shards)과 Custom, 10개 모티프와 10개 팔레트(Custom 포함), 사진 표시 모드 5종을 제공합니다.
- **섞기**는 잠금이 풀린 그룹을 바꿉니다. 생성기 패널에서도 `Space`를 누르는 동안 원본을 비교합니다. **리믹스**는 장면, 스타일, 색상을 유지하고 움직임과 형태만 바꿉니다.
- 반복 길이는 3·5·10·15·30초 중 선택합니다. 기본 길이는 5초입니다. MP4와 WebM은 선택한 길이만큼 한 프레임씩 렌더합니다. 시간에 따라 변하는 효과, 별도 영상, 오디오는 자체 재생 주기를 따릅니다.
- **Export**의 3D ASCII 옵션에서 원본 문자를 복사하거나 TXT와 독립 실행형 HTML을 받을 수 있습니다. 투명 배경을 켜면 PNG에 문자 모양의 알파 마스크를 적용합니다. 일반 텍스트에는 투명도 정보가 없어 각 줄의 오른쪽 여백만 제거합니다.

<p align="center"><img src="docs/screenshots/ascii3d.webp" width="860" alt="3D ASCII · Octopus 소스 — 72px 콤팩트 레일과 함께 문자로 빚은 문어 형상이 보이는 화면"></p>
<p align="center"><img src="docs/screenshots/hypnotic.webp" width="860" alt="Hypnotic · Amethyst Facets 소스 — 보라색 보석 타일이 소용돌이를 이루는 화면"></p>

`npm run test:procedural`로 생성기와 Flow를 검사합니다. `FRACT_SCREENSHOTS`에 폴더 경로를 지정하면 기본 Studio와 생성기별 원본, 효과 적용 화면을 저장합니다.

### 단축키

| 키 | 동작 |
| --- | --- |
| `Space` | 누르는 동안 원본 보기 (상단 분할 비교 버튼으로 Before / After 경계 조절, Flow에서는 Space + 좌클릭 드래그 또는 휠 버튼 드래그로 팬) |
| `K` | 재생 / 정지 |
| `I` | Inspire — 샘플 미디어와 룩 함께 바꾸기 |
| `S` / `Shift+S` | Shuffle — 켜진 효과 설정 섞기 (한 번에 Undo) |
| `Shift+R` | Remix — 효과 1~3개 조합 고르기 (한 번에 Undo) |
| `\` | 탐색기 너비 전환 (292px ↔ 72px 콤팩트 레일) |
| `A` | Audio / Motion 드로어 |
| `B` | 전체 효과 ON / OFF (원본 보기) |
| `?` | 단축키 안내 |
| `[` / `]` | 브러시 크기 줄이기 / 키우기 (`Alt` + 우클릭 드래그로 실시간 조절) |
| `1` / `2` / `3` / `4` | Studio / Flow / 미디어 / MCP |
| `←` / `→` | 1프레임 뒤로 / 앞으로 (Export FPS 기준) |
| `Shift + ←` / `Shift + →` | 5프레임 뒤로 / 앞으로 |
| 좌클릭 드래그 | Flow 빈 곳에서 박스 선택, 선택한 노드 위에서 함께 이동. Shift + 드래그로 선택 추가, Shift + 클릭으로 개별 선택 전환 |
| `Tab` | Flow에서 Graph Only → Split View → Backdrop |
| `R` / `F` / `0` | Flow에서 Auto Arrange / 전체 그래프 맞춤 / 100% 줌 리셋 |
| `Ctrl/⌘+D` / `Delete` | Flow 노드 복제 / 선택한 노드·브랜치 삭제 |
| `Ctrl/⌘+Z` / `Ctrl/⌘+Shift+Z` 또는 `Ctrl/⌘+Y` | Undo / Redo |

<p align="center"><img src="docs/screenshots/shortcuts.webp" width="860" alt="? 단축키 안내 — Space·\·Shift+S·Shift+R·K와 Flow 단축키가 정리된 시트"></p>

`npm run test:sync`는 두 브라우저 세션에서 Supabase SDK를 실행하고 Auth, Postgres REST, Storage 응답을 모의 처리합니다. 운영 프로젝트의 공급자 로그인과 RLS 정책은 별도로 확인해야 합니다.

## 게스트 모드

로그인하지 않은 게스트는 **새로고침하면 편집 중이던 문서가 초기화**됩니다(노드·마스크·셰이더 옵션 등). 대신 `My Looks`, 미디어 라이브러리, 언어·분할 비율 같은 UI 설정은 그대로 남습니다. 로그인하면 계정 기준으로 문서가 자동 저장·복원되고 라이브러리가 동기화됩니다.

## MCP (AI 에이전트 연동)

상단 **MCP** 탭에서 Claude Code, Codex, Claude Desktop을 선택하면 명령어 또는 설정 JSON을 복사합니다. Cursor, Windsurf 등은 **Other**에서 설정 예시를 확인하세요. 클라이언트가 출력한 페어링 URL을 열거나 Endpoint에 붙여 넣고 **Connect**를 누르면 이 탭에 연결됩니다.

- [fract-mcp](packages/fract-mcp)는 로컬 WebSocket(`127.0.0.1:7317`)과 stdio를 사용합니다. 브라우저는 Connect를 누를 때만 브리지 코드를 불러옵니다. 페어링 토큰은 URL fragment(`#mcp=…&t=…`)로 전달되며 앱이 즉시 주소창에서 지웁니다.
- 도구 47개로 그래프, 셰이더, 마스크, 오디오 신호, 룩 마커, 문서 기록을 편집합니다. `fract_render_look_comparison`으로 최대 네 가지 룩을 비교하고 `fract_apply_look_recipe`로 선택한 구성을 한 번에 적용할 수 있습니다.
- [설정 방법과 레시피 예시](packages/fract-mcp/README.md)에서 전체 도구와 리소스, 프롬프트를 확인하세요.

## 브라우저 지원

WebGL2가 필요합니다. MP4와 WebM 내보내기는 WebCodecs(`VideoEncoder`)를 쓰므로 Chrome / Edge 계열을 권장합니다. 개발 중 검증은 데스크톱 Chrome에서만 했습니다.

## 배포

빌드 결과는 상대 경로(`base: './'`)를 쓰는 순수 정적 파일이라 어느 정적 호스팅에나 올릴 수 있습니다.

- **GitHub Pages** — `.github/workflows/deploy.yml` 이 `main` 브랜치 푸시마다 빌드해 배포합니다. 저장소 Settings → Pages → Source 를 **GitHub Actions** 로 한 번 바꿔 주세요.
- **Vercel / Netlify** — 저장소를 연결하면 됩니다. Build command `npm run build`, output directory `dist`.

## 구조

```
src/
  engine/   WebGL2 렌더러, 쿼드트리, 트래커, 오디오 FFT, 내보내기
  fx/       효과 정의, 마스크 파라미터, GLSL
  state/    zustand 스토어(문서 + undo/redo), 프리셋, 60Hz 런타임 값
  ui/       상단 바, 룩 탐색기, 인스펙터, 스테이지, 타임라인, Flow 뷰
public/samples/   기본 샘플 이미지 34장 + 샘플 영상 4편
docs/screenshots/  README용 화면 캐처 (WebP, 1440×900)
packages/fract-mcp/  로컬 MCP 서버(stdio) + 127.0.0.1 WebSocket 브릿지
```

렌더 루프는 `requestAnimationFrame` 과 ref 로 React 와 분리되어 돌고, 타임라인·FFT 같은 60Hz 값은 React 상태를 거치지 않습니다.

## 샘플 이미지 · 영상

기본 샘플 34장은 FRACT 용으로 생성한 오리지널 이미지, 영상 4편은 같은 파이프라인으로 만든 6~25초 무음 클립입니다(오디오 트랙 없이 H.264 `yuv420p` · CRF 24 · `+faststart` 로 웹 재생용 인코딩). 파일 목록은 [public/samples/CREDITS.md](public/samples/CREDITS.md) 를 참고하세요.

## 라이선스

GNU Affero General Public License v3.0 (**AGPL-3.0**). 전문은 [LICENSE](LICENSE) 에 있습니다.

Copyright (C) 2026 임성진 / cheapbutsimilar
