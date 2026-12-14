// MCP 모드 — 로컬 fract-mcp 연결(페어링)과 실시간 MCP 호출 로그, 현재 FRACT 상태 인스펙터.
// 브리지(WebSocket·메서드)는 [Connect] 를 누를 때만 동적 import 되므로 이 화면을 열지 않으면 아무 부하도 없다.
import { ArrowLeftRight, Asterisk, Braces, Cable, Check, ChevronDown, Copy, Monitor, Plug, PlugZap, RefreshCw, SquareTerminal, Trash2, Unplug, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { APP_VERSION } from '../version';
import { consoleSnapshot, DEFAULT_ENDPOINT, readPairingFromLocation, useConsole } from '../mcp/consoleStore';
import { useT } from '../state/store';
import { Btn, cx, IconBtn } from './controls';

export function ConsoleModeIcon({ size = 15 }: { size?: number }) {
  return <SquareTerminal size={size} strokeWidth={1.8} />;
}

/** 상단 탭의 연결 표시등 — MCP 화면 밖(모든 모드)에서도 상태만 읽는다 */
export function useMcpStatus() {
  return useConsole((s) => s.status);
}

const desktopConfig = JSON.stringify({ mcpServers: { fract: { command: 'npx', args: ['-y', 'fract-mcp'] } } }, null, 2);
const pill = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-white/15 bg-s2 px-4 text-[13px] font-medium text-fg transition-colors hover:border-accent/70 hover:bg-s3 focus-visible:outline-accent';

function ClientSetup() {
  const t = useT();
  const [local, setLocal] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [toast, setToast] = useState('');
  const [fallback, setFallback] = useState('');
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async (text: string, next: string) => {
    window.clearTimeout(timer.current);
    setFallback('');
    try {
      await navigator.clipboard.writeText(text);
      setToast(t('복사했어요!') + ' ' + next);
      timer.current = window.setTimeout(() => setToast(''), 4500);
    } catch {
      setToast('');
      setFallback(text);
    }
  };
  const terminal = t('터미널에 붙여 넣고 실행하세요.');
  return (
    <section className="relative isolate overflow-hidden rounded-2xl border border-line2 bg-[#101113] px-5 py-6 sm:px-8">
      <svg aria-hidden="true" viewBox="0 0 500 260" className="pointer-events-none absolute -right-8 top-1/2 -z-10 hidden w-[480px] -translate-y-1/2 text-accent lg:block">
        <defs>
          <linearGradient id="mcp-grid">
            <stop stopColor="currentColor" stopOpacity="0" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".45" />
          </linearGradient>
        </defs>
        <g fill="none" stroke="url(#mcp-grid)" strokeWidth=".8">
          {Array.from({ length: 28 }, (_, i) => (
            <rect key={i} x={25 + i * 9} y={-24 + i * 2} width={306 - i * 4} height={306 - i * 4}
              transform={`rotate(${i * 2.5 - 30} ${178 + i * 7} 129)`} />
          ))}
        </g>
      </svg>
      <div className="mb-3 flex items-center gap-2 font-mono text-[10.5px] tracking-[.14em] text-accent">
        <Cable size={15} /> FRACT MCP
      </div>
      <h2 className="max-w-[660px] text-balance break-keep text-[24px] leading-[1.14] font-semibold tracking-[-.035em] text-fg sm:text-[32px]">
        {t('Claude · Codex · 다른 AI에서 FRACT 바로 제어하기')}
      </h2>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center rounded-full bg-accent text-accent-ink">
          <button type="button" className="flex h-10 items-center gap-2 rounded-l-full pr-3 pl-4 text-[13px] font-semibold hover:bg-white/25"
            onClick={() => void copy('claude mcp add fract -- ' + (local ? 'node packages/fract-mcp/dist/cli.js' : 'npx -y fract-mcp'), local ? t('FRACT 저장소 루트의 터미널에서 실행하세요.') : terminal)}>
            <Asterisk size={19} strokeWidth={2.5} /> Claude Code
          </button>
          <button type="button" aria-label={t('Claude Code 로컬 실행')} aria-pressed={local}
            className="flex h-10 items-center gap-1 rounded-r-full pr-3 font-mono text-[11px] hover:bg-black/10"
            onClick={() => setLocal(!local)}>
            <span className="border-l border-black/25 pl-2">{local ? 'node' : 'npx'}</span><ArrowLeftRight size={12} />
          </button>
        </div>
        <button type="button" className={pill} onClick={() => void copy('codex mcp add fract -- npx -y fract-mcp', terminal)}>
          <SquareTerminal size={16} /> Codex
        </button>
        <button type="button" className={pill} onClick={() => void copy(desktopConfig, t('claude_desktop_config.json에 붙여 넣으세요.'))}>
          <Monitor size={16} /> Claude Desktop
        </button>
        <button type="button" className={pill} aria-expanded={expanded} aria-controls="mcp-clients" onClick={() => setExpanded(!expanded)}>
          <Braces size={16} /> Cursor / Windsurf / Other <ChevronDown size={13} className={expanded ? 'rotate-180' : ''} />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs leading-relaxed text-fg2">
        {!local && <span>{t('fract-mcp는 npm에 배포되어 있습니다.')} <code className="select-text text-fg">npx -y fract-mcp</code></span>}
        {local ? t('로컬 모드에서는 packages/fract-mcp를 먼저 빌드하세요.') : t('클라이언트를 선택하면 명령어 또는 설정 JSON이 복사됩니다.')}
        <details className="max-w-full open:w-full">
          <summary className="w-fit cursor-pointer text-fg underline decoration-line2 underline-offset-4 hover:text-accent">
            {t('소스에서 직접 빌드하기')}
          </summary>
          <div className="mt-2 max-w-[680px] space-y-2 rounded-lg border border-line2 bg-app p-3">
            <p>{t('저장소 루트에서 빌드한 뒤 클라이언트에 로컬 서버를 등록하세요.')}</p>
            <pre className="overflow-x-auto font-mono text-[11px] text-fg select-text">{`npm ci --prefix packages/fract-mcp
npm run build --prefix packages/fract-mcp
claude mcp add fract -- node packages/fract-mcp/dist/cli.js
codex mcp add fract -- node packages/fract-mcp/dist/cli.js`}</pre>
            <p>{t('다른 폴더에서 실행할 때는 cli.js의 절대 경로를 사용하세요. JSON 설정에는 command로 node를, args에 절대 경로를 넣으세요.')}</p>
          </div>
        </details>
      </div>
      <div id="mcp-clients" hidden={!expanded} className="mt-4 max-w-[680px] rounded-xl border border-line2 bg-app p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="kx-label">mcpServers · JSON</span>
          <button type="button" className={pill} onClick={() => void copy(desktopConfig, t('클라이언트의 MCP 설정에 붙여 넣으세요.'))}>
            <Copy size={13} /> {t('JSON 복사')}
          </button>
        </div>
        <pre className="overflow-x-auto font-mono text-[12px] text-fg select-text">{desktopConfig}</pre>
        <p className="mt-3 text-xs leading-relaxed text-fg2">
          {t('fract-mcp 가 127.0.0.1:7317 에 브릿지를 열고 #mcp=…&t=… 페어링 URL 을 출력합니다. URL 로 열면 여기에 자동으로 채워지고, 연결은 항상 사용자가 한 번 누릅니다.')}
        </p>
      </div>
      {fallback && <div role="alert" className="mt-3 text-xs text-fg">
        {t('자동 복사가 차단됐습니다. 아래 내용을 직접 복사하세요.')}
        <pre className="mt-2 overflow-auto rounded-lg bg-app p-3 select-all">{fallback}</pre>
      </div>}
      <div role="status" aria-live="polite">
        {toast && <div className="fixed bottom-8 left-1/2 z-50 flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-xl border border-accent/40 bg-s2 px-4 py-3 text-[13px] text-fg shadow-xl">
          <Check className="shrink-0 text-accent" size={16} /> {toast}
        </div>}
      </div>
    </section>
  );
}

function CopyBtn({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => {
        void navigator.clipboard
          ?.writeText(text)
          .then(() => {
            setDone(true);
            window.setTimeout(() => setDone(false), 1200);
          })
          .catch(() => undefined);
      }}
      className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-line text-fg3 transition-colors hover:border-line2 hover:text-fg"
    >
      {done ? <Check size={13} className="text-accent" /> : <Copy size={13} />}
    </button>
  );
}

function Card({ title, hint, right, children, className }: { title: string; hint?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('flex min-h-0 min-w-0 flex-col rounded-xl border border-line bg-s1', className)}>
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-line px-3.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="kx-label flex shrink-0 items-center gap-2 !text-fg2">
            <i className="block h-1 w-1 bg-accent" />
            {title}
          </span>
          {hint && <span className="truncate font-mono text-[10px] text-fg3">{hint}</span>}
        </div>
        {right}
      </header>
      <div className="min-h-0 flex-1 overflow-auto kx-scroll">{children}</div>
    </section>
  );
}

const STATUS_META = {
  disconnected: { label: 'Disconnected', dot: 'bg-fg3', ring: 'border-line text-fg3' },
  connecting: { label: 'Connecting', dot: 'bg-[#ffd166]', ring: 'border-[#ffd166]/50 text-[#ffd166]' },
  connected: { label: 'Connected', dot: 'bg-[#5ee08a]', ring: 'border-[#5ee08a]/50 text-[#5ee08a]' },
  error: { label: 'Error', dot: 'bg-danger', ring: 'border-danger/50 text-danger' },
} as const;

const timeOf = (t: number): string => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}.${String(d.getMilliseconds()).padStart(3, '0')}`;
};

export function ConsoleView() {
  const t = useT();
  const status = useConsole((s) => s.status);
  const endpoint = useConsole((s) => s.endpoint);
  const token = useConsole((s) => s.token);
  const paired = useConsole((s) => s.paired);
  const session = useConsole((s) => s.session);
  const server = useConsole((s) => s.server);
  const error = useConsole((s) => s.error);
  const logs = useConsole((s) => s.logs);
  const calls = useConsole((s) => s.calls);
  const setEndpoint = useConsole((s) => s.setEndpoint);
  const setToken = useConsole((s) => s.setToken);
  const connect = useConsole((s) => s.connect);
  const disconnect = useConsole((s) => s.disconnect);
  const clearLogs = useConsole((s) => s.clearLogs);
  const [snap, setSnap] = useState('');

  // 이 화면을 열 때 #mcp= 페어링 URL 이 남아 있으면 받아 둔다(주소창에서는 즉시 지운다)
  useEffect(() => {
    readPairingFromLocation();
  }, []);

  // 상태 인스펙터 — 연결 중에는 1초마다, 아니면 열 때 한 번
  useEffect(() => {
    const read = () => {
      const s = consoleSnapshot();
      setSnap(s ? JSON.stringify(s, null, 2) : '');
    };
    read();
    if (status !== 'connected') return;
    const id = window.setInterval(read, 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const meta = STATUS_META[status];

  return (
    <div className="absolute inset-0 overflow-auto kx-scroll bg-app [--color-fg3:rgb(244_244_245/0.58)]" data-console-root="">
      <div className="mx-auto flex min-h-full max-w-[1400px] flex-col gap-3.5 p-4">
        <ClientSetup />
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,430px)]">
        {/* ── 연결 ─────────────────────────────────────────────── */}
        <Card
          title="MCP Bridge"
          hint={`protocol v1 · FRACT ${APP_VERSION}`}
          right={
            <span className={cx('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px]', meta.ring)}>
              <i className={cx('block h-[6px] w-[6px] rounded-full', meta.dot)} />
              {meta.label}
              {server && <span className="hidden text-fg3 sm:inline"> · {server}</span>}
            </span>
          }
        >
          <div className="flex flex-col gap-3 p-3.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,240px)]">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-fg3">Endpoint</span>
                <input
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                  readOnly={status === 'connected' || status === 'connecting'}
                  spellCheck={false}
                  placeholder={DEFAULT_ENDPOINT}
                  aria-label="Bridge endpoint"
                  className="h-8 min-w-0 rounded-md border border-line bg-s2 px-2 font-mono text-[11.5px] text-fg outline-none focus:border-line2"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-fg3">
                  Pairing token {paired && <em className="not-italic text-accent">· from link</em>}
                </span>
                <input
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  readOnly={status === 'connected' || status === 'connecting'}
                  spellCheck={false}
                  autoComplete="off"
                  type="password"
                  placeholder={t('fract-mcp 출력의 t= 값')}
                  aria-label="Pairing token"
                  className="h-8 min-w-0 rounded-md border border-line bg-s2 px-2 font-mono text-[11.5px] text-fg outline-none focus:border-line2"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {status === 'connected' ? (
                <Btn variant="solid" onClick={disconnect} className="h-8">
                  <Unplug size={13} /> Disconnect
                </Btn>
              ) : (
                <Btn variant="accent" onClick={() => void connect()} disabled={status === 'connecting'} className="h-8">
                  <PlugZap size={13} /> {status === 'connecting' ? 'Connecting…' : 'Connect'}
                </Btn>
              )}
              <span className="text-[11px] text-fg3">
                {status === 'connected'
                  ? t('연결됨 — 이 탭은 이제 fract-mcp 의 도구로 조작됩니다.')
                  : t('클라이언트 로그의 페어링 URL을 Endpoint에 붙여 넣고 Connect를 누르세요.')}
              </span>
              {session && <span className="ml-auto font-mono text-[10px] text-fg3">session {session.slice(0, 10)}</span>}
            </div>
            {error && (
              <p role="alert" className="flex items-start gap-2 rounded-md border border-danger/40 bg-danger/10 px-2.5 py-2 text-[11.5px] text-danger">
                <X size={13} className="mt-0.5 shrink-0" />
                <span className="min-w-0 wrap-anywhere leading-relaxed">{error}</span>
              </p>
            )}
          </div>
        </Card>

        {/* ── 상태 인스펙터 ─────────────────────────────────────── */}
        <Card
          title="State"
          hint={status === 'connected' ? t('1초마다 갱신') : t('연결하면 실시간')}
          className="h-[300px] lg:h-auto lg:max-h-[300px]"
          right={
            <div className="flex items-center gap-1">
              <IconBtn
                title={t('지금 상태 읽기')}
                className="border border-line"
                onClick={() => {
                  const s = consoleSnapshot();
                  setSnap(s ? JSON.stringify(s, null, 2) : '');
                }}
              >
                <RefreshCw size={13} />
              </IconBtn>
              <CopyBtn text={snap} label={t('상태 JSON 복사')} />
            </div>
          }
        >
          <pre
            data-console-state=""
            className="min-h-[160px] whitespace-pre-wrap wrap-anywhere px-3.5 py-3 font-mono text-[10.5px] leading-relaxed text-fg2"
          >
            {snap || t('연결되면 현재 문서·노드·모디파이어 상태가 여기에 나타납니다.')}
          </pre>
        </Card>

        </div>

        {/* ── 호출 로그 ─────────────────────────────────────────── */}
        <Card
          title="Tool Calls"
          hint={`${calls} calls`}
          className="min-h-[220px] max-h-[60dvh] flex-1"
          right={
            <div className="flex items-center gap-1">
              <IconBtn title={t('로그 지우기')} className="border border-line" onClick={clearLogs}>
                <Trash2 size={13} />
              </IconBtn>
            </div>
          }
        >
          <div className="divide-y divide-line/60">
            {logs.length === 0 && (
              <p className="px-3.5 py-6 text-center text-[11.5px] text-fg3">
                {t('아직 호출이 없습니다. 에이전트가 도구를 부르면 시각·도구·인자·응답·소요 시간이 여기에 쌓입니다.')}
              </p>
            )}
            {logs.map((e) => (
              <div key={e.id} className="flex flex-wrap items-start gap-2.5 px-3.5 py-2 font-mono text-[11px]">
                <span className="w-[86px] shrink-0 tabular-nums text-fg3">{timeOf(e.t)}</span>
                <i
                  className={cx(
                    'mt-1 block h-[6px] w-[6px] shrink-0 rounded-full',
                    e.kind === 'info' ? 'bg-fg3' : e.ok ? 'bg-[#5ee08a]' : 'bg-danger',
                  )}
                />
                <span className={cx('shrink-0', e.kind === 'info' ? 'text-fg3' : 'text-accent')}>{e.method}</span>
                <span className="min-w-0 flex-1 wrap-anywhere text-fg3 max-sm:order-last max-sm:basis-full">{e.detail}</span>
                {e.ms !== undefined && <span className="shrink-0 tabular-nums text-fg3">{e.ms} ms</span>}
              </div>
            ))}
          </div>
        </Card>

        <div className="flex flex-wrap items-center justify-between gap-1 px-1 font-mono text-[10px] text-fg3">
          <span className="flex items-center gap-1.5">
            <Plug size={11} /> fract-mcp · {DEFAULT_ENDPOINT}
          </span>
          <span>{t('연결은 사용자가 켜 둔 동안에만 유지됩니다 (탭을 닫으면 즉시 종료)')}</span>
        </div>
      </div>
    </div>
  );
}
