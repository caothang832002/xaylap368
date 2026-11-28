// M14-3b (docs/51 mục M14.6 màn hình 3): ỦY QUYỀN DUYỆT — ủy quyền của tôi (lập, thu hồi), ủy quyền tôi đang nhận; người có
// UY_QUYEN_QUAN_LY xem tất cả, lập hộ (phải ghi văn bản), thu hồi của người khác. Đây là ủy quyền duyệt NỘI BỘ trong phần mềm, không thay
// giấy ủy quyền pháp lý (liên quan đề xuất PL-49 — CHUA-DOI-CHIEU). Máy chủ kiểm: chỉ ủy quyền phần quyền duyệt mình đang có, không ủy
// quyền tiếp, thời hạn, trần số tiền. Dùng bộ thành phần chung (docs/60).
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { ApprovalTabs } from '../approvals/ApprovalTabs';
import { DELEGATION_STATUS, delegationPayload, DOC_TYPE_CODES, DOC_TYPE_NAMES, formatInstant, isoToLocal, scopeText, type Delegation, type DelegationDraft, type DelegationList } from '../approvals/settings-model';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, CheckInput, DataTable, Dialog, FormSection, Notice, PageHeader, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

interface Person {
  id: string;
  hoTen: string;
}

type MeWithId = Me & { id?: string };

function DelegationTable({ caption, rows, projectCode, canRevoke, onChanged, empty }: { caption: string; rows: Delegation[]; projectCode: (id: string) => string; canRevoke: (d: Delegation) => boolean; onChanged: () => void; empty: string }) {
  const columns: Column<Delegation>[] = [
    { key: 'uq', header: 'Người ủy quyền', render: (d) => d.nguoiUyQuyen.hoTen ?? 'người dùng' },
    { key: 'nhan', header: 'Người được ủy quyền', render: (d) => d.nguoiDuocUyQuyen.hoTen ?? 'người dùng' },
    { key: 'pham-vi', header: 'Phạm vi', wide: true, render: (d) => scopeText(d, projectCode) },
    { key: 'thoi-han', header: 'Thời hạn', render: (d) => `${formatInstant(d.tuLuc)} – ${formatInstant(d.denLuc)}` },
    { key: 'ly-do', header: 'Lý do, văn bản', render: (d) => (d.vanBan ? `${d.lyDo} · ${d.vanBan}` : d.lyDo) },
    { key: 'trang-thai', header: 'Trạng thái', render: (d) => <StatusBadge tone={DELEGATION_STATUS[d.trangThai].tone}>{DELEGATION_STATUS[d.trangThai].text}</StatusBadge> },
    {
      key: 'thao-tac',
      header: 'Thao tác',
      render: (d) =>
        d.trangThai === 'HIEU_LUC' && canRevoke(d) ? (
          <ActionButton small variant="phu" action={() => api.post(`/uy-quyen/${d.id}/thu-hoi`, {})} onDone={onChanged} confirm={`Thu hồi ủy quyền cho ${d.nguoiDuocUyQuyen.hoTen ?? 'người dùng'}? Có hiệu lực ngay ở lần duyệt tiếp theo.`}>
            Thu hồi
          </ActionButton>
        ) : null,
    },
  ];
  return <DataTable caption={caption} columns={columns} rows={rows} rowKey={(d) => d.id} empty={{ title: empty }} />;
}

function newDraft(myId: string | null): DelegationDraft {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1, 0);
  const end = new Date(start.getTime() + 7 * 86_400_000);
  return { nguoiUyQuyenId: myId ?? '', nguoiDuocUyQuyenId: '', loaiChungTu: [], duAnIds: [], tranSoTien: '', tuLuc: isoToLocal(start), denLuc: isoToLocal(end), lyDo: '', vanBan: '' };
}

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

function DelegationDialog({ me, manager, projects, onClose, onDone }: { me: MeWithId | null; manager: boolean; projects: ProjectOption[]; onClose: () => void; onDone: () => void }) {
  const myId = me?.id ?? null;
  const [draft, setDraft] = useState<DelegationDraft>(() => newDraft(myId));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const people = useLoad(() => api.get<Person[]>('/uy-quyen/nguoi-dung'), []);
  const list = Array.isArray(people.data) ? people.data : [];
  const onBehalf = manager && draft.nguoiUyQuyenId !== '' && draft.nguoiUyQuyenId !== myId;
  const set = (change: Partial<DelegationDraft>) => setDraft((d) => ({ ...d, ...change }));
  const save = async () => {
    setError(null);
    try {
      const payload = delegationPayload(draft, myId);
      setBusy(true);
      await api.post('/uy-quyen', payload);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title="Lập ủy quyền duyệt"
      onClose={onClose}
      footer={
        <>
          {error && (
            <span className="ui-chu-loi" role="alert">
              {error}
            </span>
          )}
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Đang lưu…' : 'Lập ủy quyền'}
          </Button>
        </>
      }
    >
      <p className="ui-chu-phu">Chỉ ủy quyền phần quyền duyệt người ủy quyền đang có; người được ủy quyền không ủy quyền tiếp được. Ủy quyền nội bộ trong phần mềm, không thay giấy ủy quyền pháp lý.</p>
      {people.error && <Notice tone="loi">{people.error}</Notice>}
      <div className="ui-luoi-o">
        {manager && (
          <SelectInput label="Người ủy quyền" value={draft.nguoiUyQuyenId} onChange={(e) => set({ nguoiUyQuyenId: e.target.value })} hint="Chọn người khác là lập hộ — phải ghi văn bản ủy quyền.">
            {myId && <option value={myId}>Tôi</option>}
            {list
              .filter((p) => p.id !== myId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.hoTen}
                </option>
              ))}
          </SelectInput>
        )}
        <SelectInput label="Người được ủy quyền" required value={draft.nguoiDuocUyQuyenId} onChange={(e) => set({ nguoiDuocUyQuyenId: e.target.value })}>
          <option value="">— Chọn người —</option>
          {list
            .filter((p) => p.id !== (onBehalf ? draft.nguoiUyQuyenId : myId))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.hoTen}
              </option>
            ))}
        </SelectInput>
        <TextInput label="Từ (ngày giờ)" type="datetime-local" required value={draft.tuLuc} onChange={(e) => set({ tuLuc: e.target.value })} />
        <TextInput label="Đến (ngày giờ)" type="datetime-local" required value={draft.denLuc} onChange={(e) => set({ denLuc: e.target.value })} />
        <TextInput label="Trần số tiền mỗi chứng từ (đồng)" inputMode="numeric" value={draft.tranSoTien} onChange={(e) => set({ tranSoTien: e.target.value })} hint="Bỏ trống = không đặt trần. Chứng từ vượt trần thì không duyệt thay được." />
      </div>
      <FormSection title="Loại chứng từ (không chọn loại nào = mọi loại)">
          {DOC_TYPE_CODES.map((code) => (
            <CheckInput key={code} checked={draft.loaiChungTu.includes(code)} onChange={() => set({ loaiChungTu: toggle(draft.loaiChungTu, code) })}>
              {DOC_TYPE_NAMES[code]}
            </CheckInput>
          ))}
      </FormSection>
      <FormSection title="Dự án (không chọn dự án nào = mọi dự án người ủy quyền có vai trò duyệt)">
          {projects.map((p) => (
            <CheckInput key={p.id} checked={draft.duAnIds.includes(p.id)} onChange={() => set({ duAnIds: toggle(draft.duAnIds, p.id) })}>
              {p.code} – {p.name}
            </CheckInput>
          ))}
      </FormSection>
      <TextArea label="Lý do" required value={draft.lyDo} onChange={(e) => set({ lyDo: e.target.value })} placeholder="Ví dụ: đi công tác, nghỉ phép" />
      <TextInput label={onBehalf ? 'Văn bản ủy quyền (bắt buộc khi lập hộ)' : 'Văn bản ủy quyền (nếu có)'} required={onBehalf} value={draft.vanBan} onChange={(e) => set({ vanBan: e.target.value })} />
    </Dialog>
  );
}

export function ApprovalDelegationsPage() {
  const meState = useLoad(() => api.get<MeWithId>('/toi'), []);
  const me = meState.data ?? null;
  const myId = me?.id ?? null;
  // Quyền chỉ để ẩn bớt nút; máy chủ quyết định. Chưa tải được thông tin người dùng thì cứ hiện nút lập.
  const manager = me !== null && canDo(me, 'UY_QUYEN_QUAN_LY', null);
  const canCreate = me === null || canDo(me, 'UY_QUYEN_LAP', 'BAT_KY') || manager;
  const state = useLoad(() => api.get<DelegationList>(`/uy-quyen${manager ? '?tatCa=1' : ''}`), [manager]);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an'), []);
  const projectList = Array.isArray(projects.data) ? projects.data : [];
  const projectCode = (id: string) => projectList.find((p) => p.id === id)?.code ?? 'dự án khác';
  const [creating, setCreating] = useState(false);
  return (
    <section>
      <PageHeader
        title="Ủy quyền duyệt"
        actions={
          canCreate ? (
            <Button icon={<Plus />} onClick={() => setCreating(true)}>
              Lập ủy quyền
            </Button>
          ) : undefined
        }
      />
      <ApprovalTabs active="uy-quyen" />
      <Status state={state}>
        {(b) => (
          <>
            <Notice tone="tin" passive>
              {b.ghiChu} Hết hạn hoặc thu hồi có hiệu lực ngay ở lần duyệt tiếp theo; bước duyệt ghi rõ "duyệt thay cho …".
            </Notice>
            <Card title="Ủy quyền của tôi">
              <DelegationTable caption="Ủy quyền của tôi" rows={b.cuaToi} projectCode={projectCode} canRevoke={() => true} onChanged={state.reload} empty="Bạn chưa ủy quyền cho ai." />
            </Card>
            <Card title="Tôi đang nhận">
              <DelegationTable caption="Ủy quyền tôi đang nhận" rows={b.toiNhan} projectCode={projectCode} canRevoke={() => manager} onChanged={state.reload} empty="Không có ai ủy quyền duyệt cho bạn." />
            </Card>
            {b.tatCa && (
              <Card title="Tất cả ủy quyền (quản trị)">
                <DelegationTable caption="Tất cả ủy quyền" rows={b.tatCa} projectCode={projectCode} canRevoke={() => true} onChanged={state.reload} empty="Chưa có ủy quyền nào." />
              </Card>
            )}
          </>
        )}
      </Status>
      {creating && (
        <DelegationDialog
          me={me}
          manager={manager}
          projects={projectList}
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            state.reload();
          }}
        />
      )}
      {myId === null && meState.error ? <p className="ui-chu-phu">Chưa tải được thông tin tài khoản; máy chủ vẫn kiểm quyền khi lập ủy quyền.</p> : null}
    </section>
  );
}

