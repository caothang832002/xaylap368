// PL-66 (CHUA-DOI-CHIEU): đọc XML hóa đơn điện tử đầu vào, xem trước, chỉ lưu khi người dùng xác nhận.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Breadcrumb, Card, DataTable, Notice, PageHeader, type Column } from '../components/ui';
import { formatDate, label } from '../format';
import { href } from '../router';

interface PreviewLine {
  stt: number;
  ten: string;
  donVi: string | null;
  soLuong: string;
  donGia: string;
  thanhTien: string;
  thueSuat: string | null;
}

interface Preview {
  hopLe: boolean;
  trangThaiPhapLy: string;
  loi: string[];
  canhBao: string[];
  hoaDon: {
    kyHieu: string;
    so: string;
    ngay: string;
    nguoiBan: { ten: string; mst: string };
    nguoiMua: { ten: string | null; mst: string | null };
    tienHang: string;
    tienThue: string;
    tongTien: string;
    soTienBangChu: string | null;
    dong: PreviewLine[];
  } | null;
}

interface Saved {
  id: string;
  kyHieu: string;
  so: string;
  ngay: string;
  nguoiBan: string;
  mstNguoiBan: string;
  tongTien: string;
  trangThaiPhapLy: string;
}

function money(value: string): string {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) return value;
  return `${n.toLocaleString('vi-VN')} đ`;
}

export function EInvoicePage({ projectId }: { projectId: string }) {
  const saved = useLoad(() => api.get<Saved[]>(`/du-an/${projectId}/hoa-don-dien-tu`), [projectId]);
  const [xml, setXml] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [fileName, setFileName] = useState('');
  const columns: Column<Saved>[] = [
    { key: 'so', header: 'Số', render: (row) => `${row.kyHieu} ${row.so}` },
    { key: 'ngay', header: 'Ngày', render: (row) => formatDate(row.ngay) },
    { key: 'ban', header: 'Người bán', wide: true, render: (row) => `${row.nguoiBan} (${row.mstNguoiBan})` },
    { key: 'tong', header: 'Tổng tiền', numeric: true, render: (row) => money(row.tongTien) },
    { key: 'pl', header: 'Pháp lý', render: (row) => label(row.trangThaiPhapLy) },
  ];
  const lineColumns: Column<PreviewLine>[] = [
    { key: 'stt', header: 'STT', render: (row) => String(row.stt) },
    { key: 'ten', header: 'Hàng hóa, dịch vụ', wide: true, render: (row) => row.ten },
    { key: 'sl', header: 'Số lượng', render: (row) => `${row.soLuong}${row.donVi ? ` ${row.donVi}` : ''}` },
    { key: 'tien', header: 'Thành tiền', numeric: true, render: (row) => money(row.thanhTien) },
  ];
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: 'Hóa đơn điện tử đầu vào' }]} />
      <PageHeader title="Hóa đơn điện tử đầu vào" />
      <Notice passive title="Chưa đối chiếu văn bản gốc (PL-66).">
        Bộ đọc theo cấu trúc Thông tư 78/2021 và Quyết định 1450 đang dùng rộng rãi. Phần mềm không tra cứu cơ quan thuế, không kiểm chữ ký số và không kết luận hóa đơn hợp pháp. Xem trước, kiểm tra, rồi mới lưu.
      </Notice>
      <Card title="Đọc tệp XML">
        <label className="ui-o">
          Tệp XML
          <input
            type="file"
            accept=".xml,text/xml,application/xml"
            aria-label="Tệp XML hóa đơn"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setFileName(file.name);
              setXml(await file.text());
              setPreview(null);
            }}
          />
        </label>
        {fileName && <p className="ui-chu-phu">Đã chọn {fileName}.</p>}
        <div className="ui-thanh">
          <ActionButton
            action={async () => {
              if (!xml.trim()) throw new Error('Hãy chọn một tệp XML.');
              setPreview(await api.post<Preview>('/hoa-don-dien-tu/xem-truoc', { noiDungXml: xml }));
            }}
          >
            Xem trước
          </ActionButton>
          <ActionButton
            variant="phu"
            action={async () => {
              if (!preview?.hopLe) throw new Error('Chỉ lưu được khi bản xem trước hợp lệ.');
              await api.post(`/du-an/${projectId}/hoa-don-dien-tu`, { noiDungXml: xml, xacNhan: true });
              setPreview(null);
              setXml('');
              saved.reload();
            }}
          >
            Xác nhận và lưu
          </ActionButton>
        </div>
        {preview && !preview.hopLe && (
          <Notice tone="loi" title="Chưa lưu vì tệp chưa hợp lệ.">
            {preview.loi.join(' ')}
          </Notice>
        )}
        {preview?.canhBao.map((item) => (
          <Notice key={item} passive tone="cho">{item}</Notice>
        ))}
        {preview?.hoaDon && (
          <div>
            <p>
              {preview.hoaDon.nguoiBan.ten} ({preview.hoaDon.nguoiBan.mst}) — {preview.hoaDon.kyHieu} số {preview.hoaDon.so}, ngày {formatDate(preview.hoaDon.ngay)}. Tổng {money(preview.hoaDon.tongTien)}.
            </p>
            <DataTable caption="Dòng hàng trên bản xem trước" columns={lineColumns} rows={preview.hoaDon.dong} rowKey={(row) => String(row.stt)} />
          </div>
        )}
      </Card>
      <Card title="Đã nhập vào dự án này">
        <Status state={saved}>
          {() => (
            <DataTable
              caption="Hóa đơn điện tử đã lưu"
              columns={columns}
              rows={saved.data ?? []}
              rowKey={(row) => row.id}
              empty={{ title: 'Chưa nhập hóa đơn điện tử nào.', hint: 'Chọn tệp XML, xem trước, rồi xác nhận lưu.' }}
            />
          )}
        </Status>
      </Card>
    </section>
  );
}
