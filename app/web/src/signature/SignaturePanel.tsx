// PL-16: xuất PDF để ký, tải PDF đã ký, hiện kết quả kiểm kỹ thuật. Không kết luận giá trị pháp lý.
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, errorText } from '../components/common';
import { Card, Notice } from '../components/ui';

const LEGAL = 'PL-16: kết quả kiểm kỹ thuật, chưa phải kết luận pháp lý. Chưa chọn nhà cung cấp ký từ xa (VNPT SmartCA, Viettel MySign) — chờ pháp chế xác nhận.';

const CHAIN: Record<string, string> = {
  HOP_LE: 'Chuỗi chứng thư khớp cấu hình tin cậy',
  HET_HAN: 'Chứng thư hết hiệu lực tại thời điểm ký',
  CHUA_TOI_HAN: 'Thời điểm ký trước ngày hiệu lực',
  KHONG_TIN_CAY: 'Không khớp chứng thư tin cậy',
  THIEU_CHUOI: 'Thiếu chứng thư trong tệp',
  CHUA_CAU_HINH: 'Chưa cấu hình chứng thư tin cậy',
  KHONG_DOC_DUOC: 'Không đọc được chữ ký',
};

interface CheckRow {
  id: string;
  taiLieuKhongDoi: boolean;
  thoiDiemKy: string | null;
  chuoi: string;
  nguoiKy: string | null;
  hopLeKyThuat: boolean;
  ghiChuPhapLy: string;
  chiTiet: string[];
}

export function SignaturePanel({ loai, doiTuongId, duocTaiLen }: { loai: 'NGHIEM_THU' | 'THANH_TOAN'; doiTuongId: string; duocTaiLen: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<CheckRow | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const path = loai === 'NGHIEM_THU' ? `/nghiem-thu/bien-ban/${doiTuongId}` : `/thanh-toan/ky/${doiTuongId}`;
  return (
    <Card title="Chữ ký số (PL-16)">
      <div className="chu-ky-so">
      <Notice passive>{LEGAL}</Notice>
      <div className="ui-thanh">
        <ActionButton variant="phu" action={() => downloadFile(`${path}/pdf-de-ky`, loai === 'NGHIEM_THU' ? 'bien-ban-de-ky.pdf' : 'ky-thanh-toan-de-ky.pdf')}>
          Tải PDF để ký
        </ActionButton>
        <ActionButton
          variant="phu"
          action={async () => {
            try {
              await api.post('/chu-ky/ky-tu-xa', { nhaCungCap: 'VNPT_SMARTCA', loai, doiTuongId });
            } catch (error) {
              setNote(errorText(error));
              return;
            }
          }}
        >
          Ký từ xa
        </ActionButton>
      </div>
      {duocTaiLen && (
        <div className="ui-thanh">
          <label className="ui-nut ui-nut-phu chu-ky-so-chon">
            {file ? file.name : 'Chọn PDF đã ký'}
            <input
              className="chu-ky-so-tep"
              type="file"
              accept="application/pdf,.pdf"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <ActionButton
            action={async () => {
              if (!file) throw new Error('Hãy chọn tệp PDF đã ký.');
              const form = new FormData();
              form.append('tep', file);
              setResult(await api.post<CheckRow>(`${path}/pdf-da-ky`, form));
            }}
          >
            Tải lên và kiểm chữ ký
          </ActionButton>
        </div>
      )}
      {note && <Notice tone="cho">{note}</Notice>}
      {result && (
        <Notice tone={result.hopLeKyThuat ? 'dat' : 'cho'}>
          <p>{result.taiLieuKhongDoi ? 'Phần đã ký không đổi.' : 'Không khẳng định được tài liệu còn nguyên.'}</p>
          <p>Thời điểm ký: {result.thoiDiemKy ? new Date(result.thoiDiemKy).toLocaleString('vi-VN') : 'không có trong chữ ký'}.</p>
          <p>Chuỗi chứng thư: {CHAIN[result.chuoi] ?? result.chuoi}.{result.nguoiKy ? ` Người ký: ${result.nguoiKy}.` : ''}</p>
          <p>{result.ghiChuPhapLy}</p>
        </Notice>
      )}
      </div>
    </Card>
  );
}
