// M14-3 (docs/51 mục M14.6 màn hình 4): khung "Luồng duyệt" dùng chung đặt vào trang chi tiết chứng từ (thay đổi hợp đồng, kỳ thanh toán,
// GY-0048, GY-0049 (29/12): ghi cả giờ (giờ Việt Nam) lúc trình, lúc duyệt/trả lại, lúc tự quyết — người nhận thông báo cần biết "mấy giờ".
// dự toán nội bộ…): các cấp của lần trình gần nhất, ai đã duyệt, duyệt thay cho ai, đang chờ ai; các lần trình trước gập lại.
// M14-3b: đặt thêm vào đơn mua, đề xuất vật tư, hóa đơn nhà cung cấp (duyệt trả), baseline tiến độ.
// Chỉ hiện — nút duyệt, trả lại vẫn ở trang chứng từ gốc. Chứng từ chưa trình lần nào thì không hiện gì.
// M32-2 (docs/67 mục 6.1): cấp song song hiện thành một hàng thẻ nhánh cạnh nhau (điện thoại: xếp dọc), nhãn "song song"; mỗi thẻ: tên nhánh, vai trò,
// trạng thái, người, thời điểm, "thay cho …", nút "Xem việc kiểm"; nhánh trả lại tô đỏ, ý kiến hiện ngay dưới.
import { useState } from 'react';
import { api } from '../api';
import { useLoad } from '../components/common';
import { Button, Card, Collapsible, StatusBadge } from '../components/ui';
import { formatDateTime } from '../admin/model';
import { BRANCH_STATUS, CHECK_RESULT_TEXT, roleNames, ROUND_STATUS, waitingText, type FlowBranch, type FlowLevel, type FlowRound, type FlowStep } from './model';

function StepLine({ b }: { b: FlowStep }) {
  return (
    <div className="ui-chu-nho">
      {b.quyetDinh === 'DUYET' ? 'Duyệt' : 'Trả lại'}: {b.nguoi?.hoTen ?? 'người dùng'}
      {b.thayCho ? ` (duyệt thay cho ${b.thayCho.hoTen ?? 'người ủy quyền'})` : ''} · {formatDateTime(b.luc)}
      {b.yKien ? ` · “${b.yKien}”` : ''}
    </div>
  );
}

/** Kết quả việc kiểm của các bước trong nhánh (mục chưa ghi hiện "chưa ghi"). */
function ChecklistView({ branch }: { branch: FlowBranch }) {
  const results = branch.buoc.flatMap((s) => (s.ketQuaKiem ?? []).map((r) => ({ ...r, nguoi: s.nguoi?.hoTen ?? 'người dùng' })));
  return (
    <ul className="ui-ds-gon" aria-label={`Việc kiểm nhánh ${branch.ten}`}>
      {branch.viecKiem.map((v) => {
        const done = results.filter((r) => r.ma === v.ma);
        return (
          <li key={v.ma}>
            {v.noiDung}
            {v.batBuoc ? ' (bắt buộc)' : ''}:{' '}
            {done.length
              ? done.map((r, i) => (
                  <span key={i}>
                    <StatusBadge tone={r.ketQua === 'DAT' ? 'dat' : r.ketQua === 'KHONG_DAT' ? 'loi' : 'nhap'}>{CHECK_RESULT_TEXT[r.ketQua]}</StatusBadge>
                    {r.ghiChu ? ` “${r.ghiChu}”` : ''} — {r.nguoi}{' '}
                  </span>
                ))
              : <span className="ui-chu-phu">chưa ghi</span>}
          </li>
        );
      })}
    </ul>
  );
}

function BranchCard({ branch }: { branch: FlowBranch }) {
  const [open, setOpen] = useState(false);
  const status = BRANCH_STATUS[branch.trangThai] ?? BRANCH_STATUS.CHUA_DEN;
  return (
    <div className={`ui-the-nhanh${branch.trangThai === 'TRA_LAI' ? ' ui-the-nhanh-loi' : ''}`} role="group" aria-label={`Nhánh ${branch.ten}`}>
      <strong>{branch.ten}</strong> <StatusBadge tone={status.tone}>{status.text}</StatusBadge>
      <div className="ui-chu-nho ui-chu-phu">
        {branch.vaiTro.length ? roleNames(branch.vaiTro) : 'Trưởng đơn vị của nhân viên'}
        {branch.cach === 'TAT_CA' ? ' · cần tất cả người giữ vai trò' : ''}
      </div>
      {branch.buoc.map((b, i) => (
        <StepLine key={i} b={b} />
      ))}
      {branch.dangCho ? <div className="ui-chu-nho">{waitingText(branch)}</div> : null}
      {branch.viecKiem.length > 0 && (
        <>
          <Button variant="chu" small onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? 'Ẩn việc kiểm' : `Xem việc kiểm (${branch.viecKiem.length})`}
          </Button>
          {open && <ChecklistView branch={branch} />}
        </>
      )}
    </div>
  );
}

function ParallelLevel({ level, total }: { level: FlowLevel & { nhanh: FlowBranch[] }; total: number }) {
  const done = level.nhanh.filter((b) => b.trangThai === 'DA_DUYET').length;
  return (
    <li>
      <strong>
        Cấp {level.cap}/{total}: {level.nhanh.length} nhánh
      </strong>{' '}
      <StatusBadge tone="tin">song song</StatusBadge> <span className="ui-chu-nho">đã xong {done}/{level.nhanh.length} nhánh — mọi nhánh duyệt mới sang cấp sau</span>
      <div className="ui-nhanh-song-song">
        {level.nhanh.map((b) => (
          <BranchCard key={b.ma} branch={b} />
        ))}
      </div>
    </li>
  );
}

function RoundView({ round }: { round: FlowRound }) {
  const status = ROUND_STATUS[round.trangThai];
  return (
    <div>
      <p className="ui-chu-phu">
        Lần trình {round.lan} — <StatusBadge tone={status.tone}>{status.text}</StatusBadge> — trình bởi {round.nguoiTrinh?.hoTen ?? 'người dùng'} lúc {formatDateTime(round.trinhLuc)}
        {round.bangHanMuc.macDinh ? ' · theo bảng hạn mức mặc định (do phần mềm đặt, chưa phải quy chế của 368)' : ` · theo bảng hạn mức phiên bản ${round.bangHanMuc.phienBan}, bậc ${round.bangHanMuc.bac}`}
        {round.lyDoHuy ? ` · lý do hủy: ${round.lyDoHuy}` : ''}
      </p>
      {round.tuQuyet && (
        <p>
          <StatusBadge tone="dat">Tự quyết</StatusBadge> {round.tuQuyet.ghiChu ?? 'Tự quyết theo hạn mức'} — {round.tuQuyet.nguoiLap?.hoTen ?? 'người lập'} (đội trưởng, người lập) lúc {formatDateTime(round.tuQuyet.luc)}. Ghi nhận ngay, kiểm sau; đã báo Phòng Tổng hợp và PGĐ khu vực.
        </p>
      )}
      <ol className="ui-ds-gon" aria-label={`Các cấp duyệt lần trình ${round.lan}`}>
        {round.cap.map((level) => {
          if (level.songSong && Array.isArray(level.nhanh) && level.nhanh.length) return <ParallelLevel key={level.cap} level={level as FlowLevel & { nhanh: FlowBranch[] }} total={round.cap.length} />;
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
                <StepLine key={i} b={b} />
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
