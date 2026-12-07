// M32-16b (docs/66 mục 7; docs/67 mục 4.5): màn hình "Số liệu đầu kỳ" của dự án (du-an/<mã>/so-dau-ky) — nguồn ô "số đầu kỳ" của báo cáo
// TONG_HOP_SXKD_NAM, THANH_TOAN_TAM_UNG_THANG trỏ về đây.
// - Kế toán, kế toán trưởng (SO_DAU_KY_NHAP) nhập ngày chốt và các số lũy kế theo cột báo cáo 368; kế toán trưởng (SO_DAU_KY_DUYET) duyệt → khóa;
//   người lập / người lưu gần nhất không tự duyệt; mở khóa phải ghi lý do. Nhật ký lập, sửa, duyệt, mở khóa hiện ở cuối trang.
// - Nút chỉ ẩn bớt theo quyền; máy chủ vẫn quyết. Dùng bộ thành phần components/ui.
import { Lock, LockOpen, Save } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { canDo, errorText, Status, useLoad, type Me } from '../components/common';
import {
  Breadcrumb, Button, Card, DataTable, DateInput, Dialog, FormActions, FormSection, Notice, PageHeader, StatusBadge, TextArea, TextInput, type Column,
} from '../components/ui';
import { formatDate, formatMoney } from '../format';
import {
  draftFromView, emptyDraft, HISTORY_LABELS, labelOf, OPENING_GROUPS, OPENING_STATUS_LABELS, openingActions, openingPayload,
  type OpeningDraft, type OpeningView,
} from '../projects/opening-model';
import { href } from '../router';

type History = OpeningView['nhatKy'][number];

function reasonOf(h: History): string {
  const c = h.chiTiet as { lyDo?: string } | null;
  return c && typeof c === 'object' && typeof c.lyDo === 'string' ? c.lyDo : '';
}

function UnlockDialog({ projectId, onClose, onDone }: { projectId: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!reason.trim()) { setError('Phải ghi lý do mở khóa.'); return; }
    setBusy(true);
    setError(null);
    try {
      await api.post(`/du-an/${projectId}/so-dau-ky/mo-khoa`, { lyDo: reason.trim() });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open title="Mở khóa số liệu đầu kỳ" onClose={onClose}>
      <p>Sau khi mở khóa, báo cáo thôi cộng số đầu kỳ của dự án này cho đến khi kế toán trưởng duyệt lại.</p>
      <TextArea label="Lý do mở khóa" required value={reason} onChange={(e) => setReason(e.target.value)} error={error ?? undefined} />
      <FormActions>
        <Button onClick={submit} disabled={busy}>{busy ? 'Đang xử lý…' : 'Mở khóa'}</Button>
        <Button variant="phu" onClick={onClose}>Đóng</Button>
      </FormActions>
    </Dialog>
  );
}

function OpeningForm({ projectId, view, editable, onSaved }: { projectId: string; view: OpeningView | null; editable: boolean; onSaved: () => void }) {
  const [draft, setDraft] = useState<OpeningDraft>(() => (view ? draftFromView(view) : emptyDraft()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<OpeningDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const save = async () => {
    setError(null);
    let body: Record<string, string | null>;
    try {
      body = openingPayload(draft);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setBusy(true);
    try {
      await api.put(`/du-an/${projectId}/so-dau-ky`, body);
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Số liệu">
      <FormSection title="Ngày chốt">
        <DateInput label="Ngày chốt số liệu" required value={draft.ngayChot} disabled={!editable} onChange={(e) => set({ ngayChot: e.target.value })}
          hint="Các số bên dưới là lũy kế đến hết ngày này; năm nay = năm của ngày chốt. Chứng từ trong phần mềm đến ngày chốt sẽ không được báo cáo cộng lại." />
      </FormSection>
      {OPENING_GROUPS.map((g) => (
        <FormSection key={g.title} title={g.title}>
          {g.fields.map((f) => (
            <TextInput
              key={f.key}
              label={`${labelOf(f.key, view)} (đồng)`}
              inputMode="numeric"
              value={draft.values[f.key]}
              disabled={!editable}
              placeholder="0"
              onChange={(e) => set({ values: { ...draft.values, [f.key]: e.target.value } })}
            />
          ))}
        </FormSection>
      ))}
      <TextArea label="Ghi chú" value={draft.ghiChu} disabled={!editable} onChange={(e) => set({ ghiChu: e.target.value })} />
      {error && <Notice tone="loi">{error}</Notice>}
      {editable && (
        <FormActions>
          <Button icon={<Save />} onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu số liệu đầu kỳ'}</Button>
        </FormActions>
      )}
    </Card>
  );
}

export function OpeningBalancePage({ projectId }: { projectId: string }) {
  const project = useLoad(() => api.get<{ code: string; name: string }>(`/du-an/${projectId}`), [projectId]);
  const me = useLoad(() => api.get<Me & { id?: string }>('/toi'), []);
  // Máy chủ trả null khi dự án chưa có số đầu kỳ — bọc lại để khung tải không hiểu nhầm là đang tải.
  const data = useLoad(() => api.get<OpeningView | null>(`/du-an/${projectId}/so-dau-ky`).then((v) => ({ v: v?.id ? v : null })), [projectId]);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  const can = { nhap: Boolean(me.data && canDo(me.data, 'SO_DAU_KY_NHAP', projectId)), duyet: Boolean(me.data && canDo(me.data, 'SO_DAU_KY_DUYET', projectId)) };
  const approve = async () => {
    setApproveError(null);
    try {
      await api.post(`/du-an/${projectId}/so-dau-ky/duyet`);
      data.reload();
    } catch (e) {
      setApproveError(errorText(e));
    }
  };
  const historyColumns: Column<History>[] = [
    { key: 'luc', header: 'Thời điểm', render: (h) => new Date(h.luc).toLocaleString('vi-VN') },
    { key: 'viec', header: 'Việc', render: (h) => HISTORY_LABELS[h.hanhDong] ?? h.hanhDong },
    { key: 'lyDo', header: 'Lý do', wide: true, render: (h) => reasonOf(h) || '—' },
  ];
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Số liệu đầu kỳ' }]} />
      <PageHeader title="Số liệu đầu kỳ khi chuyển sang phần mềm" />
      <Notice tone="tin" passive>
        Số lũy kế của công trình đến ngày chốt, theo cột báo cáo "Danh sách dự án" của 368: phần của 368, giá trị sau thuế, số nguyên đồng. Sau khi kế toán trưởng
        duyệt, báo cáo Tổng hợp sản xuất kinh doanh năm và Thanh toán – tạm ứng theo tháng cộng số này với số phát sinh trong phần mềm sau ngày chốt.
      </Notice>
      <Status state={data}>
        {({ v }) => {
          const actions = openingActions(v, can, me.data?.id ?? null);
          return (
            <>
              <Card
                title="Trạng thái"
                actions={(
                  <>
                    {actions.duyet && <Button icon={<Lock />} onClick={approve}>Duyệt và khóa</Button>}
                    {actions.moKhoa && <Button variant="phu" icon={<LockOpen />} onClick={() => setUnlockOpen(true)}>Mở khóa để sửa</Button>}
                  </>
                )}
              >
                {v ? (
                  <p>
                    <StatusBadge tone={v.trangThai === 'DA_DUYET' ? 'dat' : 'cho'}>{OPENING_STATUS_LABELS[v.trangThai]}</StatusBadge>
                    {` Ngày chốt ${formatDate(v.ngayChot)}. Dư tạm ứng đầu năm: ${formatMoney(v.duUngDauNam)} đ.`}
                    {v.duyetLuc ? ` Duyệt lúc ${new Date(v.duyetLuc).toLocaleString('vi-VN')}.` : ''}
                  </p>
                ) : (
                  <p>Dự án chưa có số liệu đầu kỳ.{can.nhap ? ' Nhập ngày chốt và các số lũy kế bên dưới rồi bấm "Lưu số liệu đầu kỳ".' : ''}</p>
                )}
                {v && v.noDauKyDaPhanBo && v.noDauKyDaPhanBo !== '0' && (
                  <p className="ui-chu-phu">{`Tiền thu sau ngày chốt đã trả nợ phiếu giá đầu kỳ: ${formatMoney(v.noDauKyDaPhanBo)} đ; nợ đầu kỳ còn lại ${formatMoney(v.noDauKyConLai)} đ (phân bổ ở thẻ Thu chi của hợp đồng nhận thầu).`}</p>
                )}
                {v?.trangThai === 'NHAP' && actions.tuDuyet && can.duyet && <Notice tone="cho">Bạn đã lập hoặc sửa số liệu này nên không tự duyệt được; cần kế toán trưởng khác duyệt.</Notice>}
                {v?.trangThai === 'NHAP' && <p className="ui-chu-phu">Chưa duyệt: báo cáo chưa cộng số đầu kỳ này.</p>}
                {approveError && <Notice tone="loi">{approveError}</Notice>}
              </Card>
              <OpeningForm key={`${v?.id ?? 'moi'}-${v?.trangThai ?? ''}-${v?.nhatKy.length ?? 0}`} projectId={projectId} view={v} editable={actions.sua} onSaved={data.reload} />
              {v && (
                <Card title="Nhật ký">
                  <DataTable caption="Nhật ký số liệu đầu kỳ" columns={historyColumns} rows={v.nhatKy} rowKey={(h) => `${h.luc}-${h.hanhDong}`} empty={{ title: 'Chưa có nhật ký.' }} />
                </Card>
              )}
              {unlockOpen && <UnlockDialog projectId={projectId} onClose={() => setUnlockOpen(false)} onDone={() => { setUnlockOpen(false); data.reload(); }} />}
            </>
          );
        }}
      </Status>
    </section>
  );
}
