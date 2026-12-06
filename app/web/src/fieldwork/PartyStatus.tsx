// M27-4 (docs/58 mục F.6 số 2): cột trạng thái các bên, dạng thẻ theo cột trên máy tính, lọc theo bên,
// khối lịch sử và nút cập nhật trong chi tiết đề trình và tồn tại. Hỏi đáp dùng cùng API nhưng màn hình để việc sau.
import { Fragment, useState, type ReactNode } from 'react';
import { api, ApiError } from '../api';
import { ActionButton, useLoad, type Me } from '../components/common';
import { Button, Card, Collapsible, DataTable, Dialog, Field, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate } from '../format';
import { useNarrow } from '../schedule/useNarrow';
import {
  EMPTY_PARTY_FILTER, PARTY_LABELS, PARTY_SIDES, PARTY_STATES, allPartiesAgreed, columnsOf, matchesPartyFilter, partyActionLabel, partyDotText, partyStateLabel, partyStateTone, partyUpdateTargets, rowParties, toPartyPayload,
  type PartyAccountFlags, type PartyCurrent, type PartyFilter, type PartyObjectType, type PartySide, type PartyTarget, type PartyUpdateForm, type PartyViewer,
} from './party-status';

export interface PartyListResponse {
  muc: { doiTuongId: string; hienTai: PartyCurrent[] }[];
  blocked?: boolean;
}

export interface PartyEvent extends PartyCurrent {
  id: string;
  ghiChu: string | null;
  tenNguoi: string | null;
  ghiNhanHo: boolean;
  tepId: string | null;
  nguoiCapNhat: string | null;
  luc: string;
  thuTu: number;
}

export interface PartyDetail {
  loai: PartyObjectType;
  doiTuongId: string;
  coTaiKhoan: PartyAccountFlags | null;
  hienTai: PartyEvent[];
  lichSu: PartyEvent[];
}

const PATH: Record<PartyObjectType, (id: string) => string> = {
  TON_TAI: (id) => `/ton-tai/${id}/trang-thai-ben`,
  HOI_DAP: (id) => `/hoi-dap/${id}/trang-thai-ben`,
  DE_TRINH: (id) => `/de-trinh/${id}/trang-thai-ben`,
  NCR: (id) => `/chat-luong/ncr/${id}/trang-thai-ben`,
};

export function usePartyBoard(projectId: string, loai: PartyObjectType) {
  const state = useLoad(async () => {
    try {
      return await api.get<PartyListResponse>(`/du-an/${projectId}/trang-thai-ben?loai=${loai}`);
    } catch (error) {
      // 403: thầu phụ xem được tồn tại nhưng không mở trạng thái theo bên. 404 ở bài kiểm thử khi chưa giả lập đường dẫn.
      if (error instanceof ApiError && error.status === 403) return { muc: [], blocked: true };
      if (error instanceof ApiError && error.status === 404) return { muc: [], blocked: false };
      throw error;
    }
  }, [projectId, loai]);
  const byId = new Map<string, PartyCurrent[]>();
  if (state.data && !state.data.blocked) for (const item of state.data.muc) byId.set(item.doiTuongId, item.hienTai);
  return {
    byId,
    ready: state.data !== null && !state.error,
    blocked: state.data?.blocked === true,
    error: state.error,
    reload: state.reload,
  };
}

export { rowParties };

function viewerFrom(me: Me | null, projectId: string): PartyViewer | null {
  if (!me) return null;
  const roles = (me.vaiTro ?? []).filter((role) => role.duAnId === null || role.duAnId === projectId);
  const permissions = [...roles.flatMap((role) => role.quyen), ...(me.quyenCapRieng ?? []).filter((grant) => grant.projectId === projectId).map((grant) => grant.permission)];
  return { external: me.taiKhoanNgoai === true, roles: roles.map((role) => role.vaiTro), permissions };
}

const dateTime = (value: string) => {
  const date = formatDate(value);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return date;
  return `${date} ${parsed.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
};

export function PartyStatusLabels({ current }: { current: PartyCurrent[] | undefined }) {
  if (!current || current.length === 0) return <span className="ui-chu-phu">—</span>;
  const byParty = new Map(current.map((row) => [row.ben, row.trangThai]));
  return (
    <span className="ui-cham-hang">
      {PARTY_SIDES.filter((party) => byParty.has(party)).map((party) => {
        const state = byParty.get(party) ?? '';
        return (
          <StatusBadge key={party} tone={partyStateTone(state)}>
            {PARTY_LABELS[party]}: {partyStateLabel(state)}
          </StatusBadge>
        );
      })}
    </span>
  );
}

export function PartyDots({ current }: { current: PartyCurrent[] | undefined }) {
  if (!current) return null;
  const byParty = new Map(current.map((row) => [row.ben, row.trangThai]));
  return (
    <span className="ui-cham-hang" aria-label={partyDotText(current)}>
      {PARTY_SIDES.map((party) => {
        const state = byParty.get(party);
        const tone = state ? partyStateTone(state) : 'trong';
        return <span key={party} className={`ui-cham ui-cham-${tone}`} title={`${PARTY_LABELS[party]}: ${state ? partyStateLabel(state) : 'Không theo dõi'}`} />;
      })}
    </span>
  );
}

export function PartyListView<T extends { id: string; trangThai: string }>({
  rows, ready, byId, blocked, error, statusOrder, statusLabel, noun, boardLabel, caption, columns, rowTone, empty, emptyFilter, renderCard,
}: {
  rows: readonly T[];
  ready: boolean;
  byId: ReadonlyMap<string, PartyCurrent[]>;
  blocked: boolean;
  error: string | null;
  statusOrder: readonly string[];
  statusLabel: (status: string) => string;
  noun: string;
  boardLabel: string;
  caption: string;
  columns: Column<T>[];
  rowTone?: (row: T) => 'loi' | 'cho' | undefined;
  empty: { title: string; hint?: string };
  emptyFilter: { title: string };
  renderCard: (row: T) => ReactNode;
}) {
  const narrow = useNarrow();
  const [filter, setFilter] = useState<PartyFilter>(EMPTY_PARTY_FILTER);
  const [cards, setCards] = useState(false);
  const filtering = filter.ben !== '' || filter.trangThai !== '';
  const filtered = rows.filter((row) => matchesPartyFilter(rowParties(ready, byId, row.id), filter));
  const showCards = cards && !narrow && rows.length > 0 && !(filtering && filtered.length === 0);
  const statuses = columnsOf(showCards ? filtered : [], statusOrder);
  return (
    <>
      <div className="ui-thanh ui-thanh-khung" role="group" aria-label="Lọc trạng thái theo bên">
        <SelectInput label="Bên" value={filter.ben} onChange={(e) => setFilter((f) => ({ ...f, ben: e.target.value as PartyFilter['ben'] }))}>
          <option value="">Mọi bên</option>
          {PARTY_SIDES.map((party) => (
            <option key={party} value={party}>
              {PARTY_LABELS[party]}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Trạng thái bên" value={filter.trangThai} onChange={(e) => setFilter((f) => ({ ...f, trangThai: e.target.value as PartyFilter['trangThai'] }))}>
          <option value="">Mọi trạng thái</option>
          {PARTY_STATES.map((state) => (
            <option key={state} value={state}>
              {partyStateLabel(state)}
            </option>
          ))}
        </SelectInput>
        {!narrow && (
          <Button variant="phu" className="bo-cuc-chi-may-tinh" aria-pressed={cards} onClick={() => setCards((value) => !value)}>
            {cards ? 'Dạng danh sách' : 'Dạng thẻ theo cột'}
          </Button>
        )}
      </div>
      {error && <Notice tone="loi">{error}</Notice>}
      {blocked && <Notice passive>Tài khoản này không xem trạng thái theo bên.</Notice>}
      {filtering && filtered.length === 0 ? (
        <Notice passive>{emptyFilter.title}</Notice>
      ) : showCards ? (
        <div className="ui-cot-trang-thai bo-cuc-chi-may-tinh" aria-label={boardLabel}>
          {statuses.map((status) => {
            const list = filtered.filter((row) => row.trangThai === status);
            return (
              <section key={status} className="ui-cot-trang-thai-cot" aria-label={`${statusLabel(status)}: ${list.length} ${noun}`}>
                <h3>
                  {statusLabel(status)} <span className="ui-chu-phu">({list.length})</span>
                </h3>
                {list.map((row) => (
                  <Fragment key={row.id}>{renderCard(row)}</Fragment>
                ))}
              </section>
            );
          })}
        </div>
      ) : (
        <DataTable caption={caption} columns={columns} rows={filtered} rowKey={(row) => row.id} rowTone={rowTone} empty={rows.length === 0 ? empty : emptyFilter} />
      )}
    </>
  );
}

function PartyUpdateDialog({ objectId, path, target, onClose, onDone }: { objectId: string; path: string; target: PartyTarget; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState<PartyUpdateForm>({ ben: target.ben, trangThai: '', ghiChu: '', tenNguoi: '' });
  const [file, setFile] = useState<File | null>(null);
  const behalf = target.mode === 'ghi-nhan-ho';
  const set = (change: Partial<PartyUpdateForm>) => setForm((current) => ({ ...current, ...change }));
  return (
    <Dialog
      open
      title={partyActionLabel(target)}
      onClose={onClose}
      footer={
        <ActionButton
          action={async () => {
            if (!form.trangThai) throw new Error('Cần chọn trạng thái.');
            let tepId: string | null = null;
            if (behalf) {
              if (!form.tenNguoi.trim()) throw new Error('Ghi nhận hộ phải ghi tên người của bên đó.');
              if (!file) throw new Error('Ghi nhận hộ phải đính kèm văn bản hoặc tệp.');
              const body = new FormData();
              body.append('tep', file);
              body.append('doiTuong', 'PartyStatusEvidence');
              body.append('doiTuongId', objectId);
              tepId = (await api.upload<{ id: string }>('/tep', body)).id;
            }
            await api.post(path, toPartyPayload(form, target.mode, tepId));
          }}
          onDone={onDone}
        >
          Lưu trạng thái bên
        </ActionButton>
      }
    >
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <SelectInput label="Trạng thái của bên" value={form.trangThai} onChange={(e) => set({ trangThai: e.target.value })}>
            <option value="">Chọn trạng thái</option>
            {PARTY_STATES.map((state) => (
              <option key={state} value={state}>
                {partyStateLabel(state)}
              </option>
            ))}
          </SelectInput>
          <TextArea label="Ghi chú trạng thái bên" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
          {behalf && (
            <>
              <TextInput label="Tên người của bên đó" value={form.tenNguoi} onChange={(e) => set({ tenNguoi: e.target.value })} hint="Bắt buộc khi ghi nhận hộ vì bên này chưa có tài khoản trên dự án." />
              <Field label="Văn bản hoặc tệp ghi nhận">
                <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </Field>
            </>
          )}
        </div>
      </form>
    </Dialog>
  );
}

export function PartyStatusPanel({ projectId, objectType, objectId, onChange }: { projectId: string; objectType: PartyObjectType; objectId: string; onChange: () => void }) {
  const path = PATH[objectType](objectId);
  const view = useLoad(async () => {
    try {
      return await api.get<PartyDetail>(path);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
      throw error;
    }
  }, [path]);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const [editing, setEditing] = useState<PartyTarget | null>(null);
  if (view.loading && !view.data) return null;
  if (view.error) return <Notice tone="loi">{view.error}</Notice>;
  if (!view.data) return null;
  const data = view.data;
  const tracked = data.hienTai.map((row) => row.ben);
  const viewer = viewerFrom(me.data, projectId);
  const targets = viewer ? partyUpdateTargets(viewer, objectType, tracked, data.coTaiKhoan) : [];
  const history = [...data.lichSu].sort((a, b) => (a.luc < b.luc ? 1 : a.luc > b.luc ? -1 : b.thuTu - a.thuTu));
  return (
    <Card title="Trạng thái theo bên">
      {allPartiesAgreed(data.hienTai) && (
        <Notice passive tone="dat" title="Mọi bên đang theo dõi đã đồng ý">
          Trạng thái theo bên không tự đổi luồng xử lý chính: không tự đóng, không tự trả lời. Người có quyền vẫn thao tác theo luồng hiện trường.
        </Notice>
      )}
      {data.hienTai.length === 0 ? (
        <p className="ui-chu-phu">Đối tượng này không theo dõi bên nào.</p>
      ) : (
        <div className="ui-cham-hang" aria-label="Trạng thái hiện tại của từng bên">
          <PartyStatusLabels current={data.hienTai} />
        </div>
      )}
      {targets.length > 0 && (
        <div className="ui-thanh">
          {targets.map((target) => (
            <Button key={`${target.mode}-${target.ben}`} variant={target.mode === 'ghi-nhan-ho' ? 'phu' : 'chinh'} onClick={() => setEditing(target)}>
              {partyActionLabel(target)}
            </Button>
          ))}
        </div>
      )}
      <Collapsible title="Lịch sử trạng thái theo bên">
        {history.length === 0 ? (
          <p className="ui-chu-phu">Chưa có lịch sử.</p>
        ) : (
          <ul className="ui-ds-gon" aria-label="Lịch sử trạng thái theo bên">
            {history.map((row) => (
              <li key={row.id}>
                {dateTime(row.luc)} — {PARTY_LABELS[row.ben as PartySide] ?? row.ben}: {partyStateLabel(row.trangThai)}
                {row.ghiNhanHo ? ` — ghi nhận hộ ${row.tenNguoi ?? '—'}` : ''}
                {row.nguoiCapNhat ? ` — ${row.nguoiCapNhat}` : ''}
                {row.ghiChu ? `: ${row.ghiChu}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Collapsible>
      {editing && <PartyUpdateDialog key={`${editing.mode}-${editing.ben}`} objectId={objectId} path={path} target={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); view.reload(); onChange(); }} />}
    </Card>
  );
}
