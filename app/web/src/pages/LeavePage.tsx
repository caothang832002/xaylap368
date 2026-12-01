// M19-9 (docs/52 mục 6.4; kiểm thử M19 số 8): đơn nghỉ — danh sách chờ tôi duyệt, của tôi (và tất cả cho người xem chấm công toàn công ty);
// duyệt, từ chối có ý kiến; hiện số phép còn lại khi duyệt (vượt phép chỉ cảnh báo, vẫn duyệt được). Ai duyệt được do máy chủ quyết định
// (quản lý trực tiếp hoặc NGHI_PHEP_DUYET; không tự duyệt đơn của mình). Gửi đơn nghỉ ở trang "Của tôi".
import { useState } from 'react';
import { api } from '../api';
import { errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, DataTable, Dialog, Notice, PageHeader, StatusBadge, Tabs, TextArea, type Column } from '../components/ui';
import { formatDate } from '../format';
import { LEAVE_STATUS_LABELS, leaveTone, waitingForMe, type AttendanceSymbol, type LeaveRow } from '../hr/attendance';
import { hrRights, type EmployeeDetail } from '../hr/model';
import { href } from '../router';
import { hrTabs } from './EmployeesPage';

export type LeaveTab = 'cho-duyet' | 'cua-toi' | 'tat-ca';
export const isLeaveTab = (v: string | undefined): v is LeaveTab => v === 'cho-duyet' || v === 'cua-toi' || v === 'tat-ca';

export function LeavePage({ tab }: { tab: LeaveTab }) {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const mine = useLoad(() => api.get<EmployeeDetail>('/nhan-vien/cua-toi').catch(() => null), []);
  const rows = useLoad(() => api.get<LeaveRow[]>('/don-nghi'), []);
  const symbols = useLoad(() => api.get<AttendanceSymbol[]>('/cham-cong-vp/ky-hieu'), []);
  const rights = hrRights(me.data);
  const myId = mine.data?.id ?? null;
  return (
    <section>
      <PageHeader title="Đơn nghỉ" />
      {hrTabs('don-nghi', rights)}
      <Tabs
        label="Đơn nghỉ"
        active={tab}
        items={[
          { id: 'cho-duyet', label: 'Chờ tôi duyệt', href: href('nhan-su/don-nghi') },
          { id: 'cua-toi', label: 'Của tôi', href: href('nhan-su/don-nghi/cua-toi') },
          { id: 'tat-ca', label: 'Tất cả tôi xem được', href: href('nhan-su/don-nghi/tat-ca') },
        ]}
      />
      <Status state={rows}>
        {(list) => {
          const shown = tab === 'cho-duyet' ? waitingForMe(list, myId) : tab === 'cua-toi' ? list.filter((r) => r.nhanVienId === myId) : list;
          return <LeaveTable rows={shown} symbols={symbols.data ?? []} decide={tab === 'cho-duyet'} reload={rows.reload} empty={tab === 'cho-duyet' ? 'Không có đơn nào chờ bạn duyệt' : tab === 'cua-toi' ? 'Bạn chưa có đơn nghỉ nào' : 'Không có đơn nghỉ'} />;
        }}
      </Status>
      {tab === 'cua-toi' && <p><a href={href('cua-toi')}>Gửi đơn nghỉ ở trang Của tôi</a></p>}
    </section>
  );
}

export function LeaveTable({ rows, symbols, decide, reload, empty }: { rows: LeaveRow[]; symbols: AttendanceSymbol[]; decide: boolean; reload: () => void; empty: string }) {
  const [open, setOpen] = useState<{ row: LeaveRow; kind: 'duyet' | 'tu-choi' } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const symbolName = (ma: string) => symbols.find((s) => s.ma === ma)?.ten ?? ma;
  const submit = async () => {
    if (!open) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ canhBao?: string[] }>(`/don-nghi/${open.row.id}/${open.kind}`, { yKien: note.trim() || null });
      setInfo(open.kind === 'duyet' ? `Đã duyệt đơn của ${open.row.nhanVien?.hoTen ?? ''}; chấm công các ngày nghỉ đã tự điền.${res.canhBao?.length ? ` ${res.canhBao.join(' ')}` : ''}` : 'Đã từ chối đơn.');
      setOpen(null);
      reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const columns: Column<LeaveRow>[] = [
    { key: 'nv', header: 'Người nghỉ', wide: true, render: (r) => r.nhanVien?.hoTen ?? '—' },
    { key: 'loai', header: 'Loại nghỉ', render: (r) => symbolName(r.kyHieu) },
    { key: 'tg', header: 'Thời gian', render: (r) => `${formatDate(r.tuNgay)}${r.nuaNgayDau ? ' (nửa ngày)' : ''} – ${formatDate(r.denNgay)}${r.nuaNgayCuoi ? ' (nửa ngày)' : ''}` },
    { key: 'so', header: 'Số ngày', numeric: true, render: (r) => r.soNgay },
    { key: 'con', header: 'Phép còn lại', numeric: true, render: (r) => (r.phepConLai ?? '—') },
    { key: 'tt', header: 'Trạng thái', render: (r) => <StatusBadge tone={leaveTone(r.trangThai)}>{LEAVE_STATUS_LABELS[r.trangThai]}{r.vuotPhep ? ' · vượt phép' : ''}</StatusBadge> },
    ...(decide ? [{
      key: 'tl', header: '', render: (r: LeaveRow) => (
        <div className="ui-thanh">
          <Button small onClick={() => { setNote(''); setError(null); setOpen({ row: r, kind: 'duyet' }); }}>Duyệt</Button>
          <Button small variant="phu" onClick={() => { setNote(''); setError(null); setOpen({ row: r, kind: 'tu-choi' }); }}>Từ chối</Button>
        </div>
      ),
    }] : []),
  ];
  const over = open && open.row.phepConLai !== null && open.row.phepConLai !== undefined && symbols.find((s) => s.ma === open.row.kyHieu)?.truPhepNam && compareDays(open.row.soNgay, open.row.phepConLai) > 0;
  return (
    <Card>
      {info && <Notice tone="dat">{info}</Notice>}
      <DataTable caption="Đơn nghỉ" rowKey={(r) => r.id} rows={rows} columns={columns} empty={{ title: empty }} />
      <Dialog
        open={open !== null}
        title={open?.kind === 'duyet' ? 'Duyệt đơn nghỉ' : 'Từ chối đơn nghỉ'}
        onClose={() => setOpen(null)}
        footer={<Button variant={open?.kind === 'tu-choi' ? 'nguy-hiem' : 'chinh'} disabled={busy || (open?.kind === 'tu-choi' && !note.trim())} onClick={() => void submit()}>{open?.kind === 'duyet' ? 'Duyệt' : 'Từ chối'}</Button>}
      >
        {open && (
          <>
            <p>{open.row.nhanVien?.hoTen}: {symbolName(open.row.kyHieu)}, {open.row.soNgay} ngày ({formatDate(open.row.tuNgay)} – {formatDate(open.row.denNgay)}).</p>
            {open.row.lyDo && <p className="ui-chu-phu">Lý do: {open.row.lyDo}</p>}
            <p>Số phép còn lại của năm: <strong>{open.row.phepConLai ?? '—'}</strong> ngày.</p>
            {over && <Notice tone="cho">Đơn này vượt số phép còn lại — vẫn duyệt được, đơn sẽ ghi "vượt phép".</Notice>}
          </>
        )}
        {error && <Notice tone="loi">{error}</Notice>}
        <TextArea label={open?.kind === 'tu-choi' ? 'Ý kiến (bắt buộc)' : 'Ý kiến'} value={note} onChange={(e) => setNote(e.target.value)} />
      </Dialog>
    </Card>
  );
}

/** So hai số ngày dạng chữ "1,5" (không qua số thực): >0 khi a lớn hơn b. */
export function compareDays(a: string, b: string): number {
  const bp = (t: string) => {
    const [w, f = ''] = t.replace('-', '').split(',');
    const v = Number(w) * 10_000 + Number(f.padEnd(4, '0') || '0');
    return t.startsWith('-') ? -v : v;
  };
  return bp(a) - bp(b);
}
