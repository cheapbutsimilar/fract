# fract-mcp

FRACT 스튜디오를 AI 에이전트(Claude Code · Codex · Pickle 등 MCP 클라이언트)의 손으로 조작하는 로컬 브릿지입니다.

브라우저에 배포된 FRACT 는 그 자체로 MCP 서버가 될 수 없습니다. 그래서 이 패키지가

1. **stdio MCP 서버**가 되어 에이전트의 도구 호출을 받고,
2. **127.0.0.1 WebSocket 브릿지**(기본 `ws://127.0.0.1:7317/bridge`)를 열어,
3. 사용자가 열어 둔 **FRACT 탭이 클라이언트로 접속**해 실제 문서를 바꿉니다.

브라우저 쪽 브리지는 FRACT 의 `MCP` 탭에서 `Connect` 를 누를 때만 로드됩니다(소켓·폴링 0).

## 실행

[`fract-mcp`](https://www.npmjs.com/package/fract-mcp)는 npm에 배포되어 있습니다. Node.js 20 이상에서 다음 명령으로 실행할 수 있습니다.

```bash
npx -y fract-mcp
```

출력되는 페어링 URL(`https://cheapbutsimilar.github.io/fract/#mcp=…&t=…`)을 브라우저에서 열고
MCP 탭에서 **Connect** 를 한 번 누르면 연결됩니다. 토큰은 URL fragment 로만 전달되고 앱이 즉시 주소창에서 지웁니다.

HTTPS에서 Chrome이 연결을 차단하거나 코드 1006으로 연결이 끊기면 사이트 권한에서 **로컬 네트워크 액세스(Local Network Access)** 를 허용하고 로컬 브리지가 실행 중인지 확인하세요.

FRACT의 MCP 탭에서 클라이언트를 선택하면 아래 명령이나 설정을 복사합니다.

```bash
claude mcp add fract -- npx -y fract-mcp
codex mcp add fract -- npx -y fract-mcp
```

`claude_desktop_config.json`:

```json
{ "mcpServers": { "fract": { "command": "npx", "args": ["-y", "fract-mcp"] } } }
```

## 옵션

| 옵션 | 기본 | 설명 |
|---|---|---|
| `--port <n>` | `7317` | 브릿지 포트. 사용 중이면 임의 포트로 자동 재시도 |
| `--host <addr>` | `127.0.0.1` | 바인딩 주소 (외부 노출 금지) |
| `--token <str>` | 랜덤 32B | 페어링 토큰 고정(자동화·테스트) |
| `--allowed-origin <url>` | — | 추가 허용 Origin (여러 번 사용) |
| `--app <url>` | 라이브 FRACT | 페어링 URL 의 앱 주소 |
| `--quiet` | off | 안내 출력 최소화 |

## 도구 47종

아래 이름 앞에 `fract_`를 붙여 호출합니다. `fract_get_state`에서 노드 ID와 브랜치 ID, 재생 시각을 먼저 확인하세요. `verbose: true`는 파라미터와 색상도 보여 줍니다.

| 작업 | 도구 |
|---|---|
| 문서와 소스 확인 | `get_state`, `list_looks`, `list_shader_catalog`, `load_sample` |
| 주 소스 생성 | `set_procedural_source`, `randomize_source` |
| 노드 편집 | `add_node`, `remove_node`, `reorder_node`, `toggle_node`, `duplicate_node`, `set_node_mix` |
| Flow | `add_branch`, `set_branch_blend`, `set_flow_preview_mode`, `auto_arrange_flow`, `auto_arrange` |
| 파라미터 | `set_param`, `set_shader_params`, `set_grid_stretch`, `set_tracking_hud`, `set_typography` |
| 오디오와 LFO | `set_lfo`, `list_modulators`, `add_modulator`, `remove_modulator`, `connect_signal` |
| 타임라인 | `seek`, `play_pause`, `set_still_duration`, `list_look_markers`, `add_look_marker`, `remove_look_marker` |
| 마스크와 펜 | `set_mask`, `set_mask_params`, `invert_mask`, `add_pen_stroke`, `clear_pen_strokes` |
| 룩과 렌더링 | `apply_look`, `apply_look_recipe`, `render_still`, `render_look_comparison`, `save_my_look` |
| 문서와 기록 | `export_document_json`, `import_document_json`, `undo`, `redo` |

- `fract_set_procedural_source`에 `{"mode":"ascii3d","duration":5,"params":{"scene":"Text","text":"FRACT","depth":0.6}}` 또는 `{"mode":"hypnotic","params":{"preset":"Amethyst Facets"}}`을 전달하세요. `{"mode":"media"}`는 이전 미디어를 복원합니다. `fract://catalog`의 `proceduralSources`에서 전체 범위와 기본값을 확인할 수 있습니다.
- `fract_randomize_source`는 활성 생성기의 `locks.scene`, `locks.palette`, `locks.motion`을 따릅니다. `{"remix":true}`이면 움직임과 형태만 바꿉니다.
- `fract://state`, `fract://looks`, `fract://catalog` 리소스는 연결된 탭에서 매번 최신 JSON을 읽습니다. 카탈로그는 셰이더 43종과 Grid Stretch, TrackingHUD, Typography, 마스크의 키와 범위를 제공합니다.
- `magpie`, `afterglow`, `slipstream`, `codeveil`, `opaline`, `tremor`, `risograph`, `linocut`은 셰이더와 단일 효과 룩의 ID가 같습니다. `list_shader_catalog`의 `kind`로 설정 범위를 조회하고 `apply_look`의 `lookId`로 적용할 수 있습니다.
- `slitscan`과 `specimen`은 룩 없이 셰이더로만 제공합니다. `add_node`의 `kind`로 추가합니다.
- `pentone`은 `add_node`의 `kind`로 추가하거나, 인디고 × 아이보리 프리셋 룩 `resonance-pentone`으로 적용합니다.
- `fract/cinematic-grade`, `fract/audio-reactive`, `fract/cyberpunk-hud` 프롬프트로 시작할 수 있습니다.
- `fract_add_branch`를 인자 없이 호출하면 빈 병렬 브랜치가 만들어집니다. 응답의 `branchId`를 `fract_add_node`의 `chain`에 지정해 노드를 추가하세요. 브랜치의 마지막 노드를 삭제하면 브랜치도 사라집니다.
- `reorder_node`의 `index`는 현재 체인에서 0부터 셉니다. 메인 체인의 기본 레이어를 삭제하면 해당 레이어가 꺼집니다. `set_branch_blend`에 `branchId`, `mode`, `opacity`를 주면 해당 분기가 메인 위에 합성됩니다. 불투명도를 0으로 지정하면 비교 전용으로 돌아갑니다.
- `set_grid_stretch`, `set_tracking_hud`, `set_typography`는 인자 없이 읽고 `params`와 `enabled`로 변경합니다. `set_shader_params`의 `params`에는 숫자와 색상 키를 함께 넣을 수 있습니다. 범위를 벗어난 값은 일괄 변경 전체를 취소합니다. 기존 `set_param`은 숫자 값을 범위 안으로 조정합니다.
- `set_still_duration`의 `seconds`에는 0.5~180 또는 `"match_audio"`를 지정합니다. 마커의 `at`은 초 단위이며 같은 시각의 마커를 교체합니다.
- `export_document_json`의 `json` 문자열을 그대로 `import_document_json`에 전달합니다. 그래프, 마커, 정지 이미지 길이가 포함됩니다. 원본 미디어 파일은 별도입니다. `save_my_look`은 활성 라이브러리에 썸네일과 함께 새 항목을 저장하고, 로그인 중이면 라이브러리 동기화가 적용됩니다.

### 레시피 적용과 비교

`fract_apply_look_recipe`는 메인 체인을 한 번의 Undo로 복원할 수 있게 교체합니다. 다음 예시의 `light`는 레시피 안에서 쓰는 별칭입니다. 응답의 `nodeIds.light`가 이후 호출에 쓸 실제 노드 ID입니다.

```json
{
  "nodes": [
    { "kind": "duotone", "params": { "shadow": "#112244", "high": "#ff99cc" } },
    { "id": "light", "kind": "bloom", "mix": 0.6, "params": { "intensity": 0.9 },
      "mask": { "mode": "luma", "params": { "fxMin": 0.55 } } }
  ],
  "hud": { "shape": "reticle", "link": "chamfer", "showId": true },
  "lfo": { "wave": "Triangle", "speed": 0.5 },
  "modulators": [{ "source": "lfo", "nodeId": "light", "key": "mix", "amount": 0.25 }]
}
```

`fract_render_look_comparison`에 아래 인자를 주면 문서와 편집 기록을 유지하면서 같은 프레임에 후보 1~4개를 적용한 2×2 이미지를 받습니다. 후보로 `{ "label": "My look", "recipe": ... }`도 사용할 수 있습니다.

```json
{ "looks": ["duo-pop", "sunset-poster", "chrome-flow", "acid-bath"], "format": "jpeg" }
```

두 렌더링 도구 모두 MCP 이미지 콘텐츠를 반환합니다. `format`은 `png`, `jpeg`, `jpg`, `webp`이며 `scale`은 원본 기준 0.05~4배입니다. 스틸은 기본 1배, 비교는 기본 타일 긴 변 최대 720px입니다. 프레임은 긴 변 4096px 및 1200만 화소, 비교 시트는 1600만 화소, 브리지 메시지는 8 MiB까지 지원합니다. 용량 초과 시 배율을 줄이거나 JPEG를 선택하세요.

## 보안

- `127.0.0.1` 바인딩, Origin 허용 목록(라이브 FRACT + localhost), 동시 1세션.
- 1회용 32바이트 토큰 → 연결 시 세션 토큰으로 회전. 원문은 출력 1회, 비교는 sha256 + `timingSafeEqual`.
- 메서드 화이트리스트 + zod 입력 검증. `eval`·임의 스크립트 실행 경로 없음.
- 문서와 편집 기록은 브라우저가 관리합니다. 서버가 종료되면 연결만 끊깁니다.

## 개발

로컬 빌드는 저장소 루트에서 `claude mcp add fract -- node packages/fract-mcp/dist/cli.js`로 등록합니다. 다른 작업 폴더에서 실행할 때는 CLI의 절대 경로를 사용하세요.

```bash
cd packages/fract-mcp
npm ci
npm run build      # tsc → dist/
npm test           # 가짜 브리지로 도구와 리소스 검증 (node --test)
```

레포 루트에서 진짜 브라우저 탭과 함께 도는 통합 테스트:

```bash
cd packages/fract-mcp && npm run build
cd ../.. && npm run test:mcp
```
