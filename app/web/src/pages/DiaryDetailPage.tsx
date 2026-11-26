// M2-3 (docs/41 mục 5): chi tiết một nhật ký — xem, gửi xác nhận, xác nhận hoặc từ chối, đính chính, in.
// Người lập không tự xác nhận (IAM-02): giao diện ẩn nút, máy chủ vẫn là nơi quyết định. Nhật ký không có đơn giá.
// Bản in: bố cục dựng theo cấu hình của dự án, CHUA-DOI-CHIEU với mẫu nhà nước — không khẳng định là đúng mẫu.
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, Badge, Field, Status, useLoad, usePermission, Warnings } from '../components/common';
import { cachedGet } from '../diary/cache';
import { contentFromDiary, flattenWbs, formatChainage, type DiaryDetail, type WbsNode } from '../diary/model';
import { diaryQueue, type DiaryQueue } from '../diary/queue';
import { formatDate, formatQuantity, label } from '../format';
import { href } from '../router';
import { goTo } from './CreateForms';
import type { MeInfo } from './DiaryEditPage';

interface AttachmentRow {
  id: string;
  fileName: string;
  size: number;
  sha256: string;
  capturedAt: string | null;
  latitude: string | null;
  longitude: string | null;
}

/** Nhãn nguồn gốc của dòng do AI đề xuất (PL-18). */
function AiTag({ status }: { status: string | null | undefined }) {
  if (!status) return null;
  if (status === 'DE_XUAT') return <span className="badge badge-warn">AI đề xuất · chưa duyệt</span>;
  return <span className="badge badge-muted">{status === 'DA_SUA' ? 'AI đề xuất · người lập đã sửa' : 'AI đề xuất · người lập đã chấp nhận'}</span>;
}

function dateTime(value: string | null): string {
  if (!value) return '—';
  // Giờ Việt Nam (UTC+7).
  const local = new Date(new Date(value).getTime() + 7 * 3600 * 1000).toISOString();
  return `${formatDate(local)} ${local.slice(11, 16)}`;
}

export function DiaryDetailPage({ id, queue = diaryQueue }: { id: string; queue?: DiaryQueue }) {
  const diary = useLoad(() => api.get<DiaryDetail>(`/nhat-ky/${id}`), [id]);
  return (
    <section className="diary-detail">
      <Status state={diary}>{(d) => <Detail d={d} reload={diary.reload} queue={queue} />}</Status>
    </section>
  );
}

function Detail({ d, reload, queue }: { d: DiaryDetail; reload: () => void; queue: DiaryQueue }) {
  const me = useLoad(() => cachedGet<MeInfo>('/toi'), []);
  const project = useLoad(() => api.get<{ code: string; name: string }>(`/du-an/${d.projectId}`), [d.projectId]);
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${d.projectId}/hang-muc`), [d.projectId]);
  const contract = useLoad(() => (d.contractId ? api.get<{ number: string }>(`/hop-dong/${d.contractId}`) : Promise.resolve(null)), [d.contractId]);
  const boq = useLoad(
    () => (d.contractId ? api.get<{ dong: { lineKey: string; code: string | null }[] }>(`/hop-dong/${d.contractId}/boq?ngay=${d.date.slice(0, 10)}`) : Promise.resolve({ dong: [] })),
    [d.contractId, d.date],
  );
  const files = useLoad(() => api.get<AttachmentRow[]>(`/tep?doiTuong=SiteDiary&doiTuongId=${d.id}`), [d.id]);
  const canConfirm = usePermission('NHAT_KY_XAC_NHAN', d.projectId);
  const [comment, setComment] = useState('');

  const isAuthor = me.data?.id === d.authorId;
  const editable = isAuthor && (d.status === 'NHAP' || d.status === 'TU_CHOI');
  const nodes = flattenWbs(wbs.data ?? []);
  const wbsName = (nodeId: string | null) => (nodeId ? (nodes.find((n) => n.id === nodeId)?.name ?? '') : '');
  const boqCode = (key: string | null) => (key ? (boq.data?.dong.find((l) => l.lineKey === key)?.code ?? '') : '');
  const position = (l: DiaryDetail['workLines'][number]) =>
    [wbsName(l.wbsNodeId), l.location, l.chainageFromM !== null ? [formatChainage(l.chainageFromM), l.chainageToM !== null ? formatChainage(l.chainageToM) : ''].filter(Boolean).join(' – ') : ''].filter(Boolean).join(' · ') || '—';
  const resources = (kind: string) => d.resources.filter((r) => r.kind === kind);

  /** Sửa nháp trên máy chủ: chép về máy thành nháp cùng khóa đồng bộ rồi mở form. */
  const edit = () => {
    if (!me.data) return;
    queue.save({
      khoaDongBo: d.syncKey,
      nguoiLapId: me.data.id,
      duAnId: d.projectId,
      ngay: d.date.slice(0, 10),
      ca: d.shift,
      noiDung: contentFromDiary(d),
      trangThai: 'TRONG_MAY',
      guiXacNhan: false,
      nhatKyId: d.id,
      daGhiNoiDung: false,
      nhatKyTrungId: null,
      loi: null,
      anh: [],
      capNhatLuc: new Date().toISOString(),
    });
    goTo(`du-an/${d.projectId}/nhat-ky/lap/${d.syncKey}`);
  };

  return (
    <>
      <p className="crumbs no-print">
        <a href={href(`du-an/${d.projectId}/nhat-ky`)}>Nhật ký thi công</a> / {formatDate(d.date)}
      </p>
      <h1>
        Nhật ký thi công ngày {formatDate(d.date)} <Badge code={d.status} />
      </h1>
      <dl className="facts">
        <dt>Dự án</dt>
        <dd>{project.data ? `${project.data.code} — ${project.data.name}` : '…'}</dd>
        <dt>Hợp đồng</dt>
        <dd>{d.contractId ? (contract.data?.number ?? '…') : '—'}</dd>
        <dt>Ca</dt>
        <dd>{label(d.shift)}</dd>
        <dt>Người lập</dt>
        <dd>{d.nguoiLap ?? '—'}</dd>
        <dt>Gửi xác nhận lúc</dt>
        <dd>{dateTime(d.submittedAt)}</dd>
        <dt>Thời tiết</dt>
        <dd>
          Sáng: {d.weatherMorning ?? '—'} · Chiều: {d.weatherAfternoon ?? '—'} · Đêm: {d.weatherNight ?? '—'}
        </dd>
      </dl>

      {d.correctsDiaryId && (
        <p className="card">
          Đây là <strong>bản đính chính</strong> của <a href={href(`nhat-ky/${d.correctsDiaryId}`)}>nhật ký đã xác nhận trước đó</a>. Lý do: {d.correctionReason}
        </p>
      )}
      {(d.dinhChinhBoi ?? []).map((c) => (
        <p key={c.id} className="card card-bad">
          Nhật ký này đã có <a href={href(`nhat-ky/${c.id}`)}>bản đính chính</a> <Badge code={c.status} />. Lý do: {c.correctionReason}. Bản này được giữ nguyên để đối chiếu.
        </p>
      ))}

      <Warnings checks={d.canhBao} />
      {(d.thieuTruongBatBuoc ?? []).length > 0 && d.status !== 'DA_XAC_NHAN' && (
        <div className="card card-bad" role="note" aria-label="Mục bắt buộc còn thiếu">
          <strong>Còn thiếu mục bắt buộc theo mẫu của dự án (PL-01), chưa gửi xác nhận được:</strong>
          <ul>
            {d.thieuTruongBatBuoc!.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}

      {(d.aiChoDuyet ?? 0) > 0 && (
        <p className="card card-bad" role="note" aria-label="AI đề xuất chờ duyệt">
          Còn {d.aiChoDuyet} dòng có nhãn "AI đề xuất" chưa được người lập chấp nhận hoặc sửa (PL-18), chưa gửi xác nhận được.
        </p>
      )}

      <h2>Công việc trong ngày</h2>
      {d.workLines.length === 0 ? (
        <p className="muted">Không có dòng công việc.</p>
      ) : (
        <div className="table-wrap">
          <table aria-label="Công việc trong ngày">
            <thead>
              <tr>
                <th>Mã BOQ</th>
                <th>Vị trí</th>
                <th>Nội dung</th>
                <th className="num">Khối lượng</th>
                <th>Đơn vị</th>
              </tr>
            </thead>
            <tbody>
              {d.workLines.map((l) => (
                <tr key={l.id}>
                  <td>{boqCode(l.boqLineKey) || '—'}</td>
                  <td>{position(l)}</td>
                  <td className="pre">
                    {l.description} <AiTag status={l.aiStatus} />
                  </td>
                  <td className="num">{formatQuantity(l.quantity)}</td>
                  <td>{l.unit ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(['NHAN_LUC', 'THIET_BI'] as const).map((kind) => (
        <div key={kind}>
          <h2>{kind === 'NHAN_LUC' ? 'Nhân lực' : 'Thiết bị'}</h2>
          {resources(kind).length === 0 ? (
            <p className="muted">Không ghi.</p>
          ) : (
            <ul>
              {resources(kind).map((r) => (
                <li key={r.id}>
                  {r.name}: {formatQuantity(r.quantity)} {r.unit ?? ''} {r.partnerId ? '(thầu phụ)' : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}

      <h2>Vật tư đưa vào sử dụng</h2>
      {d.materials.length === 0 ? (
        <p className="muted">Không ghi.</p>
      ) : (
        <ul>
          {d.materials.map((m) => (
            <li key={m.id}>
              {m.name}: {formatQuantity(m.quantity)} {m.unit ?? ''} {m.lotNumber ? `· lô ${m.lotNumber}` : ''}
            </li>
          ))}
        </ul>
      )}

      <h2>Sự việc</h2>
      {d.incidents.length === 0 ? (
        <p className="muted">Không có sự việc.</p>
      ) : (
        <ul className="cards" aria-label="Sự việc">
          {d.incidents.map((e) => (
            <li key={e.id} className={`card ${e.severity === 'NANG' ? 'card-bad' : ''}`}>
              <strong>{label(e.type)}</strong> · mức {label(e.severity).toLowerCase()} {wbsName(e.wbsNodeId) && `· ${wbsName(e.wbsNodeId)}`}
              <div className="pre">
                {e.description} <AiTag status={e.aiStatus} />
              </div>
              {e.peopleInvolved && <div className="muted small">Người liên quan: {e.peopleInvolved}</div>}
              {e.type === 'AN_TOAN' && e.severity === 'NANG' && (
                <div className="small">
                  Sự việc này sinh lệnh dừng thi công (PL-08). <a href={href(`du-an/${d.projectId}/nhat-ky/lenh-dung`)}>Xem lệnh dừng</a>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <h2>Ghi chú chung</h2>
      <p className="pre">{d.generalNote ?? '—'}</p>

      <h2>Ảnh, tệp kèm theo</h2>
      <Status state={files}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="muted">Không có ảnh, tệp.</p>
          ) : (
            <ul aria-label="Ảnh, tệp kèm theo">
              {rows.map((f) => (
                <li key={f.id}>
                  <button type="button" className="link" onClick={() => void downloadFile(`/tep/${f.id}`, f.fileName)}>
                    {f.fileName}
                  </button>{' '}
                  <span className="muted small">
                    {f.capturedAt ? `chụp ${dateTime(f.capturedAt)}` : ''} {f.latitude && f.longitude ? `· tọa độ ${f.latitude}, ${f.longitude}` : ''} · mã băm {f.sha256.slice(0, 12)}…
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </Status>

      <h2>Xác nhận</h2>
      {d.confirmations.length === 0 ? (
        <p className="muted">Chưa có ý kiến xác nhận.</p>
      ) : (
        <ul aria-label="Lịch sử xác nhận">
          {d.confirmations.map((c) => (
            <li key={c.id}>
              Lần gửi {c.round}: {label(c.role)} — <Badge code={c.decision === 'XAC_NHAN' ? 'DA_XAC_NHAN' : 'TU_CHOI'} /> lúc {dateTime(c.at)}
              {c.comment ? ` — ${c.comment}` : ''}
            </li>
          ))}
        </ul>
      )}
      {(d.conThieuXacNhan ?? []).length > 0 && <p>Còn chờ xác nhận của: {d.conThieuXacNhan!.map((r) => label(r).toLowerCase()).join(', ')}.</p>}

      <div className="toolbar no-print" aria-label="Thao tác">
        {editable && (
          <>
            <button type="button" className="secondary" onClick={edit}>
              Sửa nhật ký
            </button>
            <ActionButton action={() => api.post(`/nhat-ky/${d.id}/gui-xac-nhan`)} onDone={reload}>
              Gửi xác nhận
            </ActionButton>
            {d.status === 'NHAP' && d.round === 0 && (
              <ActionButton className="secondary" confirm="Xóa nháp nhật ký này?" action={() => api.delete(`/nhat-ky/${d.id}`)} onDone={() => goTo(`du-an/${d.projectId}/nhat-ky`)}>
                Xóa nháp
              </ActionButton>
            )}
          </>
        )}
        {isAuthor && d.status === 'DA_XAC_NHAN' && (d.dinhChinhBoi ?? []).length === 0 && (
          <a className="button" href={href(`nhat-ky/${d.id}/dinh-chinh`)}>
            Đính chính
          </a>
        )}
        <button type="button" className="secondary" onClick={() => window.print()}>
          In nhật ký
        </button>
      </div>

      {d.status === 'CHO_XAC_NHAN' && isAuthor && <p className="muted no-print">Bạn là người lập nên không tự xác nhận nhật ký này.</p>}
      {d.status === 'CHO_XAC_NHAN' && !isAuthor && canConfirm && me.data && (
        <div className="card no-print" role="group" aria-label="Xác nhận nhật ký">
          <Field label="Ý kiến (bắt buộc khi từ chối)">
            <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          <div className="toolbar">
            <ActionButton action={() => api.post(`/nhat-ky/${d.id}/xac-nhan`, { yKien: comment.trim() || null })} onDone={reload}>
              Xác nhận
            </ActionButton>
            <ActionButton
              className="secondary"
              action={async () => {
                if (!comment.trim()) throw new Error('Từ chối thì cần ghi ý kiến để người lập sửa.');
                return api.post(`/nhat-ky/${d.id}/tu-choi`, { yKien: comment.trim() });
              }}
              onDone={reload}
            >
              Từ chối
            </ActionButton>
          </div>
        </div>
      )}

      <p className="muted small print-only">Bản in từ phần mềm quản trị Xây lắp 368. Bố cục theo cấu hình của dự án, chưa đối chiếu với mẫu nhà nước (CHUA-DOI-CHIEU).</p>
    </>
  );
}
