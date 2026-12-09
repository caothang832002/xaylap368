// Nhìn trước vài tuần và đề xuất dời việc kế tiếp. Số liệu do máy chủ tính; màn hình không tự dời ngày.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Card, EmptyState, Notice, StatusBadge, Table, TextArea } from '../components/ui';
import { formatDate } from '../format';

interface LookaheadRow {
  id: string;
  ten: string;
  loai: string;
  batDau: string;
  ketThuc: string;
  gangTinh: boolean;
  duThoiGianNgay: number | null;
}

interface Lookahead {
  tuNgay: string;
  denNgay: string;
  soTuan: number;
  ghiChu: string;
  congViec: LookaheadRow[];
}

interface ProposalLine {
  ten: string;
  batDauCu: string;
  ketThucCu: string;
  batDauMoi: string;
  ketThucMoi: string;
}

interface Proposal {
  id: string;
  viecGoc: string;
  trangThai: string;
  dong: ProposalLine[];
  canhBao: string[];
  nguoiDeXuatId: string | null;
  lapLuc: string;
}

const STATUS_LABEL: Record<string, string> = { CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', TU_CHOI: 'Từ chối', HUY: 'Đã hủy' };

export function LookaheadPanel({ scheduleId }: { scheduleId: string }) {
  const [weeks, setWeeks] = useState(3);
  const data = useLoad(() => api.get<Lookahead>(`/tien-do/${scheduleId}/nhin-truoc?soTuan=${weeks}`), [scheduleId, weeks]);
  return (
    <Card title="Nhìn trước">
      <div className="ui-thanh">
        <label>
          Số tuần{' '}
          <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            {[1, 2, 3, 4, 6, 8].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <Status state={data}>
        {(view) => (
          <>
            <Notice passive tone="tin">{view.ghiChu} Khoảng {formatDate(view.tuNgay)} – {formatDate(view.denNgay)}.</Notice>
            {view.congViec.length === 0 ? (
              <EmptyState title="Không có việc trong khoảng này" hint="Đổi số tuần hoặc kiểm tra ngày kế hoạch." />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <th>Công việc</th>
                    <th>Bắt đầu</th>
                    <th>Kết thúc</th>
                    <th>Đường găng</th>
                  </tr>
                </thead>
                <tbody>
                  {view.congViec.map((row) => (
                    <tr key={row.id}>
                      <td>{row.ten}</td>
                      <td>{formatDate(row.batDau)}</td>
                      <td>{formatDate(row.ketThuc)}</td>
                      <td>{row.gangTinh ? <StatusBadge tone="loi">Găng</StatusBadge> : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </>
        )}
      </Status>
    </Card>
  );
}

export function ShiftProposalPanel({ scheduleId, projectId, meId }: { scheduleId: string; projectId: string; meId: string | null }) {
  const canApprove = usePermission('TIEN_DO_DUYET', projectId);
  const [note, setNote] = useState('');
  const list = useLoad(() => api.get<Proposal[]>(`/tien-do/${scheduleId}/de-xuat-dich`), [scheduleId]);
  return (
    <Card title="Đề xuất dời việc kế tiếp">
      <Notice passive tone="cho">Sửa một việc không tự dời việc sau. Nếu phụ thuộc buộc việc sau phải muộn hơn, phần mềm lập đề xuất. Người khác có quyền duyệt tiến độ mới được duyệt, vì ngày có thể gắn hạn hợp đồng.</Notice>
      <Status state={list}>
        {(rows) => rows.length === 0 ? (
          <EmptyState title="Chưa có đề xuất" hint="Đề xuất xuất hiện khi sửa ngày một việc làm việc sau không còn kịp phụ thuộc." />
        ) : (
          rows.map((row) => (
            <article key={row.id} className="ui-khoi">
              <h3>{row.viecGoc}</h3>
              <p><StatusBadge tone={row.trangThai === 'CHO_DUYET' ? 'cho' : row.trangThai === 'DA_DUYET' ? 'dat' : 'nhap'}>{STATUS_LABEL[row.trangThai] ?? row.trangThai}</StatusBadge> · {formatDate(row.lapLuc)}</p>
              <ul>
                {(Array.isArray(row.dong) ? row.dong : []).map((line) => (
                  <li key={`${line.ten}-${line.batDauMoi}`}>{line.ten}: {formatDate(line.batDauCu)}–{formatDate(line.ketThucCu)} → {formatDate(line.batDauMoi)}–{formatDate(line.ketThucMoi)}</li>
                ))}
              </ul>
              {row.canhBao?.length > 0 && <ul>{row.canhBao.map((w) => <li key={w}>{w}</li>)}</ul>}
              {row.trangThai === 'CHO_DUYET' && canApprove && row.nguoiDeXuatId !== meId && (
                <div className="ui-thanh">
                  <TextArea label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
                  <ActionButton action={() => api.post(`/de-xuat-dich-tien-do/${row.id}/duyet`, { ghiChu: note })} onDone={() => { setNote(''); list.reload(); }}>Duyệt dời ngày</ActionButton>
                  <ActionButton variant="phu" action={() => api.post(`/de-xuat-dich-tien-do/${row.id}/tu-choi`, { ghiChu: note })} onDone={() => { setNote(''); list.reload(); }}>Từ chối</ActionButton>
                </div>
              )}
            </article>
          ))
        )}
      </Status>
    </Card>
  );
}
