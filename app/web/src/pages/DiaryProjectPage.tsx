// M2-3 (docs/41 mục 5): nhật ký thi công theo dự án.
// - "Của tôi" (dùng trên điện thoại): nháp trong máy và trạng thái đồng bộ, nhật ký tôi đã lập.
// - "Lịch": lịch nhật ký theo tháng của dự án. - "Lũy kế": khối lượng lũy kế theo dòng BOQ (không có đơn giá).
// - "Lệnh dừng" (PL-08): hạng mục đang dừng thi công, điều kiện và cho thi công lại. Phần mềm chỉ hiển thị, cảnh báo.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../api';
import { ActionButton, Badge, Field, Status, useLoad, usePermission, Warnings } from '../components/common';
import { cachedGet } from '../diary/cache';
import { flattenWbs, todayVietnam, type WbsNode } from '../diary/model';
import { diaryQueue, startAutoSync, type DiaryDraft, type DiaryQueue, type SyncOutcome } from '../diary/queue';
import { formatDate, formatQuantity, label } from '../format';
import { href } from '../router';
import { useOnline, type MeInfo } from './DiaryEditPage';

interface DiaryRow {
  id: string;
  date: string;
  shift: string;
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

export function DiaryProjectPage({ projectId, tab, queue = diaryQueue }: { projectId: string; tab: string; queue?: DiaryQueue }) {
  const project = useLoad(() => cachedGet<{ code: string; name: string }>(`/du-an/${projectId}`), [projectId]);
  const canWrite = usePermission('NHAT_KY_LAP', projectId);
  return (
    <section>
      <p className="crumbs">
        <a href={href('du-an')}>Dự án</a> / <a href={href(`du-an/${projectId}`)}>{project.data?.code ?? '…'}</a> / Nhật ký thi công
      </p>
      <h1>Nhật ký thi công{project.data ? ` — ${project.data.name}` : ''}</h1>
      <nav className="tabs" aria-label="Các phần của nhật ký">
        {TABS.map(([code, text]) => (
          <a key={code} href={href(`du-an/${projectId}/nhat-ky/${code}`)} className={tab === code ? 'active' : undefined}>
            {text}
          </a>
        ))}
      </nav>
      {tab === 'cua-toi' && <MyDiaries projectId={projectId} queue={queue} canWrite={canWrite} />}
      {tab === 'lich' && <DiaryCalendar projectId={projectId} />}
      {tab === 'luy-ke' && <CumulativeView projectId={projectId} />}
      {tab === 'lenh-dung' && <StopOrders projectId={projectId} />}
    </section>
  );
}

// ---------------------------------------------------------------- Của tôi: nháp trong máy, trạng thái đồng bộ

const DRAFT_STATUS: Record<DiaryDraft['trangThai'], [string, 'ok' | 'warn' | 'bad' | 'muted']> = {
  TRONG_MAY: ['Đang soạn, chưa bấm lưu', 'muted'],
  CHO_GUI: ['Chờ gửi', 'warn'],
  XUNG_DOT: ['Trùng với bản trên máy chủ', 'bad'],
  LOI: ['Máy chủ chưa nhận', 'bad'],
};

function useDrafts(queue: DiaryQueue, ownerId: string | undefined): DiaryDraft[] {
  // Ảnh chụp danh sách nháp đổi khi hàng đợi báo thay đổi.
  const version = useSyncExternalStore(
    (notify) => queue.subscribe(notify),
    () => JSON.stringify(ownerId ? queue.list(ownerId) : []),
  );
  return JSON.parse(version) as DiaryDraft[];
}

export function MyDiaries({ projectId, queue, canWrite }: { projectId: string; queue: DiaryQueue; canWrite: boolean }) {
  const me = useLoad(() => cachedGet<MeInfo>('/toi'), []);
  const ownerId = me.data?.id;
  const online = useOnline();
  const drafts = useDrafts(queue, ownerId).filter((d) => d.duAnId === projectId);
  const mine = useLoad(() => cachedGet<DiaryRow[]>(`/du-an/${projectId}/nhat-ky?cuaToi=true`), [projectId]);
  const [lastSync, setLastSync] = useState<string | null>(null);

  const report = (outcomes: SyncOutcome[]) => {
    const sent = outcomes.filter((o) => o.ketQua === 'DA_GUI').length;
    const waiting = outcomes.filter((o) => o.ketQua === 'CHO_MANG').length;
    const problems = outcomes.length - sent - waiting;
    setLastSync([sent ? `Đã gửi ${sent} nháp lên máy chủ.` : '', waiting ? `${waiting} nháp chưa gửi được, sẽ thử lại khi có mạng.` : '', problems ? `${problems} nháp cần bạn xem lại.` : ''].filter(Boolean).join(' '));
    if (sent) mine.reload();
  };

  // Tự gửi các nháp đang chờ: ngay khi mở màn hình và mỗi lần có mạng trở lại.
  useEffect(() => {
    if (!ownerId) return undefined;
    return startAutoSync(queue, ownerId, report);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, ownerId]);

  const waitingCount = drafts.filter((d) => d.trangThai === 'CHO_GUI').length;

  return (
    <>
      {canWrite && (
        <p>
          <a className="button" href={href(`du-an/${projectId}/nhat-ky/lap`)}>
            Lập nhật ký hôm nay
          </a>
        </p>
      )}

      <h2>Trạng thái đồng bộ</h2>
      <div className="card" role="status" aria-label="Trạng thái đồng bộ">
        <p>
          {online ? <Badge code="CO_MANG" tone="ok" /> : <Badge code="MAT_MANG" tone="bad" />}{' '}
          {waitingCount === 0 ? 'Không có nháp nào chờ gửi.' : `${waitingCount} nháp chờ gửi lên máy chủ${online ? '.' : '; sẽ tự gửi khi có mạng.'}`}
        </p>
        {lastSync && <p className="muted small">{lastSync}</p>}
        {ownerId && waitingCount > 0 && (
          <ActionButton className="secondary" action={() => queue.sync(ownerId)} onDone={(o) => report(o as SyncOutcome[])}>
            Gửi ngay
          </ActionButton>
        )}
      </div>

      {drafts.length > 0 && (
        <>
          <h2>Nháp trong máy này</h2>
          <ul className="cards" aria-label="Nháp trong máy">
            {drafts.map((d) => (
              <li key={d.khoaDongBo} className={`card ${d.trangThai === 'XUNG_DOT' || d.trangThai === 'LOI' ? 'card-bad' : ''}`}>
                <strong>
                  {formatDate(d.ngay)} · {label(d.ca)}
                </strong>{' '}
                <span className={`badge badge-${DRAFT_STATUS[d.trangThai][1]}`}>{DRAFT_STATUS[d.trangThai][0]}</span>
                {d.guiXacNhan && d.trangThai === 'CHO_GUI' && <span className="muted small"> · gửi xác nhận luôn khi có mạng</span>}
                <div className="muted small">
                  {d.noiDung.congViec.length} công việc · {d.anh.length} ảnh
                </div>
                {d.trangThai === 'LOI' && d.loi && <p className="error">{d.loi}</p>}
                {d.trangThai === 'XUNG_DOT' && d.nhatKyTrungId ? (
                  <div>
                    <p>
                      Trên máy chủ đã có nhật ký của bạn cho ngày và ca này. Phần mềm giữ cả hai bản, bạn chọn bản cần giữ:{' '}
                      <a href={href(`du-an/${projectId}/nhat-ky/lap/${d.khoaDongBo}`)}>xem bản trong máy</a> ·{' '}
                      <a href={href(`nhat-ky/${d.nhatKyTrungId}`)}>xem bản trên máy chủ</a>
                    </p>
                    <div className="toolbar">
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
                      <ActionButton className="secondary" confirm="Bỏ bản trong máy, giữ bản trên máy chủ?" action={() => queue.keepServer(d.khoaDongBo)}>
                        Giữ bản trên máy chủ
                      </ActionButton>
                    </div>
                  </div>
                ) : (
                  <div className="toolbar">
                    <a href={href(`du-an/${projectId}/nhat-ky/lap/${d.khoaDongBo}`)}>Mở để sửa</a>
                    {d.nhatKyId === null && (
                      <ActionButton className="secondary" confirm="Xóa nháp này khỏi máy?" action={() => queue.remove(d.khoaDongBo)}>
                        Xóa nháp
                      </ActionButton>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <h2>Nhật ký tôi đã lập</h2>
      <Status state={mine}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="muted">Bạn chưa có nhật ký nào trên máy chủ ở dự án này.</p>
          ) : (
            <ul className="cards" aria-label="Nhật ký của tôi">
              {rows.map((r) => (
                <li key={r.id} className="card">
                  <a href={href(`nhat-ky/${r.id}`)}>
                    {formatDate(r.date)} · {label(r.shift)}
                  </a>{' '}
                  <Badge code={r.status} />
                  {r.correctsDiaryId && <span className="muted small"> · bản đính chính</span>}
                  <div className="muted small">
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

export function DiaryCalendar({ projectId }: { projectId: string }) {
  const [month, setMonth] = useState(() => todayVietnam().slice(0, 7));
  const weeks = monthWeeks(month);
  const lastDay = weeks.flat().filter(Boolean).at(-1)!;
  const diaries = useLoad(() => api.get<DiaryRow[]>(`/du-an/${projectId}/nhat-ky?tuNgay=${month}-01&denNgay=${lastDay}`), [projectId, month]);
  const today = todayVietnam();
  return (
    <>
      <div className="toolbar">
        <button type="button" className="secondary" onClick={() => setMonth(shiftMonth(month, -1))}>
          Tháng trước
        </button>
        <strong aria-live="polite">
          Tháng {month.slice(5)}/{month.slice(0, 4)}
        </strong>
        <button type="button" className="secondary" disabled={month >= today.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))}>
          Tháng sau
        </button>
      </div>
      <Status state={diaries}>
        {(rows) => {
          const byDay = new Map<string, DiaryRow[]>();
          for (const r of rows) byDay.set(r.date.slice(0, 10), [...(byDay.get(r.date.slice(0, 10)) ?? []), r]);
          return (
            <div className="table-wrap">
              <table className="calendar" aria-label="Lịch nhật ký">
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
                        <td key={j} className={day === today ? 'today' : undefined} data-ngay={day ?? undefined}>
                          {day && (
                            <>
                              <div className="muted small">{Number(day.slice(8))}</div>
                              {(byDay.get(day) ?? []).map((r) => (
                                <div key={r.id} className="calendar-item">
                                  <a href={href(`nhat-ky/${r.id}`)}>
                                    {r.nguoiLap ?? 'Nhật ký'}
                                    {r.shift === 'CA_DEM' ? ' (ca đêm)' : ''}
                                  </a>{' '}
                                  <Badge code={r.status} />
                                </div>
                              ))}
                              {day <= today && !byDay.has(day) && <div className="muted small">Chưa có nhật ký</div>}
                            </>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
      <div className="toolbar">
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
      {contracts.data?.length === 0 && <p className="muted">Dự án chưa có hợp đồng.</p>}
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
            <p className="muted small">
              Chỉ tính nhật ký đã xác nhận. {c.phienBan ? `Khối lượng hợp đồng theo phiên bản ${c.phienBan.number} hiệu lực tại ngày tra.` : 'Hợp đồng chưa có phiên bản hiệu lực tại ngày tra.'} Vượt khối lượng hợp đồng chỉ là
              cảnh báo (có thể là phát sinh), không chặn.
            </p>
            <Warnings checks={c.canhBao} />
            <div className="table-wrap">
              <table aria-label="Lũy kế khối lượng">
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
                    <tr key={r.lineKey} className={r.vuot ? 'row-bad' : undefined}>
                      <td>{r.maHieu ?? '—'}</td>
                      <td>
                        {r.noiDung} {r.vuot && <Badge code="CANH_BAO" />}
                      </td>
                      <td>{r.donVi ?? '—'}</td>
                      <td className="num">{formatQuantity(r.khoiLuongHopDong)}</td>
                      <td className="num">{formatQuantity(r.luyKe)}</td>
                      <td className="num">{formatQuantity(r.conLai)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
  const nodes = flattenWbs(wbs.data ?? []);
  const nameOf = (id: string | null) => (id === null ? 'Toàn dự án' : (nodes.find((n) => n.id === id)?.name ?? 'Hạng mục'));
  const reload = () => {
    orders.reload();
    status.reload();
  };
  const [form, setForm] = useState({ hangMucId: '', lyDo: '', dieuKien: '' });

  return (
    <>
      <p className="muted small">Hạng mục có lệnh dừng chưa cho thi công lại thì hiện trạng thái dừng (kể cả hạng mục con). Phần mềm chỉ hiển thị và cảnh báo, không tự chặn nghiệp vụ khác (PL-08, chưa đối chiếu văn bản gốc).</p>

      <h2>Hạng mục đang dừng thi công</h2>
      <Status state={status}>
        {(s) => {
          const stopped = s.hangMuc.filter((h) => h.trangThai === 'DUNG_THI_CONG');
          return stopped.length === 0 && !s.dungToanDuAn ? (
            <p>Không có hạng mục nào đang dừng thi công.</p>
          ) : (
            <ul aria-label="Hạng mục đang dừng">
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
        <details className="card create">
          <summary>Lập lệnh dừng thi công</summary>
          <form className="form-grid" onSubmit={(e) => e.preventDefault()}>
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
            <Field label="Lý do dừng">
              <textarea rows={2} value={form.lyDo} onChange={(e) => setForm({ ...form, lyDo: e.target.value })} />
            </Field>
            <Field label="Điều kiện cho thi công lại (có thể ghi sau)">
              <textarea rows={2} value={form.dieuKien} onChange={(e) => setForm({ ...form, dieuKien: e.target.value })} />
            </Field>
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
        </details>
      )}

      <h2>Các lệnh dừng</h2>
      <Status state={orders}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="muted">Chưa có lệnh dừng thi công nào.</p>
          ) : (
            <ul className="cards" aria-label="Các lệnh dừng">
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
    <li className={`card ${active ? 'card-bad' : ''}`}>
      <strong>{scope}</strong> <Badge code={o.status} /> <span className="muted small">lập ngày {formatDate(o.issuedAt)}</span>
      <p>{o.reason}</p>
      {o.diaryId && (
        <p className="small">
          <a href={href(`nhat-ky/${o.diaryId}`)}>Nhật ký ghi sự việc</a>
        </p>
      )}
      <p>
        <span className="muted">Điều kiện cho thi công lại:</span> {o.resumeConditions ?? <em>chưa ghi — chưa thể cho thi công lại</em>}
      </p>
      {!active && (
        <p>
          <span className="muted">Chứng cứ đã đáp ứng:</span> {o.resumeEvidence} ({formatDate(o.resumedAt)})
        </p>
      )}
      {active && canEdit && (
        <div className="form-grid">
          <Field label="Điều kiện cho thi công lại">
            <textarea rows={2} value={conditions} onChange={(e) => setConditions(e.target.value)} />
          </Field>
          <ActionButton className="secondary" action={() => api.patch(`/lenh-dung/${o.id}`, { dieuKienThiCongLai: conditions.trim() })} onDone={onChanged}>
            Ghi điều kiện
          </ActionButton>
          {o.resumeConditions && (
            <>
              <Field label="Chứng cứ các điều kiện đã đáp ứng">
                <textarea rows={2} value={evidence} onChange={(e) => setEvidence(e.target.value)} />
              </Field>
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
