# fract-mcp

FRACT 스튜디오를 AI 에이전트(Claude Code · Codex · Pickle 등 MCP 클라이언트)의 손으로 조작하는 로컬 브릿지입니다.

브라우저에 배포된 FRACT 는 그 자체로 MCP 서버가 될 수 없습니다. 그래서 이 패키지가

1. **stdio MCP 서버**가 되어 에이전트의 도구 호출을 받고,
2. **127.0.0.1 WebSocket 브릿지**(기본 `ws://127.0.0.1:7317/bridge`)를 열어,
3. 사용자가 열어 둔 **FRACT 탭이 클라이언트로 접속**해 실제 문서를 바꿉니다.

브라우저 쪽 브리지는 FRACT 의 `Console` 탭에서 `Connect` 를 누를 때만 로드됩니다(소켓·폴링 0).

## 실행

```bash
npx fract-mcp
```

출력되는 페어링 URL(`https://cheapbutsimilar.github.io/fract/#mcp=…&t=…`)을 브라우저에서 열고
Console 탭에서 **Connect** 를 한 번 누르면 연결됩니다. 토큰은 URL fragment 로만 전달되고 앱이 즉시 주소창에서 지웁니다.

MCP 클라이언트 등록:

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

## 도구 (1단계 9종)

| 도구 | 하는 일 |
|---|---|
| `fract_get_state` | 문서·소스·UI·런타임 요약 (verbose 면 파라미터까지) |
| `fract_list_looks` | 룩 카탈로그(69개) 조회 |
| `fract_load_sample` | 내장 샘플 이미지 34 · 영상 4 로드 |
| `fract_apply_look` | 룩 적용(노드·파라미터 교체) |
| `fract_add_node` | stretch · typo · hud · shader 노드 추가 |
| `fract_set_param` | mix · kind · enabled · 색 · 숫자 파라미터(범위 클램프) |
| `fract_set_mask` | Effect Mask 모드·파라미터·브러시 패스 |
| `fract_connect_signal` | LFO·오디오·트래킹 신호 → 파라미터 |
| `fract_auto_arrange` | Flow 자동 정렬(줌·패닝은 유지) |

미디어 파일 로드/캡처/MP4 Export 는 2단계입니다.

## 보안

- `127.0.0.1` 바인딩, Origin 허용 목록(라이브 FRACT + localhost), 동시 1세션.
- 1회용 32바이트 토큰 → 연결 시 세션 토큰으로 회전. 원문은 출력 1회, 비교는 sha256 + `timingSafeEqual`.
- 메서드 화이트리스트 + zod 입력 검증. `eval`·임의 스크립트 실행 경로 없음.
- 서버는 상태를 저장하지 않습니다(문서의 진실은 브라우저 localStorage). 서버가 죽어도 스튜디오는 무손상.

## 개발

```bash
cd packages/fract-mcp
npm install
npm run build      # tsc → dist/
npm test           # 가짜 브리지로 도구 9종 왕복 (node --test)
```

레포 루트에서 진짜 브라우저 탭과 함께 도는 통합 테스트:

```bash
cd packages/fract-mcp && npm run build
cd ../.. && npm run test:mcp
```
