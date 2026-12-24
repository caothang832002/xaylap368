// M2-3 (docs/41 mục 5): nhật ký thi công theo dự án.
// - "Của tôi" (dùng trên điện thoại): nháp trong máy và trạng thái đồng bộ, nhật ký tôi đã lập.
// - "Lịch": lịch nhật ký theo tháng của dự án. - "Lũy kế": khối lượng lũy kế theo dòng BOQ (không có đơn giá).
// - "Lệnh dừng" (PL-08): hạng mục đang dừng thi công, điều kiện và cho thi công lại. Phần mềm chỉ hiển thị, cảnh báo.
// - "Mẫu nhật ký" (GY-0004b, PL-01): mục bắt buộc của nhật ký dự án, cho người có quyền NHAT_KY_MAU_SUA.
// GD-3 (docs/60 mục 3): đầu trang, thanh thẻ, thẻ, bảng, ô trống, nút của bộ thành phần chung.
import { NotebookPen } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../api';
import { ActionButton, Badge, Field, Status, useLoad, usePermission, Warnings } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, Collapsible, EmptyState, Notice, PageHeader, StatusBadge, Table, Tabs, TextArea, type Tone } from '../components/ui';
import { cachedGet, loadMe } from '../diary/cache';
import { flattenWbs, todayVietnam, type WbsNode } from '../diary/model';
import { loadProjectHeader } from '../external/model';
import { diaryQueue, needsAttention, OTHER_ACCOUNT_TEXT, startAutoSync, type DiaryDraft, type DiaryQueue, type SyncOutcome } from '../diary/queue';
import { shiftName, useShifts } from '../shifts';
import { formatDate, formatQuantity, label } from '../format';
import { href } from '../router';
import { useOnline, type MeInfo } from './DiaryEditPage';
import { DiaryTemplateView } from './DiaryTemplateView';

interface DiaryRow {
  id: string;
  date: string;
  shift: string;
  shiftCode?: string | null;
  status: string;
  authorId: string;
  nguoiLap: string | null;
  correctsDiaryId: string | null;
  soDong: { congViec: number; nhanLucThietBi: number; vatTu: number };
}

const TABS: [string, string][] = [
  ['cua-toi', 'Của tôi'],
  ['lich', 'Lịch'],
  ['luy-ke', 'Lũy kế khối lượng'],
  ['lenh-dung', 'Lệnh dừng'],
];

const TEMPLATE_TAB: [string, string] = ['mau', 'Mẫu nhật ký'];

// M8-8: tài khoản ngoài của bên giám sát (tư vấn giám sát, chủ đầu tư) chỉ có phần xem nhật ký nhà thầu đã gửi — máy chủ không mở
// cho họ nháp, lũy kế, lệnh dừng, nên trang không gọi các đường dẫn đó và không hiện nút lập.
const EXTERNAL_TABS: [string, string][] = [['lich', 'Nhật ký theo ngày']];

export function DiaryProjectPage({ projectId, tab: requestedTab, queue = diaryQueue, external = false }: { projectId: string; tab: string; queue?: DiaryQueue; external?: boolean }) {
  const project = useLoad(() => (external ? loadProjectHeader(projectId, true) : cachedGet<{ code: string; name: string }>(`/du-an/${projectId}`)), [projectId, external]);
  const mayWrite = usePermission('NHAT_KY_LAP', projectId);
  const canWrite = mayWrite && !external;
  // GY-0004b: người khác không thấy thẻ; mở thẳng đường dẫn thì chỉ xem được.
  const mayEditTemplate = usePermission('NHAT_KY_MAU_SUA', projectId);
  const tabs = external ? EXTERNAL_TABS : mayEditTemplate || requestedTab === 'mau' ? [...TABS, TEMPLATE_TAB] : TABS;
  const tab = external ? 'lich' : requestedTab;
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Nhật ký thi công' }]} />
      <PageHeader
        title={`Nhật ký thi công${project.data ? ` — ${project.data.name}` : ''}`}
        actions={
          canWrite && tab === 'cua-toi' ? (
            <ButtonLink href={href(`du-an/${projectId}/nhat-ky/lap`)} icon={<NotebookPen />}>
              Lập nhật ký hôm nay
            </ButtonLink>
          ) : undefined
        }
      />
      <Tabs label="Các phần của nhật ký" active={tab} items={tabs.map(([code, text]) => ({ id: code, label: text, href: href(`du-an/${projectId}/nhat-ky/${code}`) }))} />
      {external && (
        <Notice tone="tin" passive>
          Chỉ hiện nhật ký nhà thầu đã gửi xác nhận. Bấm vào một nhật ký để xem và xác nhận hoặc từ chối với tư cách của bạn.
        </Notice>
      )}
      {tab === 'cua-toi' && <MyDiaries projectId={projectId} queue={queue} canWrite={canWrite} />}
      {tab === 'lich' && <DiaryCalendar projectId={projectId} external={external} />}
      {tab === 'luy-ke' && <CumulativeView projectId={projectId} />}
      {tab === 'lenh-dung' && <StopOrders projectId={projectId} />}
      {tab === 'mau' && <DiaryTemplateView projectId={projectId} canEdit={mayEditTemplate} />}
    </section>
  );
}

// ---------------------------------------------------------------- GY-0044: nhật ký chờ tôi xác nhận

/**
 * GY-0044 (phiếu góp ý 24/12): chỉ huy trưởng mở "Chờ tôi duyệt" và thẻ "Của tôi" của Nhật ký đều không thấy nhật ký kỹ thuật vừa gửi,
 * phải vào Lịch mới thấy. "Chờ tôi duyệt" chỉ gom chứng từ theo bảng hạn mức; xác nhận nhật ký là việc riêng (cũng có ở "Việc của tôi").
 * Danh sách là nhật ký Chờ xác nhận của dự án do người khác lập; ai được xác nhận với tư cách gì vẫn do máy chủ kiểm khi bấm Xác nhận.
 */
function WaitingForConfirm({ projectId, myId }: { projectId: string; myId: string }) {
  const waiting = useLoad(() => api.get<DiaryRow[]>(`/du-an/${projectId}/nhat-ky?trangThai=CHO_XAC_NHAN`), [projectId]);
  const rows = (waiting.data ?? []).filter((r) => r.authorId !== myId);
  if (!waiting.data || rows.length === 0) return null;
  return (
    <>
      <h2>Nhật ký chờ xác nhận</h2>
      <ul className="ui-ds-the" aria-label="Nhật ký chờ xác nhận">
        {rows.map((r) => (
          <li key={r.id} className="ui-the">
            <a href={href(`nhat-ky/${r.id}`)}>
              {formatDate(r.date)} · {label(r.shiftCode ?? r.shift)}
            </a>{' '}
            <Badge code={r.status} />
            {r.nguoiLap && <span className="ui-chu-phu ui-chu-nho"> · {r.nguoiLap} lập</span>}
          </li>
        ))}
      </ul>
      <p className="ui-chu-phu ui-chu-nho">Bấm vào nhật ký để xem và Xác nhận hoặc Từ chối. Nhật ký chờ xác nhận cũng có ở "Việc của tôi"; mục "Chờ tôi duyệt" chỉ gom chứng từ duyệt theo hạn mức (đơn mua, kỳ thanh toán…).</p>
    </>
  );
}

// ---------------------------------------------------------------- Của tôi: nháp trong máy, trạng thái đồng bộ

const DRAFT_STATUS: Record<DiaryDraft['trangThai'], [string, Tone]> = {
  TRONG_MAY: ['Đang soạn, chưa bấm lưu', 'nhap'],
  CHO_GUI: ['Chờ gửi', 'cho'],
  XUNG_DOT: ['Trùng với bản trên máy chủ', 'loi'],
  LOI: ['Máy chủ chưa nhận', 'loi'],
  KHONG_CON_TREN_MAY_CHU: ['Máy chủ không còn nhật ký này', 'loi'],
};

function useDrafts(queue: DiaryQueue, ownerId: string | undefined): DiaryDraft[] {
  // Ảnh chụp danh sách nháp đổi khi hàng đợi báo thay đổi.
  const version = useSyncExternalStore(
    (notify) => queue.subscribe(notify),
    () => JSON.stringify(ownerId ? queue.list(ownerId) : []),
  );
  return JSON.parse(version) as DiaryDraft[];
}

export function MyDiaries({ projectId, queue, canWrite = true }: { projectId: string; queue: DiaryQueue; canWrite?: boolean }) {
  // GD-24b: mất mạng mà chưa có bản "tôi là ai" trong máy vẫn hiện được nháp của người đang đăng nhập.
  const me = useLoad(() => loadMe<MeInfo>(), []);
  const ownerId = me.data?.id;
  const online = useOnline();
  const shifts = useShifts();
  const drafts = useDrafts(queue, ownerId).filter((d) => d.duAnId === projectId);
  const mine = useLoad(() => cachedGet<DiaryRow[]>(`/du-an/${projectId}/nhat-ky?cuaToi=true`), [projectId]);
  // GD-25b (góp ý GY-0003): người không có quyền lập nhật ký (kế toán, giám đốc…) không thấy nút "Lập nhật ký hôm nay", nên lời nhắc
  // không bảo bấm nút đó mà chỉ sang thẻ Lịch, nơi xem nhật ký mọi người đã gửi.
  const mayWrite = usePermission('NHAT_KY_LAP', projectId);
  // GY-0044: người xác nhận nhật ký (chỉ huy trưởng) không lập nhật ký; thẻ này hiện nhật ký người khác gửi đang chờ xác nhận.
  const mayConfirm = usePermission('NHAT_KY_XAC_NHAN', projectId);
  const [lastSync, setLastSync] = useState<string | null>(null);

  const report = (outcomes: SyncOutcome[]) => {
    const sent = outcomes.filter((o) => o.ketQua === 'DA_GUI').length;
    const waiting = outcomes.filter((o) => o.ketQua === 'CHO_MANG').length;
    // GD-24b: mã đăng nhập không phải của người lập nháp — giữ nháp, báo rõ.
    const otherAccount = outcomes.filter((o) => o.ketQua === 'KHAC_NGUOI').length;
    const problems = outcomes.length - sent - waiting - otherAccount;
    setLastSync([sent ? `Đã gửi ${sent} nháp lên máy chủ.` : '', waiting ? `${waiting} nháp chưa gửi được, sẽ thử lại khi có mạng.` : '', otherAccount ? OTHER_ACCOUNT_TEXT : '', problems ? `${problems} nháp cần bạn xem lại.` : ''].filter(Boolean).join(' '));
    if (sent) mine.reload();
  };

  // GD-24b: nháp đã kẹt "Không tìm thấy nhật ký." từ bản cũ được hỏi lại máy chủ một lần khi mở trang.
  useEffect(() => {
    if (ownerId && online) void queue.recheckBound(ownerId).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, ownerId]);

  // Tự gửi các nháp đang chờ: ngay khi mở màn hình và mỗi lần có mạng trở lại.
  useEffect(() => {
    if (!ownerId) return undefined;
    return startAutoSync(queue, ownerId, report);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, ownerId]);

  const waitingCount = drafts.filter((d) => d.trangThai === 'CHO_GUI').length;
  // GD-24b: nháp lỗi, trùng, mất trên máy chủ không tự gửi nhưng phải hiện ở trạng thái đồng bộ, không báo "không có gì".
  const attentionCount = drafts.filter(needsAttention).length;
  const syncText = [
    waitingCount === 0 ? (attentionCount === 0 ? 'Không có nháp nào chờ gửi.' : 'Không có nháp nào đang tự gửi.') : `${waitingCount} nháp chờ gửi lên máy chủ${online ? '.' : '; sẽ tự gửi khi có mạng.'}`,
    attentionCount > 0 ? `${attentionCount} nháp máy chủ chưa nhận, cần bạn xem lại bên dưới.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <Card title="Trạng thái đồng bộ" tone={online ? undefined : 'cho'}>
      <div role="status" aria-label="Trạng thái đồng bộ">
        <p>
          {online ? <Badge code="CO_MANG" tone="ok" /> : <Badge code="MAT_MANG" tone="bad" />}{' '}
          {syncText}
        </p>
        {lastSync && <p className="ui-chu-phu ui-chu-nho">{lastSync}</p>}
        {ownerId && waitingCount > 0 && (
          <ActionButton variant="phu" action={() => queue.sync(ownerId)} onDone={(o) => report(o as SyncOutcome[])}>
            Gửi ngay
          </ActionButton>
        )}
      </div>
      </Card>

      {drafts.length > 0 && (
        <>
          <h2>Nháp trong máy này</h2>
          <ul className="ui-ds-the" aria-label="Nháp trong máy">
            {drafts.map((d) => (
              <li key={d.khoaDongBo} className={`ui-the ${needsAttention(d) ? 'ui-the-loi' : ''}`}>
                <strong>
                  {formatDate(d.ngay)} · {shiftName(shifts, d.ca) || label(d.ca)}
                </strong>{' '}
                <StatusBadge tone={DRAFT_STATUS[d.trangThai][1]}>{DRAFT_STATUS[d.trangThai][0]}</StatusBadge>
                {d.guiXacNhan && d.trangThai === 'CHO_GUI' && <span className="ui-chu-phu ui-chu-nho"> · gửi xác nhận luôn khi có mạng</span>}
                <div className="ui-chu-phu ui-chu-nho">
                  {d.noiDung.congViec.length} công việc · {d.anh.length} ảnh
                </div>
                {(d.trangThai === 'LOI' || d.trangThai === 'KHONG_CON_TREN_MAY_CHU') && d.loi && <p className="ui-chu-loi">{d.loi}</p>}
                {d.trangThai === 'XUNG_DOT' && d.nhatKyTrungId ? (
                  <div>
                    <p>
                      Trên máy chủ đã có nhật ký của bạn cho ngày và ca này. Phần mềm giữ cả hai bản, bạn chọn bản cần giữ:{' '}
                      <a href={href(`du-an/${projectId}/nhat-ky/lap/${d.khoaDongBo}`)}>xem bản trong máy</a> ·{' '}
                      <a href={href(`nhat-ky/${d.nhatKyTrungId}`)}>xem bản trên máy chủ</a>
                    </p>
                    <div className="ui-thanh">
                      <ActionButton
                        confirm="Ghi nội dung bản trong máy đè lên bản trên máy chủ?"
                        action={async () => {
                          queue.keepLocal(d.khoaDongBo);
                          return ownerId ? queue.sync(ownerId) : [];
                        }}
                        onDone={(o) => report(o as SyncOutcome[])}
                      >
                        Giữ bản trong máy
                      </ActionButton>
                      <ActionButton variant="phu" confirm="Bỏ bản trong máy, giữ bản trên máy chủ?" action={() => queue.keepServer(d.khoaDongBo)}>
                        Giữ bản trên máy chủ
                      </ActionButton>
                    </div>
                  </div>
                ) : d.trangThai === 'KHONG_CON_TREN_MAY_CHU' ? (
                  // GD-24b: hai lối ra rõ ràng thay cho nháp kẹt "Không tìm thấy nhật ký."
                  <div className="ui-thanh">
                    <ActionButton
                      action={async () => {
                        // Chuyển sang khóa đồng bộ mới rồi gửi thành nhật ký mới.
                        queue.recreate(d.khoaDongBo);
                        return ownerId ? queue.sync(ownerId) : [];
                      }}
                      onDone={(o) => report(o as SyncOutcome[])}
                    >
                      Tạo lại từ nháp
                    </ActionButton>
                    <a href={href(`du-an/${projectId}/nhat-ky/lap/${d.khoaDongBo}`)}>Mở để xem</a>
                    <ActionButton variant="phu" confirm="Bỏ nháp này khỏi máy? Nội dung chưa gửi sẽ mất." action={() => queue.remove(d.khoaDongBo)}>
                      Bỏ nháp
                    </ActionButton>
                  </div>
                ) : (
                  <div className="ui-thanh">
                    <a href={href(`du-an/${projectId}/nhat-ky/lap/${d.khoaDongBo}`)}>Mở để sửa</a>
                    {d.nhatKyId !== null && d.trangThai === 'LOI' && <a href={href(`nhat-ky/${d.nhatKyId}`)}>Xem nhật ký trên máy chủ</a>}
                    {d.nhatKyId === null ? (
                      <ActionButton variant="phu" confirm="Xóa nháp này khỏi máy?" action={() => queue.remove(d.khoaDongBo)}>
                        Xóa nháp
                      </ActionButton>
                    ) : (
                      d.trangThai !== 'CHO_GUI' && (
                        // GD-24b: nháp đã gắn nhật ký trên máy chủ vẫn bỏ được bản trong máy (bản trên máy chủ giữ nguyên).
                        <ActionButton variant="phu" confirm="Bỏ bản trong máy? Nhật ký trên máy chủ giữ nguyên, phần sửa chưa gửi sẽ mất." action={() => queue.remove(d.khoaDongBo)}>
                          Bỏ bản trong máy
                        </ActionButton>
                      )
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {mayConfirm && ownerId && <WaitingForConfirm projectId={projectId} myId={ownerId} />}

      <h2>Nhật ký tôi đã lập</h2>
      <Status state={mine}>
        {(rows) =>
          rows.length === 0 && !canWrite && mayConfirm ? (
            // GY-0044: người xác nhận không bị báo "chỉ xem" — họ xác nhận nhật ký ở phần trên hoặc thẻ Lịch.
            <EmptyState
              title="Bạn không lập nhật ký ở dự án này."
              hint="Nhật ký do kỹ thuật hiện trường lập; nhật ký đang chờ bạn xác nhận nằm ở phần trên. Mở thẻ Lịch để xem nhật ký các ngày."
              action={
                <ButtonLink href={href(`du-an/${projectId}/nhat-ky/lich`)} variant="phu">
                  Xem lịch nhật ký
                </ButtonLink>
              }
            />
          ) : rows.length === 0 && !canWrite ? (
            // GY-0003: người chỉ xem (ví dụ kế toán trưởng) không có nút lập — chỉ sang thẻ Lịch thay vì bảo bấm nút không có.
            <EmptyState
              title="Tài khoản của bạn chỉ xem nhật ký ở dự án này."
              hint="Nhật ký do kỹ thuật hiện trường lập. Mở thẻ Lịch để xem nhật ký các ngày của dự án."
              action={
                <ButtonLink href={href(`du-an/${projectId}/nhat-ky/lich`)} variant="phu">
                  Xem lịch nhật ký
                </ButtonLink>
              }
            />
          ) : rows.length === 0 ? (
            <EmptyState title="Bạn chưa có nhật ký nào trên máy chủ ở dự án này." hint="Bấm “Lập nhật ký hôm nay” để bắt đầu; mất mạng vẫn lưu nháp trong máy được." />
          ) : (
            <ul className="ui-ds-the" aria-label="Nhật ký của tôi">
              {rows.map((r) => (
                <li key={r.id} className="ui-the">
                  <a href={href(`nhat-ky/${r.id}`)}>
                    {formatDate(r.date)} · {label(r.shiftCode ?? r.shift)}
                  </a>{' '}
                  <Badge code={r.status} />
                  {r.correctsDiaryId && <span className="ui-chu-phu ui-chu-nho"> · bản đính chính</span>}
                  <div className="ui-chu-phu ui-chu-nho">
                    {r.soDong.congViec} công việc · {r.soDong.nhanLucThietBi} dòng nhân lực, thiết bị · {r.soDong.vatTu} vật tư
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Lịch nhật ký theo tháng

/** Các tuần (thứ Hai → Chủ nhật) của một tháng "yyyy-mm"; ô ngoài tháng là null. */
export function monthWeeks(month: string): (string | null)[][] {
  const [year, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const firstWeekday = (new Date(Date.UTC(year, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: firstWeekday }, () => null);
  for (let d = 1; d <= days; d += 1) cells.push(`${month}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

export function shiftMonth(month: string, delta: number): string {
  const [year, m] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

export function DiaryCalendar({ projectId, external = false }: { projectId: string; external?: boolean }) {
  const [month, setMonth] = useState(() => todayVietnam().slice(0, 7));
  const weeks = monthWeeks(month);
  const lastDay = weeks.flat().filter(Boolean).at(-1)!;
  const diaries = useLoad(() => api.get<DiaryRow[]>(`/du-an/${projectId}/nhat-ky?tuNgay=${month}-01&denNgay=${lastDay}`), [projectId, month]);
  const today = todayVietnam();
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <Button variant="phu" onClick={() => setMonth(shiftMonth(month, -1))}>
          Tháng trước
        </Button>
        <strong aria-live="polite">
          Tháng {month.slice(5)}/{month.slice(0, 4)}
        </strong>
        <Button variant="phu" disabled={month >= today.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))}>
          Tháng sau
        </Button>
      </div>
      <Status state={diaries}>
        {(rows) => {
          const byDay = new Map<string, DiaryRow[]>();
          for (const r of rows) byDay.set(r.date.slice(0, 10), [...(byDay.get(r.date.slice(0, 10)) ?? []), r]);
          return (
            <Table className="ui-lich" aria-label="Lịch nhật ký">
                <thead>
                  <tr>
                    {['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'].map((d) => (
                      <th key={d}>{d}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {weeks.map((week, i) => (
                    <tr key={i}>
                      {week.map((day, j) => (
                        <td key={j} className={day === today ? 'ui-lich-hom-nay' : undefined} data-ngay={day ?? undefined}>
                          {day && (
                            <>
                              <div className="ui-chu-phu ui-chu-nho">{Number(day.slice(8))}</div>
                              {(byDay.get(day) ?? []).map((r) => (
                                <div key={r.id} className="ui-lich-muc">
                                  <a href={href(`nhat-ky/${r.id}`)}>
                                    {r.nguoiLap ?? 'Nhật ký'}
                                    {r.shiftCode && r.shiftCode !== 'CA_1' ? ` (${label(r.shiftCode).toLowerCase()})` : r.shift === 'CA_DEM' ? ' (ca đêm)' : ''}
                                  </a>{' '}
                                  <Badge code={r.status} />
                                </div>
                              ))}
                              {day <= today && !byDay.has(day) && <div className="ui-chu-phu ui-chu-nho">{external ? 'Chưa có nhật ký gửi xác nhận' : 'Chưa có nhật ký'}</div>}
                            </>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </Table>
          );
        }}
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Lũy kế khối lượng theo dòng BOQ

interface Cumulative {
  denNgay: string;
  phienBan: { seq: number; number: string } | null;
  dong: { lineKey: string; maHieu: string | null; noiDung: string; donVi: string | null; khoiLuongHopDong: string; luyKe: string; conLai: string; vuot: boolean }[];
  canhBao: string[];
}

export function CumulativeView({ projectId }: { projectId: string }) {
  const contracts = useLoad(() => api.get<{ id: string; number: string }[]>(`/du-an/${projectId}/hop-dong`), [projectId]);
  const [contractId, setContractId] = useState('');
  const [until, setUntil] = useState(todayVietnam);
  const selected = contractId || contracts.data?.[0]?.id || '';
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <Field label="Hợp đồng">
          <select value={selected} onChange={(e) => setContractId(e.target.value)}>
            {(contracts.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.number}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tính đến ngày">
          <input type="date" value={until} onChange={(e) => e.target.value && setUntil(e.target.value)} />
        </Field>
      </div>
      {contracts.data?.length === 0 && <EmptyState title="Dự án chưa có hợp đồng." hint="Lũy kế khối lượng tính theo dòng BOQ của hợp đồng." />}
      {selected && <CumulativeTable contractId={selected} until={until} />}
    </>
  );
}

function CumulativeTable({ contractId, until }: { contractId: string; until: string }) {
  const data = useLoad(() => api.get<Cumulative>(`/hop-dong/${contractId}/nhat-ky/luy-ke?denNgay=${until}`), [contractId, until]);
  return (
    <>
      <Status state={data}>
        {(c) => (
          <>
            <p className="ui-chu-phu ui-chu-nho">
              Chỉ tính nhật ký đã xác nhận. {c.phienBan ? `Khối lượng hợp đồng theo phiên bản ${c.phienBan.number} hiệu lực tại ngày tra.` : 'Hợp đồng chưa có phiên bản hiệu lực tại ngày tra.'} Vượt khối lượng hợp đồng chỉ là
              cảnh báo (có thể là phát sinh), không chặn.
            </p>
            <Warnings checks={c.canhBao} />
            <Table aria-label="Lũy kế khối lượng">
                <thead>
                  <tr>
                    <th>Mã hiệu</th>
                    <th>Nội dung</th>
                    <th>Đơn vị</th>
                    <th className="num">Khối lượng hợp đồng</th>
                    <th className="num">Lũy kế đã xác nhận</th>
                    <th className="num">Còn lại</th>
                  </tr>
                </thead>
                <tbody>
                  {c.dong.map((r) => (
                    <tr key={r.lineKey} className={r.vuot ? 'ui-dong-loi' : undefined}>
                      <td>{r.maHieu ?? '—'}</td>
                      <td className="ui-cot-rong">
                        {r.noiDung} {r.vuot && <Badge code="CANH_BAO" />}
                      </td>
                      <td>{r.donVi ?? '—'}</td>
                      <td className="num">{formatQuantity(r.khoiLuongHopDong)}</td>
                      <td className="num">{formatQuantity(r.luyKe)}</td>
                      <td className="num">{formatQuantity(r.conLai)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
          </>
        )}
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Lệnh dừng thi công (PL-08)

interface StopOrder {
  id: string;
  wbsNodeId: string | null;
  diaryId: string | null;
  reason: string;
  resumeConditions: string | null;
  status: string;
  issuedAt: string;
  resumeEvidence: string | null;
  resumedAt: string | null;
}

interface WbsStatus {
  dungToanDuAn: boolean;
  hangMuc: { id: string; ma: string; ten: string; trangThai: string; lenhDungId: string | null }[];
}

export function StopOrders({ projectId }: { projectId: string }) {
  const orders = useLoad(() => api.get<StopOrder[]>(`/du-an/${projectId}/lenh-dung`), [projectId]);
  const status = useLoad(() => api.get<WbsStatus>(`/du-an/${projectId}/hang-muc/trang-thai-thi-cong`), [projectId]);
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`), [projectId]);
  const canEdit = usePermission('LENH_DUNG_SUA', projectId);
  // GD-25b (góp ý GY-0004): nút "Lập nhật ký hôm nay" chỉ hiện với người được lập nhật ký; lời nhắc chỉ nói "form phía trên" khi có form.
  const mayWriteDiary = usePermission('NHAT_KY_LAP', projectId);
  const nodes = flattenWbs(wbs.data ?? []);
  const nameOf = (id: string | null) => (id === null ? 'Toàn dự án' : (nodes.find((n) => n.id === id)?.name ?? 'Hạng mục'));
  const reload = () => {
    orders.reload();
    status.reload();
  };
  const [form, setForm] = useState({ hangMucId: '', lyDo: '', dieuKien: '' });

  return (
    <>
      <p className="ui-chu-phu ui-chu-nho">Hạng mục có lệnh dừng chưa cho thi công lại thì hiện trạng thái dừng (kể cả hạng mục con). Phần mềm chỉ hiển thị và cảnh báo, không tự chặn nghiệp vụ khác (PL-08, chưa đối chiếu văn bản gốc).</p>

      <h2>Hạng mục đang dừng thi công</h2>
      <Status state={status}>
        {(s) => {
          const stopped = s.hangMuc.filter((h) => h.trangThai === 'DUNG_THI_CONG');
          return stopped.length === 0 && !s.dungToanDuAn ? (
            <p>Không có hạng mục nào đang dừng thi công.</p>
          ) : (
            <ul className="ui-ds-gon" aria-label="Hạng mục đang dừng">
              {s.dungToanDuAn && (
                <li>
                  <Badge code="DUNG_THI_CONG" /> Toàn dự án
                </li>
              )}
              {stopped.map((h) => (
                <li key={h.id}>
                  <Badge code="DUNG_THI_CONG" /> {h.ma} {h.ten}
                </li>
              ))}
            </ul>
          );
        }}
      </Status>

      {canEdit && (
        <Collapsible title="Lập lệnh dừng thi công">
          <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
            <Field label="Hạng mục dừng">
              <select value={form.hangMucId} onChange={(e) => setForm({ ...form, hangMucId: e.target.value })}>
                <option value="">Toàn dự án</option>
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </select>
            </Field>
            <TextArea label="Lý do dừng" value={form.lyDo} onChange={(e) => setForm({ ...form, lyDo: e.target.value })} />
            <TextArea label="Điều kiện cho thi công lại (có thể ghi sau)" value={form.dieuKien} onChange={(e) => setForm({ ...form, dieuKien: e.target.value })} />
            <ActionButton
              action={async () => {
                if (!form.lyDo.trim()) throw new Error('Cần nhập lý do dừng.');
                return api.post(`/du-an/${projectId}/lenh-dung`, { hangMucId: form.hangMucId || null, lyDo: form.lyDo.trim(), dieuKienThiCongLai: form.dieuKien.trim() || null });
              }}
              onDone={() => {
                setForm({ hangMucId: '', lyDo: '', dieuKien: '' });
                reload();
              }}
            >
              Lập lệnh dừng
            </ActionButton>
          </form>
        </Collapsible>
      )}

      <h2>Các lệnh dừng</h2>
      <Status state={orders}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title="Chưa có lệnh dừng thi công nào."
              hint={canEdit ? 'Lệnh dừng xuất hiện khi nhật ký có sự việc an toàn mức nặng, hoặc khi bạn lập lệnh ở form phía trên.' : 'Lệnh dừng xuất hiện khi nhật ký có sự việc an toàn mức nặng, hoặc khi người có quyền lập lệnh dừng.'}
              action={mayWriteDiary ? <ButtonLink href={href(`du-an/${projectId}/nhat-ky/lap`)}>Lập nhật ký hôm nay</ButtonLink> : undefined}
            />
          ) : (
            <ul className="ui-ds-the" aria-label="Các lệnh dừng">
              {rows.map((o) => (
                <StopOrderCard key={o.id} order={o} scope={nameOf(o.wbsNodeId)} canEdit={canEdit} onChanged={reload} />
              ))}
            </ul>
          )
        }
      </Status>
    </>
  );
}

function StopOrderCard({ order: o, scope, canEdit, onChanged }: { order: StopOrder; scope: string; canEdit: boolean; onChanged: () => void }) {
  const [conditions, setConditions] = useState(o.resumeConditions ?? '');
  const [evidence, setEvidence] = useState('');
  const active = o.status === 'DANG_DUNG';
  return (
    <li className={`ui-the ${active ? 'ui-the-loi' : ''}`}>
      <strong>{scope}</strong> <Badge code={o.status} /> <span className="ui-chu-phu ui-chu-nho">lập ngày {formatDate(o.issuedAt)}</span>
      <p>{o.reason}</p>
      {o.diaryId && (
        <p className="ui-chu-nho">
          <a href={href(`nhat-ky/${o.diaryId}`)}>Nhật ký ghi sự việc</a>
        </p>
      )}
      <p>
        <span className="ui-chu-phu">Điều kiện cho thi công lại:</span> {o.resumeConditions ?? <em>chưa ghi — chưa thể cho thi công lại</em>}
      </p>
      {!active && (
        <p>
          <span className="ui-chu-phu">Chứng cứ đã đáp ứng:</span> {o.resumeEvidence} ({formatDate(o.resumedAt)})
        </p>
      )}
      {active && canEdit && (
        <div className="ui-luoi-o">
          <TextArea label="Điều kiện cho thi công lại" value={conditions} onChange={(e) => setConditions(e.target.value)} />
          <ActionButton variant="phu" action={() => api.patch(`/lenh-dung/${o.id}`, { dieuKienThiCongLai: conditions.trim() })} onDone={onChanged}>
            Ghi điều kiện
          </ActionButton>
          {o.resumeConditions && (
            <>
              <TextArea label="Chứng cứ các điều kiện đã đáp ứng" value={evidence} onChange={(e) => setEvidence(e.target.value)} />
              <ActionButton action={() => api.post(`/lenh-dung/${o.id}/cho-thi-cong-lai`, { chungCu: evidence.trim() })} onDone={onChanged} confirm="Cho thi công lại hạng mục này?">
                Cho thi công lại
              </ActionButton>
            </>
          )}
        </div>
      )}
    </li>
  );
}
