// Lô vật tư có tem QR của một dự án.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Breadcrumb, Button, Card, Notice, PageHeader, PrintLabel, QrCode, scanUrl, Table, TextInput } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import { QrLookupBox } from './QrLabelPage';

interface Lot {
  id: string;
  ma: string;
  soLo: string | null;
  tenVatTu: string | null;
  khoiLuong: string;
  donVi: string;
  hanKiemTra: string | null;
  hetHan: boolean;
  trangThai: string;
  duongDan: string;
  canhBao: string | null;
}

export function MaterialLotsPage({ projectId }: { projectId: string }) {
  const lots = useLoad(() => api.get<Lot[]>(`/du-an/${projectId}/lo-vat-tu`), [projectId]);
  const materials = useLoad(() => api.get<{ id: string; ma: string; ten: string }[]>('/vat-tu').catch(() => []), []);
  const [form, setForm] = useState({ vatTuId: '', ma: '', soLo: '', khoiLuong: '', donVi: '', hanKiemTra: '' });
  const [printId, setPrintId] = useState<string | null>(null);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Vật tư', href: href(`du-an/${projectId}/kho`) }, { label: 'Lô vật tư' }]} />
      <PageHeader title="Nhãn QR lô vật tư" />
      <Notice passive tone="tin">Tem chỉ chứa mã ngẫu nhiên. Quét để xem lịch sử nhập, bàn giao và hạn kiểm tra. Hết hạn là cảnh báo, không tự chặn xuất kho.</Notice>
      <QrLookupBox />
      <Card title="Lập lô">
        <select value={form.vatTuId} onChange={(e) => setForm({ ...form, vatTuId: e.target.value })}>
          <option value="">Chọn vật tư</option>
          {(materials.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.ma} — {m.ten}</option>)}
        </select>
        <TextInput label="Mã lô" value={form.ma} onChange={(e) => setForm({ ...form, ma: e.target.value })} />
        <TextInput label="Số lô nhà cung cấp" value={form.soLo} onChange={(e) => setForm({ ...form, soLo: e.target.value })} />
        <TextInput label="Khối lượng" value={form.khoiLuong} onChange={(e) => setForm({ ...form, khoiLuong: e.target.value })} />
        <TextInput label="Đơn vị" value={form.donVi} onChange={(e) => setForm({ ...form, donVi: e.target.value })} />
        <TextInput label="Hạn kiểm tra" type="date" value={form.hanKiemTra} onChange={(e) => setForm({ ...form, hanKiemTra: e.target.value })} />
        <ActionButton
          action={() => api.post(`/du-an/${projectId}/lo-vat-tu`, { vatTuId: form.vatTuId, ma: form.ma, soLo: form.soLo || undefined, khoiLuong: form.khoiLuong, donVi: form.donVi, hanKiemTra: form.hanKiemTra || null })}
          onDone={() => { setForm({ vatTuId: '', ma: '', soLo: '', khoiLuong: '', donVi: '', hanKiemTra: '' }); lots.reload(); }}
        >
          Lưu lô và cấp tem
        </ActionButton>
      </Card>
      <Status state={lots}>
        {(rows) => (
          <Table>
            <thead><tr><th>Mã</th><th>Vật tư</th><th>Khối lượng</th><th>Hạn kiểm tra</th><th></th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.ma}{row.soLo ? ` (${row.soLo})` : ''}</td>
                  <td>{row.tenVatTu ?? '—'}</td>
                  <td>{row.khoiLuong} {row.donVi}</td>
                  <td>{row.hanKiemTra ? formatDate(row.hanKiemTra) : '—'}{row.hetHan ? ' quá hạn' : ''}</td>
                  <td><Button small variant="phu" onClick={() => setPrintId(row.id)}>In</Button></td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Status>
      {printId && lots.data && (
        <Card title="Tem in">
          {(() => {
            const row = lots.data.find((r) => r.id === printId);
            if (!row) return null;
            return (
              <>
                <QrCode value={scanUrl(row.duongDan)} label={`Tem lô ${row.ma}`} size={160} />
                <p>{row.ma} — {row.tenVatTu}</p>
                {row.canhBao && <Notice tone="cho">{row.canhBao}</Notice>}
                <Button variant="phu" onClick={() => window.print()}>In</Button>
                <PrintLabel duongDan={row.duongDan} title={row.ma}><p>{row.tenVatTu}</p></PrintLabel>
              </>
            );
          })()}
        </Card>
      )}
    </section>
  );
}
