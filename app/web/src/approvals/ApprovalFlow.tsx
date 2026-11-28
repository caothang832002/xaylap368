// M14-3 (docs/51 mục M14.6 màn hình 4): khung "Luồng duyệt" dùng chung đặt vào trang chi tiết chứng từ (thay đổi hợp đồng, kỳ thanh toán,
// dự toán nội bộ…): các cấp của lần trình gần nhất, ai đã duyệt, duyệt thay cho ai, đang chờ ai; các lần trình trước gập lại.
// M14-3b: đặt thêm vào đơn mua, đề xuất vật tư, hóa đơn nhà cung cấp (duyệt trả), baseline tiến độ.
// Chỉ hiện — nút duyệt, trả lại vẫn ở trang chứng từ gốc. Chứng từ chưa trình lần nào thì không hiện gì.
import { api } from '../api';
import { useLoad } from '../components/common';
import { Card, Collapsible, StatusBadge } from '../components/ui';
import { formatDate } from '../format';
import { roleNames, ROUND_STATUS, waitingText, type FlowRound } from './model';

function RoundView({ round }: { round: FlowRound }) {
  const status = ROUND_STATUS[round.trangThai];
  return (
    <div>
      <p className="ui-chu-phu">
        Lần trình {round.lan} — <StatusBadge tone={status.tone}>{status.text}</StatusBadge> — trình bởi {round.nguoiTrinh?.hoTen ?? 'người dùng'} ngày {formatDate(round.trinhLuc)}
        {round.bangHanMuc.macDinh ? ' · theo bảng hạn mức mặc định (do phần mềm đặt, chưa phải quy chế của 368)' : ` · theo bảng hạn mức phiên bản ${round.bangHanMuc.phienBan}, bậc ${round.bangHanMuc.bac}`}
        {round.lyDoHuy ? ` · lý do hủy: ${round.lyDoHuy}` : ''}
      </p>
      <ol className="ui-ds-gon" aria-label={`Các cấp duyệt lần trình ${round.lan}`}>
        {round.cap.map((level) => {
          const approved = level.buoc.filter((b) => b.quyetDinh === 'DUYET');
          const returned = level.buoc.find((b) => b.quyetDinh === 'TRA_LAI');
          const tone = returned ? 'loi' : level.dangCho ? 'cho' : approved.length ? 'dat' : 'nhap';
          const text = returned ? 'Trả lại' : level.dangCho ? 'Đang chờ' : approved.length ? 'Đã duyệt' : 'Chưa tới';
          return (
            <li key={level.cap}>
              <strong>
                Cấp {level.cap}/{round.cap.length}: {roleNames(level.vaiTro)}
              </strong>{' '}
              <StatusBadge tone={tone}>{text}</StatusBadge>
              {level.cach === 'TAT_CA' ? <span className="ui-chu-nho"> (cần tất cả người giữ vai trò)</span> : null}
              {level.buoc.map((b, i) => (
                <div key={i} className="ui-chu-nho">
                  {b.quyetDinh === 'DUYET' ? 'Duyệt' : 'Trả lại'}: {b.nguoi?.hoTen ?? 'người dùng'}
                  {b.thayCho ? ` (duyệt thay cho ${b.thayCho.hoTen ?? 'người ủy quyền'})` : ''} · {formatDate(b.luc)}
                  {b.yKien ? ` · “${b.yKien}”` : ''}
                </div>
              ))}
              {level.dangCho ? <div className="ui-chu-nho">{waitingText(level)}</div> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** `title`: tiêu đề khung khi một trang có nhiều chứng từ (ví dụ nhiều baseline) — mặc định "Luồng duyệt". */
export function ApprovalFlow({ loai, chungTuId, title = 'Luồng duyệt' }: { loai: string; chungTuId: string; title?: string }) {
  const state = useLoad(() => api.get<{ lanTrinh: FlowRound[] }>(`/luong-duyet?loai=${encodeURIComponent(loai)}&chungTuId=${encodeURIComponent(chungTuId)}`), [loai, chungTuId]);
  // Khung phụ: lỗi hay máy chủ bản cũ thì không chen vào trang chứng từ.
  const rounds = Array.isArray(state.data?.lanTrinh) ? [...state.data!.lanTrinh].sort((a, b) => b.lan - a.lan) : [];
  if (rounds.length === 0) return null;
  const [latest, ...older] = rounds;
  return (
    <Card title={title}>
      <RoundView round={latest!} />
      {older.length > 0 && (
        <Collapsible title={`Các lần trình trước (${older.length})`}>
          {older.map((r) => (
            <RoundView key={r.id} round={r} />
          ))}
        </Collapsible>
      )}
    </Card>
  );
}
