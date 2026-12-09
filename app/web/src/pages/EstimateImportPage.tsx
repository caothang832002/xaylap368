// Nhập dự toán Excel Eta/GXD. Xem trước, sửa ghép cột bằng cách chọn lại tệp, rồi mới ghi. Mã định mức được giữ.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Breadcrumb, ButtonLink, Card, Notice, PageHeader, SelectInput, Table } from '../components/ui';
import { href } from '../router';

interface ContractRow { id: string; number: string }
interface ContractDetail { id: string; parts: { id: string; code: string; name: string }[]; versions: { id: string; seq: number; status: string }[] }
interface BudgetList { phienBan: { id: string; phienBan: number; trangThai: string }[] }
interface PreviewRow { dong: number; maDinhMuc: string | null; maHieu: string | null; tenCongTac: string; donVi: string | null; khoiLuong: string; donGia: string; thanhTien: string; lech: boolean }
interface Preview { phanMem: string; trangTinh: string; dongTieuDe: number; tongDong: number; soDongLech: number; ghiChu: string; loi: string[]; canhBao: string[]; dong: PreviewRow[] }

export function EstimateImportPage({ projectId }: { projectId: string }) {
  const contracts = useLoad(() => api.get<ContractRow[]>(`/du-an/${projectId}/hop-dong`).catch(() => [] as ContractRow[]), [projectId]);
  const budgets = useLoad(() => api.get<BudgetList>(`/du-an/${projectId}/chi-phi/du-toan`).catch(() => ({ phienBan: [] })), [projectId]);
  const [contractId, setContractId] = useState('');
  const detail = useLoad(() => (contractId ? api.get<ContractDetail>(`/hop-dong/${contractId}`) : Promise.resolve(null)), [contractId]);
  const [versionId, setVersionId] = useState('');
  const [partId, setPartId] = useState('');
  const [budgetId, setBudgetId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [accept, setAccept] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const form = () => {
    const body = new FormData();
    if (file) body.append('tep', file);
    if (accept) body.append('chapNhanLech', 'true');
    return body;
  };

  return (
    <section>
      <Breadcrumb items={[{ label: 'Chi phí', href: href(`du-an/${projectId}/chi-phi`) }, { label: 'Nhập dự toán Excel' }]} />
      <PageHeader title="Nhập dự toán từ Excel" actions={<ButtonLink variant="phu" href={href(`du-an/${projectId}/chi-phi/du-toan`)}>Về chi phí</ButtonLink>} />
      <Notice passive tone="cho">Bố cục Eta và GXD trong phần mềm là bố cục giả lập. Phải đối chiếu tệp xuất thật của 368 trước khi dùng cho hợp đồng (PL-51, chưa đối chiếu). Mã định mức được giữ riêng với mã hiệu.</Notice>
      <Card title="Tệp">
        <input type="file" accept=".xlsx,.xls" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); setDone(null); }} />
        <label><input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} /> Chấp nhận dòng lệch thành tiền</label>
        <ActionButton
          action={async () => {
            const result = await api.upload<Preview>(`/du-an/${projectId}/du-toan-excel/doc-thu`, form());
            setPreview(result);
            setDone(null);
            return result;
          }}
        >
          Xem trước
        </ActionButton>
      </Card>
      {preview && (
        <Card title={`Xem trước — ${preview.phanMem}, trang ${preview.trangTinh}, ${preview.tongDong} dòng`}>
          <p>{preview.ghiChu}</p>
          {preview.loi.length > 0 && <Notice tone="loi">{preview.loi.join(' ')}</Notice>}
          <Table>
            <thead><tr><th>Dòng</th><th>Mã định mức</th><th>Mã hiệu</th><th>Tên</th><th>KL</th><th>Thành tiền</th></tr></thead>
            <tbody>
              {preview.dong.slice(0, 30).map((row) => (
                <tr key={row.dong}><td>{row.dong}</td><td>{row.maDinhMuc ?? '—'}</td><td>{row.maHieu ?? '—'}</td><td>{row.tenCongTac}</td><td>{row.khoiLuong}</td><td>{row.thanhTien}{row.lech ? ' (lệch)' : ''}</td></tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
      <Card title="Ghi vào">
        <Status state={contracts}>
          {(rows) => (
            <SelectInput label="Hợp đồng (ghi BOQ)" value={contractId} onChange={(e) => { setContractId(e.target.value); setVersionId(''); setPartId(''); }}>
              <option value="">Không ghi BOQ</option>
              {rows.map((c) => <option key={c.id} value={c.id}>{c.number}</option>)}
            </SelectInput>
          )}
        </Status>
        {detail.data && (
          <>
            <SelectInput label="Phiên bản nháp" value={versionId} onChange={(e) => setVersionId(e.target.value)}>
              <option value="">Chọn phiên bản</option>
              {detail.data.versions.filter((v) => v.status === 'NHAP').map((v) => <option key={v.id} value={v.id}>Phiên bản {v.seq}</option>)}
            </SelectInput>
            <SelectInput label="Phần hợp đồng" value={partId} onChange={(e) => setPartId(e.target.value)}>
              <option value="">Chọn phần</option>
              {detail.data.parts.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
            </SelectInput>
          </>
        )}
        <Status state={budgets}>
          {(list) => (
            <SelectInput label="Dự toán nội bộ nháp" value={budgetId} onChange={(e) => setBudgetId(e.target.value)}>
              <option value="">Không ghi dự toán nội bộ</option>
              {list.phienBan.filter((b) => b.trangThai === 'NHAP').map((b) => <option key={b.id} value={b.id}>Phiên bản {b.phienBan}</option>)}
            </SelectInput>
          )}
        </Status>
        <ActionButton
          action={async () => {
            const body = form();
            const dich = versionId && partId && budgetId ? 'CA_HAI' : budgetId ? 'DU_TOAN' : 'BOQ';
            body.append('dich', dich);
            if (contractId) body.append('hopDongId', contractId);
            if (versionId) body.append('phienBanId', versionId);
            if (partId) body.append('phanId', partId);
            if (budgetId) body.append('duToanId', budgetId);
            const result = await api.upload<{ soDongBoq: number; soDongDuToan: number; phanMem: string }>(`/du-an/${projectId}/du-toan-excel/ghi`, body);
            setDone(`Đã ghi ${result.soDongBoq} dòng BOQ và ${result.soDongDuToan} dòng dự toán nội bộ (${result.phanMem}).`);
            return result;
          }}
        >
          Ghi sau khi đã xem trước
        </ActionButton>
        {done && <Notice tone="dat">{done}</Notice>}
      </Card>
    </section>
  );
}
