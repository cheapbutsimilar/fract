import { Files, Pencil, Trash2, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { configured, redirectTo, supabase } from '../state/supabase';
import { useLibrary, saveEntry, mediaFile, mediaInUse, syncLibrary, copyGuestLibrary, type Entry } from '../state/library';
import { useStore, useT } from '../state/store';
import { T } from '../state/i18n';
import { MEDIA_ACCEPT, openFiles, pickFiles } from './actions';
import { Btn, IconBtn } from './controls';

const providers = [
  ['google', 'Google'],
  ['github', 'GitHub'],
  ['x', 'X (Twitter)'],
  ['apple', 'Apple'],
  ['facebook', 'Facebook'],
] as const;

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => e.target === ref.current && close()}
      className="m-auto w-[396px] max-w-[95vw] rounded-xl border border-line2 bg-s1 text-fg shadow-2xl backdrop:bg-black/65"
    >
      <div className="flex flex-col gap-4 p-5">
        <header className="flex items-center justify-between">
          <h2 className="text-base font-medium">{title}</h2>
          <IconBtn title={T('닫기')} onClick={close}>
            <X size={15} />
          </IconBtn>
        </header>
        {children}
      </div>
    </dialog>
  );
}

const statusText = {
  local: '이 기기에 저장',
  syncing: '동기화 중',
  synced: '동기화 완료',
  pending: '동기화 대기 중',
  unavailable: '로컬 저장소를 사용할 수 없습니다',
};

function Account({ close }: { close: () => void }) {
  const { owner, email, status } = useLibrary();
  const t = useT();
  const [mode, setMode] = useState<'password' | 'signup' | 'magic'>('password');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<void>) {
    setMessage('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t('다시 시도하세요'));
    } finally {
      setBusy(false);
    }
  }
  const field = 'h-9 w-full rounded-md border border-line2 bg-s2 px-3 text-xs select-text';
  if (owner !== 'guest')
    return (
      <>
        <p className="break-all">{email || owner}</p>
        <div className="flex items-center justify-between text-xs text-fg2">
          {t(statusText[status])}
          <Btn onClick={() => void syncLibrary()}>{t('지금 동기화')}</Btn>
        </div>
        <Btn
          disabled={busy}
          onClick={() =>
            run(async () => {
              await copyGuestLibrary();
              setMessage(t('게스트 라이브러리를 계정에 복사했습니다'));
            })
          }
        >
          {t('이 기기의 게스트 룩과 미디어를 계정으로 복사')}
        </Btn>
        <Btn
          disabled={busy}
          onClick={() =>
            run(async () => {
              const { error } = await (await supabase()).auth.signOut({ scope: 'local' });
              if (error) throw error;
              close();
            })
          }
        >
          {t('로그아웃')}
        </Btn>
        <span role="status">{message}</span>
      </>
    );
  return (
    <>
      <p className="text-xs leading-relaxed text-fg2">
        {t('로그인하면 새 룩과 업로드한 미디어가 계정에 동기화됩니다. 게스트로도 모든 편집 기능을 사용할 수 있습니다.')}
      </p>
      {!configured && <p className="text-xs text-accent">{t('Supabase 미설정 · 이 기기에만 저장됩니다.')}</p>}
      <fieldset disabled={!configured || busy} className="grid grid-cols-2 gap-2 disabled:opacity-50">
        {providers.map(([provider, label]) => (
          <Btn
            key={provider}
            onClick={() =>
              run(async () => {
                const { error } = await (await supabase()).auth.signInWithOAuth({ provider, options: { redirectTo } });
                if (error) throw error;
              })
            }
          >
            {label}
          </Btn>
        ))}
      </fieldset>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const email = String(data.get('email')).trim();
          const password = String(data.get('password'));
          void run(async () => {
            const { auth } = await supabase();
            const options = { emailRedirectTo: redirectTo };
            const result =
              mode === 'magic'
                ? await auth.signInWithOtp({ email, options })
                : mode === 'signup'
                  ? await auth.signUp({ email, password, options })
                  : await auth.signInWithPassword({ email, password });
            if (result.error) throw result.error;
            if (result.data.session) close();
            else setMessage(t('이메일에서 링크를 확인하세요'));
          });
        }}
      >
        <fieldset
          disabled={!configured || busy}
          className="flex flex-col gap-2.5 border-t border-line pt-4 disabled:opacity-50"
        >
          <div className="flex gap-3 text-xs text-fg2">
            {(['password', 'magic', 'signup'] as const).map((value, i) => (
              <button
                type="button"
                key={value}
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className="aria-pressed:text-accent"
              >
                {[t('비밀번호'), t('매직 링크'), t('회원 가입')][i]}
              </button>
            ))}
          </div>
          <input
            required
            type="email"
            name="email"
            aria-label="Email"
            autoComplete="email"
            placeholder="Email"
            className={field}
          />
          {mode !== 'magic' && (
            <input
              required
              name="password"
              type="password"
              aria-label="Password"
              placeholder={t('비밀번호')}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              className={field}
            />
          )}
          <button className="h-9 rounded-md bg-fg font-medium text-app">
            {mode === 'magic' ? t('매직 링크 보내기') : mode === 'signup' ? t('회원 가입') : t('로그인')}
          </button>
        </fieldset>
      </form>
      {message && (
        <p role="status" className="text-xs text-accent">
          {message}
        </p>
      )}
      <Btn onClick={close}>{t('게스트로 계속')}</Btn>
    </>
  );
}

export function renameEntry(item: Entry) {
  const name = window.prompt(T('새 이름'), item.name)?.trim();
  if (name && name !== item.name) void saveEntry({ ...item, name: name.slice(0, 120) });
}

export function deleteEntry(item: Entry) {
  if (item.kind === 'media' && mediaInUse([item.id])) {
    window.alert(T('사용 중인 파일입니다. 노드 또는 저장한 룩을 먼저 확인하세요.'));
    return;
  }
  if (window.confirm(T('라이브러리에서 삭제할까요?') + ' ' + item.name)) void saveEntry(item, undefined, true);
}

function MediaLibrary({ close }: { close: () => void }) {
  const { items, status } = useLibrary();
  const media = items.filter((i) => i.kind === 'media');
  const [error, setError] = useState('');
  const t = useT();
  return (
    <>
      <div className="flex items-center justify-between text-xs text-fg2">
        {t(statusText[status])}
        <Btn onClick={() => { close(); useStore.getState().ui({ view: 'media' }); }}>{t('미디어')} ↗</Btn>
        <Btn variant="accent" onClick={() => pickFiles(MEDIA_ACCEPT)}>
          + Upload
        </Btn>
      </div>
      <div className="kx-scroll max-h-[55vh]">
        {!media.length && (
          <p className="py-6 text-center text-xs text-fg2">{t('업로드한 이미지, 영상, 오디오가 여기에 저장됩니다.')}</p>
        )}
        {media.map((i) => (
          <div key={i.id} className="flex items-center gap-2 border-t border-line py-2">
            <button
              className="min-w-0 flex-1 text-left hover:text-accent"
              onClick={async () => {
                try {
                  await openFiles([await mediaFile(i)], false);
                  close();
                } catch {
                  setError(t('미디어를 불러오지 못했습니다'));
                }
              }}
            >
              <div className="truncate">{i.name}</div>
              <div className="font-mono text-[10px] text-fg3">
                {i.mime} · {(i.size / 1048576).toFixed(2)} MB
              </div>
            </button>
            <IconBtn title={t('이름 변경')} onClick={() => renameEntry(i)}>
              <Pencil size={13} />
            </IconBtn>
            <IconBtn title={t('삭제')} onClick={() => deleteEntry(i)}>
              <Trash2 size={13} />
            </IconBtn>
          </div>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

export function LibraryControls() {
  const [modal, setModal] = useState<'media' | 'auth' | null>(null);
  const owner = useLibrary((s) => s.owner);
  const pending = useLibrary((s) => s.status === 'pending');
  const close = () => setModal(null);
  const title = useT()(owner === 'guest' ? '로그인' : '계정');
  return (
    <>
      <IconBtn title="Media Library" onClick={() => setModal('media')}>
        <Files size={15} />
      </IconBtn>
      <Btn title={title} onClick={() => setModal('auth')} className="whitespace-nowrap">
        <UserRound size={13} className={pending ? 'text-danger' : undefined} />
        <span className="hidden lg:inline">{title}</span>
      </Btn>
      {modal && (
        <Modal title={modal === 'media' ? 'Media Library' : title} close={close}>
          {modal === 'media' ? <MediaLibrary close={close} /> : <Account close={close} />}
        </Modal>
      )}
    </>
  );
}
