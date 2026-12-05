// M30-10 (docs/63 mục 6.10): khối Họp hôm nay và thẻ Cuộc họp trên trang dự án.
// Lỗi tải thì ẩn khối (trang Hôm nay và trang dự án đã có bài kiểm thử không chờ cuộc họp).
import { useState } from 'react';
import { api } from '../api';
import { errorText, useLoad, usePermission } from '../components/common';
import { Button, ButtonLink, Card, type Tone } from '../components/ui';
import { href } from '../router';
import { formatMeetingWhen, isBusy, todayMeetingsPath, vnLocalInput, type MeetingRow, type MeetingView } from '../work/meeting';

export function meetingStatusTone(status: string): Tone {
  if (status === 'DA_HOP' || status === 'CO_MAT' || status === 'THAM_DU' || status === 'DA_PHAT_HANH') return 'dat';
  if (status === 'HUY' || status === 'KHONG_THAM_DU') return 'loi';
  if (status === 'VANG' || status === 'NHAP') return 'nhap';
  if (status === 'CHUA_TRA_LOI' || status === 'CHUA_CHAC') return 'cho';
  return 'tin';
}

function clockSpan(start: string, end: string): string {
  const a = vnLocalInput(start).split('T')[1] ?? '';
  const b = vnLocalInput(end).split('T')[1] ?? '';
  return a && b ? `${a}–${b}` : formatMeetingWhen(start, end);
}

export function JoinButton({ meetingId }: { meetingId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <span className="ui-hanh-dong">
      <Button
        variant="chinh"
        small
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const result = await api.post<{ duongDan?: string | null }>(`/cuoc-hop/${meetingId}/vao-hop`);
            if (result.duongDan) {
              try {
                window.open(result.duongDan, '_blank', 'noopener,noreferrer');
              } catch {
                // jsdom có thể ném khi mở cửa sổ; liên kết vẫn do máy chủ trả về.
              }
            }
          } catch (reason) {
            setError(errorText(reason));
          } finally {
            setBusy(false);
          }
        }}
      >
        Vào họp
      </Button>
      {error && (
        <span className="ui-chu-loi" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

function MeetingLine({ row }: { row: MeetingRow }) {
  if (isBusy(row)) {
    return (
      <li className="ui-the ui-the-gon">
        <strong>Bận</strong>
        <span className="ui-chu-phu">{clockSpan(row.batDau, row.ketThuc)}</span>
      </li>
    );
  }
  return (
    <li className="ui-the ui-the-gon">
      <span className="ui-the-gon-dau">
        <a href={href(`cuoc-hop/${row.id}`)}>
          <strong>{row.tieuDe}</strong>
        </a>
        <span className="ui-chu-phu">{clockSpan(row.batDau, row.ketThuc)}</span>
      </span>
      {row.vaoHop.hien && <JoinButton meetingId={row.id} />}
    </li>
  );
}

export function TodayMeetings() {
  const board = useLoad(() => api.get<MeetingRow[]>(todayMeetingsPath()).catch(() => null), []);
  if (board.loading || board.data == null) return null;
  const rows = board.data.slice(0, 8);
  return (
    <Card title="Họp hôm nay" actions={<ButtonLink href={href('cuoc-hop')} variant="chu">Xem tất cả</ButtonLink>}>
      {rows.length === 0 ? (
        <p className="ui-chu-phu">Không có cuộc họp trong ngày.</p>
      ) : (
        <ul className="ui-ds-the" aria-label="Họp hôm nay">
          {rows.map((row) => (
            <MeetingLine key={row.id} row={row} />
          ))}
        </ul>
      )}
    </Card>
  );
}

export function ProjectMeetingsCard({ projectId }: { projectId: string }) {
  const canCreate = usePermission('CUOC_HOP_LAP', 'BAT_KY');
  const board = useLoad(
    () => api.get<MeetingRow[]>(`/cuoc-hop?duAnId=${encodeURIComponent(projectId)}&trangThai=DU_KIEN`).catch(() => null),
    [projectId],
  );
  if (board.loading || board.data == null) return null;
  const rows = board.data.slice(0, 5);
  return (
    <Card
      title="Cuộc họp"
      actions={
        <ButtonLink href={href(`cuoc-hop?duAnId=${projectId}`)} variant="chu">
          Xem tất cả
        </ButtonLink>
      }
    >
      {rows.length === 0 ? (
        <p className="ui-chu-phu">Chưa có cuộc họp sắp tới của dự án này.</p>
      ) : (
        <ul className="ui-ds-the" aria-label="Cuộc họp của dự án">
          {rows.map((row) => (
            <MeetingLine key={row.id} row={row} />
          ))}
        </ul>
      )}
      {canCreate && (
        <div className="ui-thanh">
          <ButtonLink href={href(`cuoc-hop/lap?duAnId=${projectId}`)} variant="phu">
            Lập cuộc họp
          </ButtonLink>
        </div>
      )}
    </Card>
  );
}

export function placeOf(row: Pick<MeetingView, 'diaDiem' | 'trucTuyen'>): string {
  const parts = [row.diaDiem, row.trucTuyen ? 'Trực tuyến' : ''].filter(Boolean);
  return parts.join(' · ') || 'Chưa ghi địa điểm';
}
