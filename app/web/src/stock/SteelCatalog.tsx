// M32-13 (docs/67 mục 6.12): bảng đường kính, đơn trọng của danh mục vật tư (sửa từng vật tư) và nhập hàng loạt từ Excel (xem trước rồi mới ghi).
// Quyền KHO_DANH_MUC_SUA do máy chủ kiểm lại mỗi lệnh. Đổi đơn trọng không đổi phiếu cũ (phiếu đã chụp đơn trọng).
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import { Button, DataTable, Field, Notice, TextInput } from '../components/ui';
import { formatQuantity } from '../format';
import { steelFieldsPayload, type Material } from './model';

interface SteelPreview {
  trangTinh: string | null;
  soDongDoc: number;
  soDongHopLe: number;
  loi: string[];
  daGhi: boolean;
  soCapNhat: number;
  xemTruoc: { dong: number; ma: string; ten: string; donVi: string; duongKinhMm: number | null; donTrongKgM: string | null; donTrongCu: string | null }[];
}

export function SteelCatalog() {
  const materials = useLoad(() => api.get<Material[]>('/vat-tu?tatCa=1'), []);
  const [editing, setEditing] = useState<{ id: string; duongKinh: string; donTrong: string } | null>(null);
  return (
    <>
      <p className="ui-chu-phu ui-chu-nho">Đơn trọng theo bảng công ty dùng — phần mềm không có giá trị mặc định. Đổi đơn trọng không làm đổi các phiếu kho đã lập.</p>
      <Status state={materials}>
        {(list) => (
          <DataTable
            caption="Đường kính, đơn trọng của vật tư"
            rows={list}
            rowKey={(r) => r.id}
            empty={{ title: 'Danh mục chưa có vật tư.' }}
            columns={[
              { key: 'ma', header: 'Mã', render: (r) => r.ma },
              { key: 'ten', header: 'Vật tư', wide: true, render: (r) => `${r.ten} (${r.donVi})` },
              { key: 'duong-kinh', header: 'Đường kính (mm)', numeric: true, render: (r) => r.duongKinhMm ?? '—' },
              { key: 'don-trong', header: 'Đơn trọng (kg/m)', numeric: true, render: (r) => formatQuantity(r.donTrongKgM) },
              {
                key: 'sua',
                header: 'Sửa',
                render: (r) =>
                  editing?.id === r.id ? (
                    <span className="ui-thanh">
                      <TextInput label={`Đường kính của ${r.ma}`} inputMode="numeric" value={editing.duongKinh} onChange={(e) => setEditing({ ...editing, duongKinh: e.target.value })} />
                      <TextInput label={`Đơn trọng của ${r.ma}`} inputMode="decimal" value={editing.donTrong} onChange={(e) => setEditing({ ...editing, donTrong: e.target.value })} />
                      <ActionButton
                        small
                        action={async () => {
                          // Để trống thì xóa giá trị (gửi null).
                          const fields = steelFieldsPayload(editing.duongKinh, editing.donTrong);
                          return api.patch(`/vat-tu/${r.id}`, { duongKinhMm: fields.duongKinhMm ?? null, donTrongKgM: fields.donTrongKgM ?? null });
                        }}
                        onDone={() => {
                          setEditing(null);
                          materials.reload();
                        }}
                      >
                        Lưu
                      </ActionButton>
                    </span>
                  ) : (
                    <Button variant="phu" small onClick={() => setEditing({ id: r.id, duongKinh: r.duongKinhMm ? String(r.duongKinhMm) : '', donTrong: r.donTrongKgM ? (r.donTrongKgM.includes('.') ? r.donTrongKgM.replace(/0+$/, '').replace(/\.$/, '') : r.donTrongKgM) : '' })}>
                      {`Sửa ${r.ma}`}
                    </Button>
                  ),
              },
            ]}
          />
        )}
      </Status>
      <SteelExcelCard onWritten={materials.reload} />
    </>
  );
}

function SteelExcelCard({ onWritten }: { onWritten: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<SteelPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setPreview(null);
  }, [file]);
  const send = async (commit: boolean) => {
    if (!file) return setError('Chưa chọn tệp Excel.');
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('tep', file);
      const result = await api.upload<SteelPreview>(`/vat-tu/nhap-don-trong/excel${commit ? '?ghi=1' : ''}`, form);
      setPreview(result);
      if (result.daGhi) onWritten();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const canCommit = !!preview && !preview.daGhi && preview.loi.length === 0 && preview.soDongHopLe > 0;
  return (
    <>
      <strong>Nhập đơn trọng từ Excel</strong>
      <p className="ui-chu-phu ui-chu-nho">Bảng cần cột "Mã vật tư" và cột "Đường kính" hoặc "Đơn trọng" (kg/m). Tệp chưa ghi gì cho đến khi bấm "Ghi đơn trọng"; còn lỗi thì không ghi dòng nào.</p>
      <Field label="Tệp Excel đơn trọng">
        <input type="file" aria-label="Chọn tệp Excel đơn trọng" accept=".xlsx,.xls,.csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
      <div className="ui-thanh">
        <Button variant="phu" disabled={busy || !file} onClick={() => void send(false)}>
          Xem trước
        </Button>
        <Button disabled={busy || !canCommit} onClick={() => void send(true)}>
          Ghi đơn trọng
        </Button>
      </div>
      {error && <Notice tone="loi">{error}</Notice>}
      {preview && (
        <>
          {preview.daGhi ? (
            <Notice tone="dat" passive>{`Đã cập nhật ${preview.soCapNhat} vật tư.`}</Notice>
          ) : (
            <p aria-label="Tóm tắt xem trước">{`Trang tính "${preview.trangTinh ?? '—'}": đọc ${preview.soDongDoc} dòng, hợp lệ ${preview.soDongHopLe} dòng.`}</p>
          )}
          {preview.loi.length > 0 && (
            <ul className="ui-chu-loi" aria-label="Lỗi trong tệp">
              {preview.loi.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
          <DataTable
            caption="Xem trước đơn trọng"
            rows={preview.xemTruoc}
            rowKey={(r) => String(r.dong)}
            empty={{ title: 'Không có dòng hợp lệ để xem trước.' }}
            columns={[
              { key: 'dong', header: 'Dòng', render: (r) => r.dong },
              { key: 'vat-tu', header: 'Vật tư', wide: true, render: (r) => `${r.ma} — ${r.ten} (${r.donVi})` },
              { key: 'duong-kinh', header: 'Đường kính (mm)', numeric: true, render: (r) => r.duongKinhMm ?? '—' },
              { key: 'cu', header: 'Đơn trọng cũ', numeric: true, render: (r) => formatQuantity(r.donTrongCu) },
              { key: 'moi', header: 'Đơn trọng mới', numeric: true, render: (r) => formatQuantity(r.donTrongKgM) },
            ]}
          />
        </>
      )}
    </>
  );
}
