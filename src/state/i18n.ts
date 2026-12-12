// UI 언어 — 기본은 영어(글로벌 타깃), 한국어는 옵션. 저장된 선택(localStorage)이 없으면 en.
// 키는 한국어 원문 문자열 그대로다(컴포넌트에서 t('…') 로 감싸면 en 사전을 찾고, 없으면 원문 유지).
export type Lang = 'en' | 'ko';

const KEY = 'fract.lang';

export const readLang = (): Lang => {
  try {
    return localStorage.getItem(KEY) === 'ko' ? 'ko' : 'en';
  } catch {
    return 'en';
  }
};

export const writeLang = (l: Lang): void => {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* private mode — 저장만 건너뛴다 */
  }
};

/** 한국어 원문 → 영어. 값이 없으면 원문(한국어)을 그대로 쓴다 */
const DICT: Record<string, string> = {
  // ── 공통 ────────────────────────────────────────────────────────────
  취소: 'Cancel',
  완료: 'Done',
  마무리: 'Finishing',
  오디오: 'Audio',
  비디오: 'Video',
  '오디오 인코딩': 'Encoding audio',
  '초기화': 'Reset',
  '기본값': 'Defaults',
  '삭제': 'Delete',
  '복제': 'Duplicate',
  '연결됨': 'Wired',
  '레이어': 'Layer',
  '셰이더': 'Shader',
  '노드': 'Node',
  '분기': 'Branch',
  '정렬': 'Arrange',
  '위로 (먼저 적용)': 'Move up (applied first)',
  '아래로 (나중에 적용)': 'Move down (applied later)',
  '레이어 끄기': 'Turn layer off',
  '레이어 켜기': 'Turn layer on',
  '레이어 삭제': 'Delete layer',
  '패널 닫기': 'Close panel',
  '소스 없음': 'No source',
  '비어 있음': 'Empty',
  '교체': 'Replace',
  '업로드': 'Upload',
  '더블클릭: 기본값으로': 'Double-click: reset to default',
  '{a} 켜기': 'Turn {a} on',

  // ── TopBar ──────────────────────────────────────────────────────────
  '인트로 다시 보기': 'Back to intro',
  'FRACT — 인트로 다시 보기': 'FRACT — back to intro',
  '렌더 루프 프레임레이트 / 프레임당 CPU 시간': 'Render loop frame rate / CPU time per frame',
  축소: 'Zoom out',
  '화면 맞춤으로': 'Fit to screen',
  확대: 'Zoom in',
  'Before / After 비교 ( \\ )': 'Before / After compare ( \\ )',
  '실행 취소 (Ctrl+Z)': 'Undo (Ctrl+Z)',
  '다시 실행 (Ctrl+Shift+Z)': 'Redo (Ctrl+Shift+Z)',
  '전체 효과 켜기/끄기 (B)': 'Master effect on/off (B)',
  '효과 OFF · 원본 표시 중': 'Effects off — showing the original',
  '언어 · Language': 'Language · 언어',
  EN: 'EN',
  KO: 'KO',

  // ── ActionBar ───────────────────────────────────────────────────────
  '이미지 · 영상 · 오디오 업로드': 'Upload image · video · audio',
  '샘플과 룩을 함께 바꾸기 (I)': 'New sample + look (I)',
  '룩 · 시드 섞기 (S)': 'Shuffle look · seed (S)',
  '셰이더 노드 추가': 'Add a shader node',
  '그래프 전체 보기': 'Fit the whole graph',
  '일시정지 (Space)': 'Pause (Space)',
  '재생 (Space)': 'Play (Space)',
  '타임라인 · 24밴드 EQ 패널 (A)': 'Timeline · 24-band EQ panel (A)',

  // ── Stage · Dropzone ────────────────────────────────────────────────
  '픽셀을 늘리고, 추적하고,': 'Stretch the pixels, track them,',
  '빛으로 다시 그립니다': 'and redraw them in light',
  'PNG · JPG · MP4 · WebM 을 여기로 끌어다 놓으세요.': 'Drag a PNG · JPG · MP4 · WebM here.',
  '파일은 브라우저 밖으로 나가지 않습니다.': 'Your files never leave the browser.',
  '파일 선택': 'Choose file',
  '샘플 이미지': 'Sample images',
  '샘플: {a}': 'Sample: {a}',
  'Before / After 분할선': 'Before / After split handle',
  '셀 편집': 'Cell menu',
  '원본 고정': 'Pin original',
  '원본 고정 해제': 'Unpin original',
  '스트레치 방향 반전 (H↔V)': 'Flip stretch direction (H↔V)',
  '추가 분할': 'Split again',
  '탐색기 펼치기': 'Show the look browser',
  '탐색기 접기': 'Hide the look browser',
  '펜 모드 · 드래그해서 림라이트 패스를 그리세요': 'Pen mode · drag to draw a rim-light path',
  '이미지 · 영상 · 오디오를 놓으세요': 'Drop an image, video or audio file',
  '이미지나 영상을 불러오면 여기에 결과가 보입니다': 'Load an image or video to see the result here',

  // ── LeftPanel ───────────────────────────────────────────────────────
  '이름 · 이펙트 · 태그 (예: ascii, 글리치)': 'Name · effect · tag (e.g. ascii, glitch)',
  '룩 검색': 'Search looks',
  '검색어 지우기': 'Clear search',
  '일치하는 룩이 없습니다': 'No matching looks',
  '필터 초기화': 'Reset filters',

  // ── Inspector · panels ──────────────────────────────────────────────
  'Quadtree 다시 분할': 'Re-split quadtree',
  '현재 프레임으로 다시 분할': 'Re-split with the current frame',
  '다시 분할 · Analyze': 'Re-split · Analyze',
  '시드 잠금': 'Lock seed',
  '시드 잠금 해제': 'Unlock seed',
  '세분화 복잡도': 'Subdivision Complexity',
  '그리드 밀도': 'Grid Density',
  '스트레치 강도': 'Stretch Strength',
  '스트레치 밸런스': 'Stretch Balance',
  '재배열 · 반복 오프셋': 'Rearrange · Repeat Offset',
  '키네틱 드리프트': 'Kinetic Drift',
  '캔버스의 셀을 클릭하면 원본 고정 · 방향 반전(H↔V) · 추가 분할을 적용할 수 있습니다.':
    'Click a cell on the canvas to pin the original, flip the stretch direction (H↔V) or split it again.',
  '그리드 와이어프레임': 'Grid Wireframe',
  '선 두께': 'Line Width',
  '선 불투명도': 'Line Opacity',
  '선 색상': 'Line Color',
  '블록 인덱스 (1-, 2-)': 'Block Index (1-, 2-)',
  '단어 자동 배치': 'Auto-place Words',
  '단어 밀도': 'Word Density',
  '글자 크기': 'Text Size',
  '글자 색상': 'Text Color',
  '솔리드 하이라이트 바': 'Solid Highlight Bars',
  '바 밀도': 'Bar Density',
  '바 색상': 'Bar Color',
  '커스텀 단어장': 'Custom word list',
  '한 줄에 한 단어 (한/영/일)': 'One word per line (KO / EN / JP)',
  '줄바꿈 또는 쉼표로 구분 · 한국어 / English / 日本語': 'Separate with line breaks or commas · 한국어 / English / 日本語',
  임계값: 'Threshold',
  '어두운 영역 추적': 'Track dark areas',
  '최소 블롭 크기': 'Min Blob Size',
  '최대 블롭 수': 'Max Blobs',
  'EMA 스무딩': 'EMA Smoothing',
  '박스 스타일': 'Box Style',
  '블롭 연결선': 'Blob Link',
  'HUD 색상': 'HUD Color',
  '블룸 · 글로우': 'Bloom · Glow',
  'X / Y 좌표': 'X / Y Coords',
  '신뢰도 (CONF)': 'Confidence (CONF)',
  '텍스트 크기': 'Text Size',
  '셰이더 켜기': 'Turn the shader on',
  '그리는 중 · 완료': 'Drawing · Done',
  '캔버스에 패스 그리기': 'Draw a path on the canvas',
  '패스 모두 지우기': 'Clear all paths',
  '펜 두께': 'Pen Width',
  '패스 {n}개 · 캔버스를 클릭·드래그하면 그 궤적을 따라 림라이트가 투사됩니다.':
    '{n} paths · click-drag the canvas and the rim light follows that path.',
  '리듬 (오디오 없을 때)': 'Rhythm (no audio)',
  '키네틱 루프 길이': 'Kinetic Loop Length',
  '루프당 스텝': 'Steps per Loop',
  '오디오 없음 · LFO 리듬 사용': 'No audio · using the LFO rhythm',
  '감도': 'Gain',
  'Audio / Motion 패널 열기': 'Open the Audio / Motion panel',
  '위에서 아래 순서로 적용됩니다. 순서를 바꾸면 같은 엔진 조합으로도 전혀 다른 룩이 나옵니다. Flow 탭에서 노드로도 편집할 수 있습니다.':
    'Layers apply top to bottom. Reorder them and the same engines produce a completely different look. You can also edit them as nodes in the Flow tab.',
  '소스 비우기': 'Clear the source',
  '아직 소스가 없습니다. 파일을 끌어다 놓거나 Inspire 를 눌러 보세요.': 'No source yet. Drop a file here or press Inspire.',
  '배경 (투명 영역)': 'Background (transparent area)',
  '재생 / 일시정지': 'Play / Pause',
  '실행 취소 / 다시 실행': 'Undo / Redo',
  'Before / After 비교': 'Before / After compare',
  'Audio / Motion 패널': 'Audio / Motion panel',
  '전체 효과 켜기/끄기': 'Master effect on/off',
  'FRACT — 100% 클라이언트 사이드 WebGL2. 업로드한 파일은 브라우저 밖으로 나가지 않습니다. 기본 샘플 34종은 FRACT 용으로 생성한 오리지널 이미지입니다.':
    'FRACT — 100% client-side WebGL2. Uploaded files never leave the browser. All 34 built-in samples are original images generated for FRACT.',

  // ── ExportPopover ───────────────────────────────────────────────────
  '길이 (초)': 'Length (sec)',
  '영상 오디오': 'video audio',
  'SVG 벡터화': 'Vectorizing SVG',
  'MP4 준비': 'Preparing MP4',
  '무음 · 이 브라우저에서 오디오 인코딩 불가': 'silent · this browser cannot encode audio',
  '무음(오디오 트랙 없음)': 'silent (no audio track)',
  '내보내기를 취소했습니다': 'Export cancelled',
  '내보내기 실패: {e}': 'Export failed: {e}',
  ' · GPU 한계로 축소': ' · scaled down to the GPU limit',
  '편집 가능한 벡터 — 그리드선 · 타이포 · 슬라이스가 각각 그룹으로 분리됩니다. 스트레치 슬라이스는 그라디언트 사각형으로, 셰이더 결과는 별도 래스터 레이어로 들어갑니다.':
    'Editable vector — grid lines, typography and slices each become their own group. Stretch slices become gradient rectangles and the shader result is placed on a separate raster layer.',
  ' · 소스 {fps} fps': ' · source {fps} fps',
  ' · 소스 FPS 미측정(재생하면 측정)': ' · source FPS not measured yet (measured on playback)',
  '무음 · 오디오 트랙이 없습니다': 'Silent · no audio track',
  '⚠ 이 브라우저는 AAC 인코딩을 지원하지 않아 Opus 로 저장됩니다. ': '⚠ This browser cannot encode AAC, so the file is saved with Opus. ',
  '⚠ 이 브라우저는 오디오 인코딩을 지원하지 않아 무음으로 저장됩니다.': '⚠ This browser cannot encode audio, so the file is saved silent.',
  'AAC 로 저장하고, 브라우저가 AAC 인코딩을 지원하지 않으면 Opus 로 저장됩니다.':
    'Saved as AAC, or as Opus when the browser cannot encode AAC.',
  '오프스크린에서 한 프레임씩 순차 렌더 → WebCodecs 인코딩. 화면 녹화가 아니라서 프레임 드랍이 없습니다.':
    'Renders frame by frame offscreen, then encodes with WebCodecs. Nothing is screen-recorded, so no frames drop.',
  ' ⚠ 이 브라우저는 WebCodecs 를 지원하지 않습니다.': ' ⚠ This browser does not support WebCodecs.',
  '먼저 이미지나 영상을 불러오세요': 'Load an image or video first',
  'MP4 저장 완료 · {w}×{h} · {n}프레임 @ {fps}fps · {audio}': 'MP4 saved · {w}×{h} · {n} frames @ {fps}fps · {audio}',
  '오디오 포함({codec})': 'with audio ({codec})',
  'PNG 렌더링': 'Rendering PNG',
  'JPG 렌더링': 'Rendering JPG',
  '효과 OFF 상태입니다 — 내보내기는 효과가 적용된 결과를 렌더합니다': 'Effects are off — export still renders the effect stack',

  // ── Timeline ───────────────────────────────────────────────────────
  '타임라인 스크럽': 'Timeline scrub',
  '24밴드 EQ. 드래그해서 밴드별 게인을 조절, 더블클릭으로 초기화': '24-band EQ. Drag to set each band gain, double-click to reset',
  '오디오 제거': 'Remove audio',
  'MP3 / WAV 불러오기': 'Load MP3 / WAV',

  // ── Flow ───────────────────────────────────────────────────────────
  '노드 빠르게 추가 (빈 곳 더블클릭)': 'Quick-add a node (double-click empty space)',
  '같은 소스에서 갈라지는 비교용 분기': 'A parallel branch from the same source, for comparing',
  '화면에 맞추기 (F)': 'Fit to screen (F)',
  '100% 줌 리셋 (0)': 'Reset to 100% zoom (0)',
  '우클릭 메뉴 · 빈 곳 더블클릭 빠른 추가 · 포트를 끌어 연결': 'Right-click for the menu · double-click empty space to quick-add · drag ports to connect',
  'Space / 휠 클릭 드래그 이동 · 휠 줌 · Del 삭제 · Ctrl D 복제': 'Space / middle-drag to pan · wheel to zoom · Del to delete · Ctrl D to duplicate',
  '이미지 입력 — 출력 포트를 여기로 끌어 연결': 'Image input — drag an output port here to connect',
  '이미지 출력 — 끌어서 다른 노드 입력에 연결': 'Image output — drag to another node input',
  '{a} 신호 — 다른 노드 카드로 끌어 파라미터에 연결': '{a} signal — drag onto another node card to wire it to a parameter',
  '노드 메뉴': 'Node menu',
  '실시간 변조값': 'Live modulated value',
  'Audio · TrackingHUD 신호 포트를 이 카드로 끌어 파라미터에 연결': 'Drag an Audio · TrackingHUD signal port onto this card to wire it to a parameter',
  '와이어 해제': 'Remove wire',
  '노드 빠르게 추가': 'Quick-add a node',
  '노드 검색 (ascii, glow, dither…)': 'Search nodes (ascii, glow, dither…)',
  '노드 검색': 'Search nodes',
  '노드 목록': 'Node list',
  '일치하는 노드가 없습니다': 'No matching nodes',
  '↑↓ 이동 · ENTER 추가 · ESC 닫기': '↑↓ move · ENTER add · ESC close',
  '메뉴': 'Menu',
  '소스 출력 — 빈 곳에 놓으면 새 분기(병렬 비교)': 'Source output — drop it on empty space to create a new branch (parallel compare)',
  'LFO 합성': 'LFO synth',
  '분기 이름': 'Branch name',
  '이 분기를 메인 체인과 맞바꿉니다': 'Swap this branch with the main chain',
  '메인으로 승격': 'Promote to main',
  '분기 삭제': 'Delete branch',
  '새 분기 (병렬 비교)': 'New branch (parallel compare)',
  '노드 추가': 'Add node',
  '미디어 업로드 / 교체': 'Upload / replace media',
  '자동 정렬': 'Auto-arrange',
  '화면에 맞추기 (Fit)': 'Fit to screen',
  '오디오 불러오기': 'Load audio',
  '바이패스 (끄기)': 'Bypass (off)',
  '활성화 (켜기)': 'Enable (on)',
  '연결 끊기': 'Disconnect',
  '여기서 분기 (비교)': 'Branch here (compare)',
  '이 노드에는 신호를 연결할 파라미터가 없습니다': 'This node has no parameter to wire a signal to',
  '{a} → 파라미터': '{a} → parameter',
  '새 분기에 넣을 노드': 'Node for the new branch',
  '이 뒤에 이어 붙일 노드': 'Node to append after this',
  '미니맵 — 클릭하거나 끌어서 이동': 'Minimap — click or drag to move',
  '노드 빠르게 추가 메뉴': 'Quick add node',

  // ── Intro ───────────────────────────────────────────────────────────
  'FRACT 소개': 'About FRACT',
  '키네틱 픽셀': 'Kinetic Pixels',
  '쿼드트리 분할과 그리드 스트레치를 매 프레임 다시 계산합니다.': 'Quadtree splits and grid stretches recomputed every frame.',
  '오디오 리액티브': 'Audio Reactive',
  '저음과 고음이 픽셀과 파라미터를 직접 흔듭니다.': 'Bass and treble drive the pixels and parameters directly.',
  '모션 트래킹': 'Motion Tracking',
  '움직임을 따라붙는 브래킷과 라벨로 HUD를 입힙니다.': 'Brackets and labels that stick to motion, worn as a HUD.',
  'Flow 2.0 노드 합성': 'Flow 2.0 Node Compositing',
  '분기와 모듈레이션 와이어로 이펙트를 자유롭게 엮습니다.': 'Branches and modulation wires let you weave effects freely.',
  '소리와 움직임에 반응하는 픽셀을,': 'Pixels that answer sound and motion,',
  '실시간으로 조각합니다.': 'sculpted in real time.',
  'ENTER. — 스튜디오로 들어가기': 'ENTER. — enter the studio',
  '키로 바로 입장': 'or press Enter to step in',
  '움직이고 눌러 보세요 — 픽셀이 반응합니다': 'Move and click — the pixels respond',

  // ── 샘플·룩 ─────────────────────────────────────────────────────────
  '셀 밝기를 문자·블록·바이너리·매트릭스 글리프로': 'Turns cell brightness into glyphs — ASCII, blocks, binary, braille',  '엣지·알파·펜 패스를 따라 흐르는 네온 역광': 'Neon backlight that runs along edges, alpha and pen paths',
  '방향성 그림자와 바닥 반사': 'Directional shadow with floor reflection',
  '2~3톤 임계값 팝/펑크 컬러 분리': 'Two/three-tone threshold split for pop and punk color',
  '하이라이트와 섀도우를 서로 다른 비트맵으로': 'Highlights and shadows get different bitmaps',
  '명암을 높이맵으로 읽는 흐르는 크롬': 'Flowing chrome that reads luminance as a height map',
  '열화상 팔레트와 잔열 트레일': 'Thermal palette with lingering heat trails',
  '반전·솔라라이즈·채널 분리의 사이키델릭': 'Psychedelic inversion, solarization and channel splits',
  '스캔라인·색수차·필름 그레인': 'Scanlines, chromatic aberration and film grain',
  '박자에 맞춰 터지는 블록 변위·RGB 분리·스캔라인 찢김': 'On-beat block displacement, RGB splits and scanline tearing',
  '매크로블록 모션 스미어 · 피드백 트레일 · 에코': 'Macroblock motion smear · feedback trails · echo',
  '벽돌 격자 · 원형 스터드 · 클래식 레고 팔레트': 'Brick grid · round studs · classic LEGO palette',
  '원본·이전 프레임·단색 레이어를 블렌드 모드와 마스크로 섞어 비교': 'Blends the original, the previous frame or a solid layer with modes and masks',
  '회전 스크린 망점 · CMYK 인쇄 · LED 도트': 'Rotated screen dots · CMYK print · LED dots',
  '하이라이트만 골라 번지는 소프트 글로우와 아나모픽 스트릭': 'Soft glow that blooms only highlights, plus anamorphic streaks',
  '만화경·미러·폴라 타일 대칭 변형, 트래킹 중심을 따라 회전': 'Kaleidoscope, mirror and polar tiling that rotates around the tracked center',
  '픽셀 블록 모자이크 · 픽셀아트 팔레트 · 타일 베벨': 'Pixel-block mosaic · pixel-art palette · tile bevel',
  'Bayer·블루노이즈 순서 디더와 오차 확산(GPU 근사) 팔레트': 'Bayer and blue-noise ordered dithering with GPU-approximated error diffusion',
  '루마를 2~3색 그라디언트로 매핑하는 듀오톤·포스터 그레이딩': 'Maps luminance onto two or three color gradients — duotone and poster grading',
  '윤곽 잉크선과 크로스 해칭, 종이 질감의 손그림 스케치': 'Contour ink lines, cross hatching and hand-drawn paper texture',
  '미러볼 시퀸 타일 · 반짝임 · 색 번짐 글로우': 'Mirror-ball sequin tiles · sparkle · color-bleed glow',
  '스펙트럼 색수차와 배럴·핀쿠션 렌즈 왜곡': 'Spectral chromatic aberration with barrel and pincushion distortion',
  '휘도 구간 마스크 안을 방향선 따라 실시간 정렬': 'Sorts inside a luminance mask along a direction, live',
  '골유리·유리블록·액체·렌즈 버블 굴절과 분산': 'Ribbed glass, glass block, liquid and lens-bubble refraction with dispersion',
  'Floyd–Steinberg (근사)': 'Floyd–Steinberg (approx.)',
  '쿼드트리 셀 단위 픽셀 스트레치': 'Pixel stretch per quadtree cell',
  '스위스 타이포 와이어프레임·단어·바': 'Swiss typography wireframe, words and bars',
  '움직임·밝기 추적 HUD — Motion / Track X·Y 신호 출력': 'Motion and brightness tracking HUD — outputs Motion / Track X·Y signals',

  // ── 새 ASCII 옵션 ───────────────────────────────────────────────────
  'Braille (⣿⠿⠇⠃)': 'Braille (⣿⠿⠇⠃)',
  'Trace Edges': 'Trace Edges',
  'Auto Levels': 'Auto Levels',
  '점자 모드': 'Braille mode',

  // ── 내보내기 오류 · 상태 ─────────────────────────────────────────────
  '내보낼 소스가 없습니다': 'Nothing to export',
  '이미지 인코딩 실패': 'Image encoding failed',
  'GPU 컨텍스트가 손실되어 내보내기를 중단했습니다 — 복구된 뒤 다시 시도해 주세요':
    'The GPU context was lost, so the export stopped — try again once it is restored',
  '내보내기용 WebGL 컨텍스트를 만들 수 없습니다 ({e})': 'Could not create a WebGL context for the export ({e})',
  '{fmt} 저장 완료 · {w}×{h}': '{fmt} saved · {w}×{h}',
  'SVG 저장 완료 · 슬라이스 {n}개': 'SVG saved · {n} slices',
  '비디오 디코딩 오류로 내보내기를 중단했습니다': 'Stopped the export because of a video decoding error',
  '비디오 프레임을 불러오지 못했습니다 ({t}s 시크 응답 없음)': 'Could not load the video frame (no seek response at {t}s)',
  '{label} 인코더가 응답하지 않습니다': 'The {label} encoder is not responding',
  '이 브라우저는 WebCodecs(VideoEncoder)를 지원하지 않습니다': 'This browser does not support WebCodecs (VideoEncoder)',
  '지원되는 비디오 인코더(H.264/VP9/AV1)를 찾지 못했습니다': 'No supported video encoder (H.264/VP9/AV1) was found',
  '프레임 {i} / {n}': 'Frame {i} / {n}',
  'Opus 오디오는 QuickTime·Final Cut·Premiere 등에서 인식되지 않을 수 있습니다 (Chrome·Firefox·VLC 에서는 재생됨)':
    'Opus audio may not be recognised by QuickTime, Final Cut or Premiere (it plays in Chrome, Firefox and VLC)',
  'WebGL2 를 사용할 수 없는 브라우저입니다': 'This browser cannot use WebGL2',
  '지원하지 않는 파일 형식입니다 (PNG · JPG · MP4 · WebM · MP3 · WAV)': 'Unsupported file type (PNG · JPG · MP4 · WebM · MP3 · WAV)',
  '파일을 열 수 없습니다: {name}': 'Could not open the file: {name}',
  'GPU 컨텍스트 손실 — 복구 중…': 'GPU context lost — recovering…',
  'GPU 컨텍스트를 복구하지 못했습니다 — 페이지를 새로고침해 주세요': 'Could not restore the GPU context — please reload the page',
  'GPU 컨텍스트가 복구되었습니다': 'GPU context restored',
  '샘플을 불러오지 못했습니다': 'Could not load the sample',
  '셰이더 레이어는 최대 {n}개까지 쌓을 수 있습니다': 'You can stack up to {n} shader layers',
  '기본 레이어는 삭제 대신 끕니다(바이패스)': 'Core layers are bypassed instead of deleted',
  '오디오 포함 · {name}': 'with audio · {name}',
  '렌더링': 'rendering',
  '이펙트': 'Effect',
  'Export 결과': 'Export result',
  'Studio 캔버스에 패스 그리기': 'Draw a path on the Studio canvas',
  '{a} 바이패스': 'Bypass {a}',
  '{a} 활성화': 'Enable {a}',
  '100% 줌 리셋': 'Reset to 100% zoom',
};

/* eslint-disable no-unused-vars */
let getter: () => Lang = () => 'en';
/* eslint-enable no-unused-vars */

/** 스토어가 자기 lang 을 알려 준다(순환 import 없이 현재 언어를 읽기 위해) */
export const bindLang = (fn: () => Lang): void => {
  getter = fn;
};

export const tr = (ko: string, lang: Lang): string => (lang === 'ko' ? ko : (DICT[ko] ?? ko));

/** 현재 언어(스토어가 bindLang 으로 알려 준다) */
export const getLang = (): Lang => getter();

/** 현재 언어로 번역 (React 밖: 스토어 액션·엔진·내보내기) */
export const T = (ko: string): string => tr(ko, getter());

/** {name} 자리표시자를 채워 번역 */
export const tf = (ko: string, vars: Record<string, string | number>): string =>
  T(ko).replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

/** 한국어 문자열에 영어 대응이 있는가(개발 확인용) */
export const hasEn = (ko: string): boolean => ko in DICT;
