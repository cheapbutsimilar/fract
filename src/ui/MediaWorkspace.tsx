import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Blend,
  Check,
  Clapperboard,
  Folder,
  FolderPlus,
  GitBranch,
  Grid2X2,
  Images,
  Pencil,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { resolveFps } from '../engine/export';
import { importMedia, mediaFile, mediaInUse, organizeMedia, useLibrary, type SavedMedia } from '../state/library';
import { insertSources, type Placement } from '../state/media';
import { useStore, useT } from '../state/store';
import { MEDIA_ACCEPT, openFiles } from './actions';
import { Btn, cx, IconBtn } from './controls';
import { renameEntry } from './LibraryControls';
import { FrameField, OutputMonitor, SourceStack } from './SourceStack';
import { Timeline } from './Timeline';

const isAudio = (item: SavedMedia) => item.mime.startsWith('audio/');
const sortNames = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const field = 'h-8 rounded-md border border-line2 bg-s1 px-2 text-xs text-fg2';

// Create object URLs only for visible cards. Never fetch an entire cloud library on tab open.
function Artwork({ item }: { item: SavedMedia }) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const t = useT();
  useEffect(() => {
    if (isAudio(item)) return;
    let current = '';
    let generation = 0;
    const clear = () => {
      generation++;
      if (current) URL.revokeObjectURL(current);
      current = '';
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        clear();
        setUrl('');
        if (!entry.isIntersecting) return;
        const request = generation;
        setFailed(false);
        void mediaFile(item)
          .then(file => {
            if (generation === request) setUrl((current = URL.createObjectURL(file)));
          })
          .catch(() => {
            if (generation === request) setFailed(true);
          });
      },
      { rootMargin: '120px' },
    );
    observer.observe(ref.current!);
    return () => {
      observer.disconnect();
      clear();
    };
  }, [item.id]);
  return (
    <div ref={ref} className="grid aspect-[3/2] place-items-center overflow-hidden bg-s2 text-fg3">
      {isAudio(item) ? (
        <AudioLines size={32} />
      ) : failed ? (
        t('파일 없음')
      ) : !url ? (
        <Images size={20} />
      ) : item.mime.startsWith('video/') ? (
        <video
          className="h-full w-full object-cover"
          muted
          playsInline
          preload="metadata"
          src={url}
          onError={() => setFailed(true)}
        />
      ) : (
        <img className="h-full w-full object-cover" src={url} draggable={false} alt="" onError={() => setFailed(true)} />
      )}
    </div>
  );
}

function Library({ owner }: { owner: string }) {
  const t = useT();
  const { items, status } = useLibrary();
  const source = useStore(s => s.source);
  const generated = source?.kind === 'procedural';
  const selectedNode = useStore(s => s.shaderSel);
  const fps = useStore(s => resolveFps(s.exp.fps, s.srcFps));
  const storageKey = 'fract.folders.' + owner;
  const [folders, setFolders] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(saved) ? saved.filter(s => typeof s === 'string') : [];
    } catch {
      return [];
    }
  });
  const [folder, setFolder] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [order, setOrder] = useState('recent');
  const [selection, setSelection] = useState<string[]>([]);
  const [frames, setFrames] = useState(1);
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const media = items.filter(i => i.kind === 'media');
  const byId = new Map(media.map(i => [i.id, i]));
  const names = new Map(media.map(i => [i.id, i.name]));
  const allFolders = [...new Set([...folders, ...media.map(i => i.folder || '').filter(Boolean)])].sort(sortNames.compare);
  const matches = media.filter(
    i =>
      (folder === null || (i.folder || '') === folder) &&
      i.mime.startsWith(kind) &&
      i.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (order === 'name') matches.sort((a, b) => sortNames.compare(a.name, b.name));
  const selected = selection.map(id => byId.get(id)).filter((i): i is SavedMedia => !!i);
  const visual = selected.length > 0 && selected.every(i => !isAudio(i));
  const images = visual && selected.every(i => i.mime.startsWith('image/'));
  const st = useStore.getState;

  function rememberFolders(next: string[]) {
    setFolders(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* Populated folders live in IndexedDB. */
    }
  }
  function changeFolder(value: string | null) {
    setSelection([]);
    setFolder(value);
  }
  async function manageFolder(action: 'create' | 'rename' | 'remove') {
    const removing = action === 'remove';
    if (removing && !confirm(t('폴더만 삭제하고 파일은 미분류로 이동할까요?'))) return;
    const next = removing
      ? ''
      : prompt(t('폴더 이름'), action === 'rename' ? folder! : '')
          ?.trim()
          .slice(0, 80);
    if (next === undefined || (!removing && (!next || allFolders.includes(next)))) return;
    if (action !== 'create') {
      const affected = media.filter(i => i.folder === folder);
      if (affected.length && !(await organizeMedia(affected, { folder: next })).length) return;
    }
    const list = action === 'create' ? allFolders : allFolders.filter(f => f !== folder);
    rememberFolders(next ? [...list, next] : list);
    changeFolder(next);
  }
  async function upload(files: File[]) {
    setLoading(true);
    const saved = await importMedia(files, folder ?? '');
    setLoading(false);
    if (saved.length) {
      setQuery('');
      setKind('');
      setSelection(saved.map(i => i.id));
    }
  }
  async function remove() {
    if (mediaInUse(selection)) return st().notify(t('사용 중인 파일입니다. 노드 또는 저장한 룩을 먼저 확인하세요.'));
    if (confirm(t('라이브러리에서 삭제할까요?') + ' × ' + selected.length)) {
      if ((await organizeMedia(selected, { deleted: true })).length) setSelection([]);
    }
  }
  async function loadBase(item: SavedMedia) {
    try {
      await openFiles([await mediaFile(item)], false);
    } catch {
      st().notify(t('미디어를 불러오지 못했습니다'));
    }
  }
  function add(placement: Placement) {
    const ids = selected.map(i => i.id);
    const sequence = typeof placement === 'object';
    const seconds = sequence ? (frames * ids.length) / fps : 0;
    const duration = st().stillSeconds;
    st().mutate(doc => insertSources(doc, ids, placement), {
      fresh: true,
      ...(source?.kind === 'image' && seconds > duration ? { stillSeconds: Math.min(180, seconds) } : {}),
    });
    if (placement === 'branch') st().ui({ view: 'flow' });
    else {
      st().ui({ shaderSel: st().doc.pipeline.at(-1)!.id });
      st().notify((sequence ? t('시퀀스') : t('소스 추가')) + ' · ' + ids.length);
    }
  }
  function folderButton(value: string | null, label: string) {
    const count = value === null ? media.length : media.filter(i => (i.folder || '') === value).length;
    return (
      <button
        key={value === null ? 'all:' : 'dir:' + value}
        aria-pressed={folder === value}
        onClick={() => changeFolder(value)}
        className="flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-left text-fg2 hover:bg-s2 aria-pressed:bg-accent/10 aria-pressed:text-accent"
      >
        {value === null ? <Images size={14} /> : <Folder size={14} />}
        <span className="max-w-36 flex-1 truncate">{label}</span>
        <span className="font-mono text-[10px] opacity-70">{count}</span>
      </button>
    );
  }
  return (
    <main
      data-media-workspace=""
      className="flex min-w-0 flex-1 flex-col text-xs"
      onDrop={e => {
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          void upload(Array.from(e.dataTransfer.files));
        }
      }}
    >
      <div className="flex min-h-0 flex-1 max-lg:flex-wrap max-md:flex-col max-md:flex-nowrap max-md:overflow-y-auto lg:flex-nowrap md:max-lg:grid md:max-lg:grid-cols-[minmax(0,1fr)_342px] md:max-lg:grid-rows-[auto_minmax(0,1fr)]">
        {generated ? (
          <section className="flex min-h-0 min-w-0 flex-1 flex-col md:max-lg:row-span-2 max-md:min-h-[38vh]">
            <OutputMonitor large />
          </section>
        ) : <>
        <aside className="flex w-48 shrink-0 flex-col gap-1 overflow-auto border-r border-line bg-s1/60 p-3 max-xl:w-40 max-lg:col-span-2 max-lg:w-full max-lg:flex-row max-lg:items-center max-lg:border-b lg:max-xl:px-2">
          <div className="mb-3 flex items-center justify-between px-1 max-lg:mb-0">
            <h2 className="kx-label max-lg:hidden">{t('폴더')}</h2>
            <IconBtn title={t('새 폴더')} onClick={() => void manageFolder('create')}>
              <FolderPlus size={16} />
            </IconBtn>
          </div>
          {folderButton(null, t('모든 미디어'))}
          {folderButton('', t('미분류'))}
          {allFolders.map(f => folderButton(f, f))}
          <span className="mt-auto px-2 py-3 text-[11px] text-fg3 max-lg:hidden">
            {owner === 'guest' ? t('이 기기에 저장됨') : status}
          </span>
        </aside>
        <section className="flex min-w-0 flex-1 flex-col max-md:min-h-[60vh]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
            <div className="flex min-w-0 items-center gap-1">
              <h2 className="truncate text-xl font-semibold tracking-tight">
                {folder === null ? t('미디어 라이브러리') : folder || t('미분류')}
              </h2>
              {folder && (
                <>
                  <IconBtn title={t('이름 변경')} onClick={() => void manageFolder('rename')}>
                    <Pencil size={13} />
                  </IconBtn>
                  <IconBtn title={t('폴더 삭제')} onClick={() => void manageFolder('remove')}>
                    <Trash2 size={13} />
                  </IconBtn>
                </>
              )}
            </div>
            <input
              ref={input}
              type="file"
              hidden
              multiple
              accept={MEDIA_ACCEPT}
              aria-label="Import media"
              onChange={e => {
                void upload(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
            <Btn disabled={loading} variant="accent" className="h-9 px-4" onClick={() => input.current?.click()}>
              <Upload size={15} />
              {loading ? '…' : t('업로드')}
            </Btn>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-4">
            <label className={cx(field, 'flex min-w-28 flex-1 items-center gap-2')}>
              <Search size={14} />
              <input
                aria-label={t('파일 검색')}
                className="min-w-0 flex-1 bg-transparent outline-none"
                placeholder={t('파일 검색')}
                value={query}
                onChange={e => {
                  setQuery(e.target.value);
                  setSelection([]);
                }}
              />
            </label>
            <select
              aria-label={t('종류')}
              className={field}
              value={kind}
              onChange={e => {
                setKind(e.target.value);
                setSelection([]);
              }}
            >
              <option value="">{t('전체')}</option>
              <option value="image/">{t('이미지')}</option>
              <option value="video/">{t('영상')}</option>
              <option value="audio/">{t('오디오')}</option>
            </select>
            <select
              className={field}
              aria-label={t('정렬')}
              value={order}
              onChange={e => {
                setOrder(e.target.value);
                setSelection([]);
              }}
            >
              <option value="recent">{t('최근 변경순')}</option>
              <option value="name">{t('이름순')}</option>
            </select>
            <Btn disabled={!matches.length} onClick={() => setSelection(selected.length ? [] : matches.map(i => i.id))}>
              {selected.length ? t('선택 해제') : t('전체 선택')}
            </Btn>
          </div>
          <div className="min-h-32 flex-1 overflow-auto p-4">
            {!matches.length && (
              <button
                className="flex h-full min-h-32 w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line2 text-fg2 hover:border-accent/50"
                onClick={() => input.current?.click()}
              >
                <Images size={30} strokeWidth={1.4} className="text-accent" />
                {query || kind ? t('검색 결과 없음') : t('이미지 · 영상 · 오디오를 놓으세요')}
              </button>
            )}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(152px,100%),1fr))] gap-3">
              {matches.map(item => {
                const index = selection.indexOf(item.id);
                return (
                  <button
                    key={item.id}
                    aria-label={item.name}
                    aria-pressed={index >= 0}
                    title={item.name}
                    onClick={() =>
                      setSelection(ids => (ids.includes(item.id) ? ids.filter(id => id !== item.id) : [...ids, item.id]))
                    }
                    className="group relative min-w-0 overflow-hidden rounded-xl border border-line bg-s1 text-left hover:border-fg3 aria-pressed:border-accent"
                  >
                    <Artwork item={item} />
                    <span className="absolute left-2 top-2 grid h-5 min-w-5 place-items-center rounded-md bg-black/60 px-1 font-mono text-[11px] text-transparent group-hover:text-fg group-aria-pressed:bg-accent group-aria-pressed:text-black">
                      {index >= 0 ? index + 1 : <Check size={12} />}
                    </span>
                    <div className="truncate px-3 pt-2 font-medium">{item.name}</div>
                    <div className="truncate px-3 pb-3 pt-1 font-mono text-[10px] uppercase text-fg3">
                      {item.mime.split('/')[1]} · {(item.size / 1048576).toFixed(2)} MB {item.folder && ' / ' + item.folder}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          <footer className="flex shrink-0 flex-col gap-3 overflow-auto border-t border-line bg-s1/80 p-4 max-md:max-h-44">
            {!selected.length ? (
              <span className="text-fg3">{t('파일을 선택한 순서대로 합성하거나 시퀀스를 만드세요.')}</span>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-auto font-mono text-accent">
                    {selected.length} {t('선택됨')}
                  </span>
                  <select
                    aria-label={t('폴더로 이동')}
                    className={cx(field, 'max-w-40')}
                    value=""
                    onChange={async e => {
                      const value = e.target.value.slice(1);
                      if ((await organizeMedia(selected, { folder: value })).length) changeFolder(value);
                    }}
                  >
                    <option value="" disabled>
                      {t('폴더로 이동')}
                    </option>
                    <option value="/">{t('미분류')}</option>
                    {allFolders.map(f => (
                      <option key={f} value={'/' + f}>
                        {f}
                      </option>
                    ))}
                  </select>
                  <IconBtn title={t('이름 변경')} disabled={selected.length !== 1} onClick={() => renameEntry(selected[0])}>
                    <Pencil size={14} />
                  </IconBtn>
                  <IconBtn title={t('삭제')} onClick={() => void remove()}>
                    <Trash2 size={14} />
                  </IconBtn>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Btn disabled={selected.length !== 1} onClick={() => void loadBase(selected[0])}>
                    {isAudio(selected[0]) ? t('오디오 불러오기') : t('주 소스로 사용')}
                  </Btn>
                  <Btn disabled={!visual || !source} variant="accent" onClick={() => add('mix')}>
                    <Blend size={14} />
                    Mix
                  </Btn>
                  <Btn disabled={!visual || !source} onClick={() => add('texture')}>
                    <Grid2X2 size={14} />
                    {t('텍스처')}
                  </Btn>
                  <Btn disabled={!visual || !source} onClick={() => add('branch')}>
                    <GitBranch size={14} />
                    {t('병렬 브랜치')}
                  </Btn>
                  {images && source && (
                    <>
                      <Btn
                        onClick={() => add({ fps, loop: true, start: 0, clips: selected.map(i => ({ mediaId: i.id, frames })) })}
                      >
                        <Clapperboard size={14} />
                        {t('시퀀스')}
                      </Btn>
                      <FrameField label={t('장당 프레임')} value={frames} onChange={setFrames} />
                    </>
                  )}
                </div>
              </>
            )}
          </footer>
        </section>
        </>}
        <aside className={cx(generated && 'md:max-lg:row-span-2', "flex w-[31%] min-w-[342px] max-w-md flex-col border-l border-line max-md:w-full max-md:min-w-0 max-md:max-w-none max-md:shrink-0")}>
          {!generated && <OutputMonitor />}
          <div className="overflow-auto">
            <SourceStack key={selectedNode} names={names} append={images ? selected.map(i => ({ mediaId: i.id, frames })) : []} />
          </div>
        </aside>
      </div>
      <Timeline />
    </main>
  );
}

export function MediaWorkspace() {
  const owner = useLibrary(s => s.owner);
  return <Library key={owner} owner={owner} />;
}
