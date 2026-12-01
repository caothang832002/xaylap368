// M30-2 (docs/63 mục 6.1): Bảng việc — lọc trên máy chủ, công tắc Danh sách/Bảng, rồi bảng Kanban.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Status, errorText, useLoad } from '../components/common';
import { Breadcrumb, Button, CheckInput, DateInput, Dialog, FormActions, Notice, PageHeader, SelectInput, TextInput } from '../components/ui';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { WorkKanban } from './WorkKanban';
import {
  applySaved,
  boardPath,
  cardsOf,
  emptyKanbanFilter,
  peopleOptions,
  toSavedBody,
  type KanbanBoard,
  type KanbanFilter,
  type LabelCatalogItem,
  type PersonOption,
  type SavedKanbanFilter,
} from '../work/kanban';
import { TASK_PRIORITY_LABELS, type MeView } from '../work/model';

type ViewMode = 'bang' | 'danh-sach';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

interface BoardData {
  board: KanbanBoard;
  saved: SavedKanbanFilter[];
  labels: LabelCatalogItem[];
  people: PersonOption[];
  projects: ProjectOption[];
  me: MeView | null;
}

function isProject(value: unknown): value is ProjectOption {
  if (!value || typeof value !== 'object') return false;
  const row = value as { id?: unknown; code?: unknown; name?: unknown };
  return typeof row.id === 'string' && typeof row.code === 'string' && typeof row.name === 'string';
}

export function WorkBoardPage({ narrow }: { narrow?: boolean }) {
  const auto = useNarrow();
  const phone = narrow ?? auto;
  const [filter, setFilter] = useState<KanbanFilter>(emptyKanbanFilter);
  const [view, setView] = useState<ViewMode>('bang');
  const path = boardPath(filter);
  const state = useLoad(async (): Promise<BoardData> => {
    const [board, saved, labelPack, people, projects, me] = await Promise.all([
      api.get<KanbanBoard>(path),
      api.get<{ boLoc: SavedKanbanFilter[] }>('/cong-viec/bang/bo-loc').catch(() => ({ boLoc: [] as SavedKanbanFilter[] })),
      api.get<{ nhan: LabelCatalogItem[] }>('/cong-viec/nhan').catch(() => ({ nhan: [] as LabelCatalogItem[] })),
      api.get<PersonOption[]>('/cong-viec/nguoi').catch(() => [] as PersonOption[]),
      api.get<unknown>('/du-an').catch(() => [] as unknown[]),
      api.get<MeView>('/toi').catch(() => null),
    ]);
    return {
      board,
      saved: Array.isArray(saved.boLoc) ? saved.boLoc : [],
      labels: Array.isArray(labelPack.nhan) ? labelPack.nhan : [],
      people: Array.isArray(people) ? people : [],
      projects: Array.isArray(projects) ? projects.filter(isProject) : [],
      me,
    };
  }, [path]);

  const patch = (partial: Partial<KanbanFilter>, keepName = false) => {
    setFilter((prev) => ({ ...prev, ...partial, tenBoLoc: keepName ? prev.tenBoLoc : '' }));
  };

  return (
    <section className="ui-kanban-trang">
      <Breadcrumb items={[{ label: 'Việc của tôi', href: href('cong-viec') }, { label: 'Bảng việc' }]} />
      <PageHeader title="Bảng việc">
        <p className="ui-chu-phu">
          {phone
            ? 'Trên điện thoại các cột xếp dọc, bấm để mở. Không kéo thả. Dùng nút Chuyển sang… hoặc Nhận, Cập nhật, Báo xong.'
            : 'Kéo thẻ vào cột có viền màu chính. Cột mờ là không chuyển được. Bấm Hủy trong hộp thoại thì thẻ ở lại chỗ cũ.'}
        </p>
      </PageHeader>
      <Status state={state}>
        {(data) => (
          <>
            <Filters
              data={data}
              filter={filter}
              patch={patch}
              onApplySaved={(saved) => setFilter((prev) => applySaved(prev, saved))}
              onClear={() => setFilter((prev) => ({ ...emptyKanbanFilter(), gomNguoi: prev.gomNguoi }))}
              onName={(ten) => setFilter((prev) => ({ ...prev, tenBoLoc: ten }))}
              onReload={state.reload}
            />
            <div className="ui-thanh" role="group" aria-label="Cách xem">
              <Button variant={view === 'danh-sach' ? 'chinh' : 'phu'} aria-pressed={view === 'danh-sach'} onClick={() => setView('danh-sach')}>Danh sách</Button>
              <Button variant={view === 'bang' ? 'chinh' : 'phu'} aria-pressed={view === 'bang'} onClick={() => setView('bang')}>Bảng</Button>
            </div>
            <WorkKanban board={data.board} labels={data.labels} me={data.me} phone={phone} view={view} reload={state.reload} />
          </>
        )}
      </Status>
    </section>
  );
}

function Filters({
  data, filter, patch, onApplySaved, onClear, onName, onReload,
}: {
  data: BoardData;
  filter: KanbanFilter;
  patch: (partial: Partial<KanbanFilter>, keepName?: boolean) => void;
  onApplySaved: (saved: SavedKanbanFilter) => void;
  onClear: () => void;
  onName: (ten: string) => void;
  onReload: () => void;
}) {
  const [saveOpen, setSaveOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const people = peopleOptions(data.people, cardsOf(data.board));
  const rangeInvalid = filter.han === 'KHOANG' && Boolean(filter.tuNgay && filter.denNgay && filter.tuNgay > filter.denNgay);

  const chooseSaved = (ten: string) => {
    if (!ten) {
      onClear();
      return;
    }
    const saved = data.saved.find((item) => item.ten === ten);
    if (saved) onApplySaved(saved);
  };

  const save = async (ten: string) => {
    const exists = data.saved.some((item) => item.ten === ten);
    if (!exists && data.saved.length >= 10) throw new Error('Mỗi người chỉ lưu được 10 bộ lọc.');
    await api.put('/cong-viec/bang/bo-loc', toSavedBody(filter, ten));
    onName(ten);
    onReload();
  };

  const remove = async () => {
    if (!filter.tenBoLoc) return;
    setError(null);
    try {
      await api.delete(`/cong-viec/bang/bo-loc?ten=${encodeURIComponent(filter.tenBoLoc)}`);
      onName('');
      onReload();
    } catch (deleteError) {
      setError(errorText(deleteError));
    }
  };

  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Bộ lọc đã lưu" value={filter.tenBoLoc} onChange={(event) => chooseSaved(event.target.value)}>
          <option value="">Chưa chọn</option>
          {data.saved.map((item) => <option key={item.ten} value={item.ten}>{item.ten}</option>)}
        </SelectInput>
        <SelectInput label="Dự án" value={filter.duAnId} onChange={(event) => patch({ duAnId: event.target.value })}>
          <option value="">Mọi dự án</option>
          {data.projects.map((project) => <option key={project.id} value={project.id}>{project.code} — {project.name}</option>)}
        </SelectInput>
        <SelectInput label="Người thực hiện" value={filter.nguoiThucHienId} onChange={(event) => patch({ nguoiThucHienId: event.target.value })}>
          <option value="">Mọi người</option>
          {people.map((person) => <option key={person.id} value={person.id}>{person.hoTen}</option>)}
        </SelectInput>
        <SelectInput label="Người giao" value={filter.nguoiGiaoId} onChange={(event) => patch({ nguoiGiaoId: event.target.value })}>
          <option value="">Mọi người</option>
          {people.map((person) => <option key={person.id} value={person.id}>{person.hoTen}</option>)}
        </SelectInput>
        <SelectInput
          label="Nhãn"
          multiple
          value={filter.nhanIds}
          onChange={(event) => {
            const nhanIds = [...event.target.selectedOptions].map((option) => option.value);
            patch({ nhanIds, kieuNhan: nhanIds.length === 0 ? '' : (filter.kieuNhan || 'BAT_KY') });
          }}
        >
          {data.labels.map((label) => <option key={label.id} value={label.id}>{label.ten}</option>)}
        </SelectInput>
        {filter.nhanIds.length > 0 && (
          <SelectInput label="Kiểu nhãn" value={filter.kieuNhan || 'BAT_KY'} onChange={(event) => patch({ kieuNhan: event.target.value === 'TAT_CA' ? 'TAT_CA' : 'BAT_KY' })}>
            <option value="BAT_KY">Bất kỳ</option>
            <option value="TAT_CA">Tất cả</option>
          </SelectInput>
        )}
        <SelectInput label="Hạn" value={filter.han} onChange={(event) => patch({ han: event.target.value as KanbanFilter['han'] })}>
          <option value="">Mọi hạn</option>
          <option value="QUA_HAN">Quá hạn</option>
          <option value="HOM_NAY">Hôm nay</option>
          <option value="TUAN_NAY">Tuần này</option>
          <option value="KHOANG">Khoảng</option>
        </SelectInput>
        {filter.han === 'KHOANG' && (
          <>
            <DateInput label="Từ ngày" value={filter.tuNgay} onChange={(event) => patch({ tuNgay: event.target.value })} />
            <DateInput label="Đến ngày" value={filter.denNgay} onChange={(event) => patch({ denNgay: event.target.value })} />
          </>
        )}
        <SelectInput label="Ưu tiên" value={filter.uuTien} onChange={(event) => patch({ uuTien: event.target.value as KanbanFilter['uuTien'] })}>
          <option value="">Mọi mức</option>
          {Object.entries(TASK_PRIORITY_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
        </SelectInput>
        <SelectInput label="Gắn dự án" value={filter.ganDuAn} onChange={(event) => patch({ ganDuAn: event.target.value as KanbanFilter['ganDuAn'] })}>
          <option value="">Tất cả</option>
          <option value="CO">Có gắn dự án</option>
          <option value="KHONG">Không gắn dự án</option>
        </SelectInput>
        <SelectInput label="Phạm vi" value={filter.phamVi} onChange={(event) => patch({ phamVi: event.target.value as KanbanFilter['phamVi'] })}>
          <option value="">Mọi phạm vi</option>
          <option value="TOI">Của tôi</option>
          <option value="DON_VI">Đơn vị</option>
          <option value="DU_AN">Dự án</option>
        </SelectInput>
        <TextInput label="Hoàn thành trong (ngày)" type="number" min={0} value={filter.hoanThanhNgay} onChange={(event) => patch({ hoanThanhNgay: event.target.value })} />
        <CheckInput checked={filter.gomNguoi} onChange={(event) => patch({ gomNguoi: event.target.checked }, true)}>Gom theo người</CheckInput>
        <Button variant="phu" onClick={() => setSaveOpen(true)}>Lưu bộ lọc</Button>
        <Button variant="phu" disabled={!filter.tenBoLoc} onClick={() => void remove()}>Xóa bộ lọc</Button>
        <Button variant="chu" onClick={onClear}>Bỏ lọc</Button>
      </div>
      {rangeInvalid && <Notice tone="cho">Khoảng hạn phải có từ ngày không sau đến ngày.</Notice>}
      {error && <Notice tone="loi">{error}</Notice>}
      <SaveFilterDialog open={saveOpen} onClose={() => setSaveOpen(false)} onSave={save} />
    </>
  );
}

function SaveFilterDialog({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (ten: string) => Promise<void> }) {
  const [ten, setTen] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setTen('');
    setError(null);
  }, [open]);
  const save = async () => {
    if (!ten.trim()) {
      setError('Phải ghi tên bộ lọc.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave(ten.trim());
      onClose();
    } catch (saveError) {
      setError(errorText(saveError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} title="Lưu bộ lọc" onClose={onClose} footer={<FormActions><Button onClick={() => void save()} disabled={busy}>{busy ? 'Đang xử lý…' : 'Lưu'}</Button><Button variant="phu" onClick={onClose}>Hủy</Button></FormActions>}>
      <TextInput label="Tên bộ lọc" value={ten} onChange={(event) => setTen(event.target.value)} required />
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}
