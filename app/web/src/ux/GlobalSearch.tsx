// UX mục A.4: ô tìm trên mọi màn hình, kể cả điện thoại. Nói được khi trình duyệt nghe được tiếng Việt.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { api } from '../api';
import { href } from '../router';
import type { MenuItem } from '../layout/menu';
import { appendSpoken, VoiceButton } from '../diary/voice';
import type { Me } from '../components/common';
import { commandHit, deniedCommand, docSearchHit, pendingCommand, exactProject, filterRows, menuHits, projectHits, type ProjectHit, type SearchHit } from './search';

const KIND_LABEL: Record<SearchHit['kind'], string> = {
  'du-an': 'Dự án',
  viec: 'Việc',
  menu: 'Màn hình',
  nguoi: 'Người',
  'hop-dong': 'Hợp đồng',
  'bien-ban': 'Biên bản',
  'vat-tu': 'Vật tư',
  'ho-so': 'Hồ sơ',
};

export function GlobalSearch({ projects, projectId, items, go, me = null }: { projects: ProjectHit[]; projectId: string | null; items: MenuItem[]; go: (path: string) => void; me?: Me | null }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const searchGen = useRef(0);

  // Issue #53 (GPT 14/12 03:18): đổi dự án hoặc đổi phiên thì xóa kết quả cũ và bỏ mọi phản hồi tìm đang chờ,
  // để liên kết, hợp đồng, biên bản của dự án A không hiện khi đã đứng ở dự án B.
  const sessionKey = me ? `${(me as { id?: string }).id ?? ''}|${(me.vaiTro ?? []).map((r) => `${r.vaiTro}@${r.duAnId ?? ''}`).join(',')}` : '';
  useEffect(() => {
    searchGen.current += 1;
    setHits([]);
    setNote(null);
  }, [projectId, sessionKey]);

  const open = (path: string) => {
    searchGen.current += 1;
    setQuery('');
    setHits([]);
    setNote(null);
    go(path);
  };

  const search = (event: FormEvent) => {
    event.preventDefault();
    const text = query.trim();
    if (!text) return;
    // Issue #53: chưa tải xong quyền thì lệnh cần quyền không mở trang lập; báo chờ để người dùng thử lại.
    const pending = pendingCommand(text, me);
    if (pending) {
      searchGen.current += 1;
      setHits([]);
      setNote(`Đang tải quyền của bạn, chưa mở được "${pending}". Thử lại sau giây lát.`);
      return;
    }
    const command = commandHit(text, projectId, me);
    if (command) {
      open(command.path);
      return;
    }
    // Issue #53: lệnh lập thiếu quyền ở dự án đang chọn thì không mở trang lập, báo rõ và vẫn tìm như thường.
    const denied = deniedCommand(text, projectId, me);
    const exact = exactProject(text, projects);
    if (exact) {
      open(`du-an/${exact.id}`);
      return;
    }
    const generation = ++searchGen.current;
    const local = [...projectHits(text, projects), ...menuHits(text, items, projectId)];
    // GY-0020: luôn có dòng cuối dẫn sang Tìm hồ sơ; không tính là "tìm thấy".
    const inDocs = docSearchHit(text, items);
    const withDocs = (found: SearchHit[]) => (inDocs ? [...found, inDocs] : found);
    setHits(withDocs(local));
    const deniedNote = denied ? `Bạn không có quyền "${denied}" ở dự án đang chọn.` : null;
    setNote(deniedNote ?? (local.length === 0 ? 'Không tìm thấy dự án.' : null));
    const encoded = encodeURIComponent(text);
    const jobs: Promise<SearchHit[]>[] = [
      api.get<unknown>(`/nhan-vien?q=${encoded}`).then((body) => filterRows(body, text, 'nguoi', (row) => (typeof row.id === 'string' ? `nhan-su/${row.id}` : null))).catch(() => []),
      api.get<unknown>(`/vat-tu?tim=${encoded}`).then((body) => filterRows(body, text, 'vat-tu', () => (projectId ? `du-an/${projectId}/kho` : 'du-an'))).catch(() => []),
    ];
    if (projectId) {
      jobs.push(
        api.get<unknown>(`/du-an/${projectId}/hop-dong`).then((body) => filterRows(body, text, 'hop-dong', (row) => (typeof row.id === 'string' ? `hop-dong/${row.id}` : null))).catch(() => []),
        api.get<unknown>(`/du-an/${projectId}/nghiem-thu/bien-ban`).then((body) => filterRows(body, text, 'bien-ban', (row) => (typeof row.id === 'string' ? `nghiem-thu/${row.id}` : null))).catch(() => []),
      );
    }
    void Promise.all(jobs).then((groups) => {
      if (generation !== searchGen.current) return;
      const remote = groups.flat();
      const merged = [...local, ...remote].filter((hit, index, all) => all.findIndex((row) => row.path === hit.path && row.label === hit.label) === index).slice(0, 8);
      setHits(withDocs(merged));
      setNote(deniedNote ?? (merged.length === 0 ? 'Không tìm thấy dự án.' : null));
    });
  };

  return (
    <form className="bo-cuc-tim" role="search" onSubmit={search}>
      <Search aria-hidden="true" />
      <input
        type="search"
        aria-label="Tìm dự án"
        placeholder="Tìm người, hợp đồng, biên bản, vật tư, việc…"
        list="bo-cuc-goi-y-du-an"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setNote(null);
        }}
      />
      <VoiceButton quietUnsupported label="Nói" onText={(spoken) => setQuery((current) => appendSpoken(current, spoken))} />
      <datalist id="bo-cuc-goi-y-du-an">
        {projects.map((project) => (
          <option key={project.id} value={`${project.code} — ${project.name}`} />
        ))}
      </datalist>
      {note && (
        <span className="bo-cuc-tim-khong-thay" role="status">
          {note}
        </span>
      )}
      {hits.length > 0 && (
        <ul className="ux-tim-ket-qua" aria-label="Kết quả tìm">
          {hits.map((hit) => (
            <li key={`${hit.kind}:${hit.path}:${hit.label}`}>
              <a href={href(hit.path)} onClick={() => { searchGen.current += 1; setHits([]); setQuery(''); setNote(null); }}>
                <span className="ux-tim-loai">{KIND_LABEL[hit.kind]}</span>
                {hit.label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
