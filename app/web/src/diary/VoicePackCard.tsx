// docs/72, PL-01, PL-17, PL-18: nói một lần rồi xem bản máy soạn trước khi lưu nháp.
// Không có dịch vụ nhận dạng thì dùng micro của trình duyệt hoặc dán chữ. Không tự lưu.
// QV-1 (11/12/2026): soạn được khi chưa chọn hợp đồng; phiếu yêu cầu nghiệm thu vẫn cần hợp đồng.
import { useState } from 'react';
import { api, ApiError } from '../api';
import { Button, Notice, TextArea } from '../components/ui';
import { appendSpoken, VoiceButton } from './voice';

interface PackLine {
  moTa: string;
  khoiLuong: string | null;
  donVi: string | null;
}
interface VoicePack {
  dieuKienThiCong: string | null;
  thoiTiet: { sang: string | null; chieu: string | null; dem: string | null };
  nhanLuc: { ten: string; soLuong: string }[];
  thietBi: { ten: string; soLuong: string }[];
  congViec: PackLine[];
  suCo: { moTa: string }[];
  kienNghi: { moTa: string }[];
  khongCoSuCo: boolean;
  phieuYeuCauNghiemThu: { moTa: string } | null;
  khoiLuongTienDo: PackLine[];
  thieu: string[];
  ghiChuPhapLy: string;
}

export function VoicePackCard({ projectId, hopDongId }: { projectId: string; hopDongId?: string | null }) {
  const [text, setText] = useState('');
  const [pack, setPack] = useState<VoicePack | null>(null);
  const [proposalId, setProposalId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const compose = async () => {
    setError(null);
    setSaved(null);
    setBusy(true);
    try {
      const body = await api.post<{ deXuatId: string | null; goi: VoicePack | null; nhanDang: { loi: string | null } }>(`/du-an/${projectId}/nhat-ky/goi-giay`, {
        vanBan: text,
        // QV-1: chưa chọn hợp đồng thì ô hợp đồng là chuỗi rỗng — gửi null, không gửi "" (máy chủ báo "Mã không hợp lệ").
        hopDongId: hopDongId || null,
      });
      setProposalId(body.deXuatId);
      setPack(body.goi);
      setNote(body.nhanDang.loi);
      if (!body.goi) setError(body.nhanDang.loi ?? 'Chưa có chữ để soạn.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không soạn được.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!proposalId || !pack) return;
    setBusy(true);
    setError(null);
    try {
      const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
      const body = await api.post<{ nhatKyId: string; yeuCauId: string | null; nhan: string }>(`/du-an/${projectId}/nhat-ky/goi-giay/luu`, {
        deXuatId: proposalId,
        khoaDongBo: crypto.randomUUID(),
        ngay: today,
        ca: 'CA_NGAY',
        hopDongId: hopDongId || null,
        luuPhieu: Boolean(pack.phieuYeuCauNghiemThu && hopDongId),
        dieuKienThiCong: pack.dieuKienThiCong,
        thoiTiet: pack.thoiTiet,
        nhanLuc: pack.nhanLuc,
        thietBi: pack.thietBi,
        congViec: pack.congViec,
        suCo: pack.suCo,
        kienNghi: pack.kienNghi,
      });
      setSaved(body.nhan);
      window.location.hash = `#/nhat-ky/${body.nhatKyId}`;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không lưu được nháp.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="ui-chu-phu ui-chu-nho">Nói hoặc dán khoảng một phút. Máy soạn nhật ký và phiếu yêu cầu để bạn xem lại, chưa tự lưu. Mẫu theo mô tả Phụ lục IIa, cần luật sư đối chiếu.</p>
      {hopDongId === '' && <p className="ui-chu-phu ui-chu-nho">Chưa chọn hợp đồng ở bước 1: máy vẫn soạn nhật ký, nhưng muốn lập kèm phiếu yêu cầu nghiệm thu thì chọn hợp đồng trước.</p>}
      <TextArea label="Lời nói trong ngày" rows={4} voice={false} value={text} onChange={(event) => setText(event.target.value)} />
      <div className="ui-hanh-dong">
        <VoiceButton label="Nói cả ngày" onText={(spoken) => setText((current) => appendSpoken(current, spoken))} />
        <Button variant="phu" disabled={busy || !text.trim()} onClick={() => void compose()}>Soạn giấy</Button>
      </div>
      {note && <Notice passive>{note}</Notice>}
      {error && <Notice tone="loi">{error}</Notice>}
      {pack && (
        <div>
          <Notice passive>{pack.ghiChuPhapLy}</Notice>
          <ul>
            <li>Điều kiện thi công: {pack.dieuKienThiCong ?? 'chưa nghe'}</li>
            <li>Nhân lực: {pack.nhanLuc.map((row) => `${row.soLuong} ${row.ten}`).join(', ') || 'chưa nghe'}</li>
            <li>Thiết bị: {pack.thietBi.map((row) => `${row.soLuong} ${row.ten}`).join(', ') || 'chưa nghe'}</li>
            <li>Công việc: {pack.congViec.map((row) => row.moTa).join('; ') || 'chưa nghe'}</li>
            <li>Sự cố: {pack.khongCoSuCo ? 'người nói không có' : pack.suCo.map((row) => row.moTa).join('; ') || 'chưa nghe'}</li>
            <li>Kiến nghị: {pack.kienNghi.map((row) => row.moTa).join('; ') || 'chưa nghe'}</li>
            <li>Phiếu yêu cầu nghiệm thu: {pack.phieuYeuCauNghiemThu?.moTa ?? 'chưa đủ để soạn'}</li>
            <li>Khối lượng đề xuất (chưa ghi vào tiến độ): {pack.khoiLuongTienDo.map((row) => `${row.khoiLuong} ${row.donVi ?? ''}`).join(', ') || 'không có'}</li>
          </ul>
          {pack.thieu.length > 0 && <p className="ui-chu-phu">Còn thiếu: {pack.thieu.join(' ')}</p>}
          <Button variant="chinh" disabled={busy} onClick={() => void save()}>Lưu nháp nhật ký{pack.phieuYeuCauNghiemThu && hopDongId ? ' và phiếu yêu cầu' : ''}</Button>
        </div>
      )}
      {saved && <Notice>{saved}</Notice>}
    </div>
  );
}
