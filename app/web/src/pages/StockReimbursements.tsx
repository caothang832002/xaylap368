// M32-15b (docs/67 mục 11 điểm 3): thẻ "Hoàn ứng đội" của vật tư, kho dự án — đội trưởng gom các khoản mình đã tự quyết theo hạn mức (đơn
// mua, đề nghị chi) trong một kỳ thành đề nghị hoàn ứng, trình luồng duyệt thường; người duyệt thấy danh sách khoản kèm liên kết chứng từ.
// Máy chủ chọn khoản, cộng tiền, kiểm quyền; giao diện chỉ hiện số máy chủ trả. Giao diện theo docs/60: chỉ dùng bộ thành phần components/ui.
import { useState } from 'react';
import { api } from '../api';
import { ApprovalFlow } from '../approvals/ApprovalFlow';
import { BranchDecisionGate } from '../approvals/BranchDecision';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Card, DataTable, DateInput, Notice, StatusBadge, Table, TextInput, type Column } from '../components/ui';
import { formatDate, formatMoney } from '../format';
import { href } from '../router';
import {
  itemLink,
  periodProblem,
  REIMBURSEMENT_STATUS_LABELS,
  REIMBURSEMENT_STATUS_TONE,
  type Reimbursement,
  type ReimbursementHeader,
  type ReimbursementItem,
  type ReimbursementPreview,
} from '../stock/reimbursement-model';
import { goTo } from './CreateForms';

const status = (s: Reimbursement['trangThai']) => <StatusBadge tone={REIMBURSEMENT_STATUS_TONE[s]}>{REIMBURSEMENT_STATUS_LABELS[s]}</StatusBadge>;
const askReason = (question: string): string => {
  const text = window.prompt(question);
  if (!text?.trim()) throw new Error('Cần ghi lý do.');
  return text.trim();
};

export function ReimbursementsTab({ projectId, itemId }: { projectId: string; itemId: string | null }) {
  const list = useLoad(() => api.get<ReimbursementHeader[]>(`/du-an/${projectId}/hoan-ung`), [projectId]);
  const canCreate = usePermission('HOAN_UNG_LAP', projectId);
  const columns: Column<ReimbursementHeader>[] = [
    { key: 'so', header: 'Số đề nghị', render: (r) => <a href={href(`du-an/${projectId}/kho/hoan-ung/${r.id}`)}>{r.so}</a> },
    { key: 'ky', header: 'Kỳ', render: (r) => `${formatDate(r.tuNgay)} – ${formatDate(r.denNgay)}` },
    { key: 'lap', header: 'Đội trưởng', wide: true, render: (r) => r.nguoiLap.hoTen ?? '—' },
    { key: 'trang-thai', header: 'Trạng thái', render: (r) => status(r.trangThai) },
    { key: 'tong', header: 'Tổng (đồng, gồm thuế)', numeric: true, render: (r) => formatMoney(r.tongTien) },
  ];
  return (
    <>
      {itemId && <ReimbursementDetail key={itemId} id={itemId} projectId={projectId} onChange={list.reload} />}
      {canCreate && !itemId && <ReimbursementCreateForm projectId={projectId} />}
      <Status state={list}>
        {(rows) => (
          <DataTable
            caption="Đề nghị hoàn ứng của đội"
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id}
            rowTone={(r) => (r.trangThai === 'CHO_DUYET' ? 'cho' : undefined)}
            empty={{ title: 'Chưa có đề nghị hoàn ứng nào.', hint: 'Đội trưởng gom các khoản đã tự quyết theo hạn mức (đơn mua, đề nghị chi) để đề nghị hoàn ứng.' }}
          />
        )}
      </Status>
    </>
  );
}

function ItemsTable({ items, projectId, caption }: { items: readonly ReimbursementItem[]; projectId: string; caption: string }) {
  return (
    <Table aria-label={caption}>
      <thead>
        <tr>
          <th>Ngày tự quyết</th>
          <th>Loại chứng từ</th>
          <th>Chứng từ</th>
          <th className="num">Số tiền (đồng, gồm thuế)</th>
        </tr>
      </thead>
      <tbody>
        {items.map((i) => {
          const link = itemLink(i, projectId);
          const text = i.tieuDe ?? i.tenLoai;
          return (
            <tr key={i.phienDuyetId}>
              <td>{formatDate(i.ngay)}</td>
              <td>{i.tenLoai}</td>
              <td>{link ? <a href={href(link)}>{text}</a> : text}</td>
              <td className="num">{formatMoney(i.soTien)}</td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

function ReimbursementCreateForm({ projectId }: { projectId: string }) {
  const [tuNgay, setTuNgay] = useState('');
  const [denNgay, setDenNgay] = useState('');
  const [ghiChu, setGhiChu] = useState('');
  const [preview, setPreview] = useState<ReimbursementPreview | null>(null);
  const problem = periodProblem(tuNgay, denNgay);
  return (
    <Card title="Lập đề nghị hoàn ứng">
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <DateInput label="Từ ngày" value={tuNgay} onChange={(e) => { setTuNgay(e.target.value); setPreview(null); }} />
        <DateInput label="Đến ngày" value={denNgay} onChange={(e) => { setDenNgay(e.target.value); setPreview(null); }} />
        <TextInput label="Ghi chú" value={ghiChu} onChange={(e) => setGhiChu(e.target.value)} />
      </form>
      <p className="ui-chu-phu ui-chu-nho">Phần mềm gom các khoản bạn đã tự quyết theo hạn mức trong kỳ, chưa nằm trong đề nghị nào; chứng từ gốc đã hủy không được gom.</p>
      <div className="ui-thanh">
        <ActionButton variant="phu" action={async () => { if (problem) throw new Error(problem); return api.get<ReimbursementPreview>(`/du-an/${projectId}/hoan-ung/khoan-tu-quyet?tuNgay=${tuNgay}&denNgay=${denNgay}`); }} onDone={(r) => setPreview(r as ReimbursementPreview)}>
          Xem các khoản
        </ActionButton>
        <ActionButton action={async () => { if (problem) throw new Error(problem); return api.post<Reimbursement>(`/du-an/${projectId}/hoan-ung`, { tuNgay, denNgay, ghiChu: ghiChu.trim() || null }); }} onDone={(r) => goTo(`du-an/${projectId}/kho/hoan-ung/${(r as Reimbursement).id}`)}>
          Lập đề nghị
        </ActionButton>
      </div>
      {preview && (preview.khoan.length === 0 ? <Notice passive>Không có khoản tự quyết nào trong kỳ này chưa được đề nghị hoàn ứng.</Notice> : (
        <>
          <ItemsTable items={preview.khoan} projectId={projectId} caption="Các khoản tự quyết trong kỳ" />
          <p>Tổng: <strong>{formatMoney(preview.tongTien)} đồng</strong></p>
        </>
      ))}
    </Card>
  );
}

function ReimbursementDetail({ id, projectId, onChange }: { id: string; projectId: string; onChange: () => void }) {
  const detail = useLoad(() => api.get<Reimbursement>(`/hoan-ung/${id}`), [id]);
  const done = () => {
    detail.reload();
    onChange();
  };
  return (
    <Status state={detail}>
      {(r) => (
        <Card title={`Đề nghị hoàn ứng ${r.so} — ${r.nguoiLap.hoTen ?? 'đội trưởng'}`} actions={<>{status(r.trangThai)} <a href={href(`du-an/${projectId}/kho/hoan-ung`)}>Đóng</a></>}>
          <p>
            Kỳ {formatDate(r.tuNgay)} – {formatDate(r.denNgay)}. Tổng đề nghị hoàn ứng: <strong>{formatMoney(r.tongTien)} đồng</strong> (gồm thuế GTGT, {r.khoan.length} khoản tự quyết).
          </p>
          {r.ghiChu && <p className="ui-chu-phu">Ghi chú: {r.ghiChu}</p>}
          {r.khoan.length === 0 ? <Notice passive>Đề nghị chưa có khoản nào.</Notice> : <ItemsTable items={r.khoan} projectId={projectId} caption={`Các khoản tự quyết của đề nghị ${r.so}`} />}
          {r.yKien && <p className="ui-chu-phu">{r.trangThai === 'HUY' ? 'Lý do hủy' : 'Ý kiến người duyệt'}: {r.yKien}</p>}
          <div className="ui-thanh">
            {r.trangThai === 'NHAP' && r.laNguoiLap && (
              <ActionButton action={() => api.post(`/hoan-ung/${r.id}/trinh`)} onDone={done} confirm={`Trình đề nghị hoàn ứng ${r.so}?`}>
                Trình duyệt
              </ActionButton>
            )}
            {r.suaDuoc && (
              <ActionButton variant="phu" action={() => api.put(`/hoan-ung/${r.id}`, { tuNgay: r.tuNgay, denNgay: r.denNgay, ghiChu: r.ghiChu })} onDone={done}>
                Gom lại khoản
              </ActionButton>
            )}
            {r.trangThai === 'CHO_DUYET' && (
              <>
                <BranchDecisionGate loai="DE_NGHI_HOAN_UNG" chungTuId={r.id} send={(d, extra, yKien) => (d === 'DUYET' ? api.post(`/hoan-ung/${r.id}/duyet`, { yKien: yKien || null, ...extra }) : api.post(`/hoan-ung/${r.id}/tra-lai`, { lyDo: yKien, ...extra }))} onDone={done}>
                  <ActionButton action={() => api.post(`/hoan-ung/${r.id}/duyet`, {})} onDone={done} confirm={`Duyệt đề nghị hoàn ứng ${r.so}?`}>
                    Duyệt
                  </ActionButton>
                </BranchDecisionGate>
                <ActionButton variant="phu" action={async () => api.post(`/hoan-ung/${r.id}/tra-lai`, { lyDo: askReason('Lý do trả lại đề nghị hoàn ứng:') })} onDone={done}>
                  Trả lại
                </ActionButton>
              </>
            )}
            {r.laNguoiLap && ['NHAP', 'CHO_DUYET', 'TRA_LAI'].includes(r.trangThai) && (
              <ActionButton variant="phu" action={async () => api.post(`/hoan-ung/${r.id}/huy`, { lyDo: askReason('Lý do hủy đề nghị hoàn ứng (các khoản được trả lại để gom vào đề nghị khác):') })} onDone={done}>
                Hủy đề nghị
              </ActionButton>
            )}
          </div>
          <p className="ui-chu-phu ui-chu-nho">Đề nghị hoàn ứng đi luồng duyệt thường theo bảng hạn mức; người lập không tự duyệt (máy chủ kiểm tra).</p>
          <ApprovalFlow key={r.trangThai} loai="DE_NGHI_HOAN_UNG" chungTuId={r.id} />
        </Card>
      )}
    </Status>
  );
}
