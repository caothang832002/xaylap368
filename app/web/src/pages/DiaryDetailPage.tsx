// M2-3 (docs/41 mục 5): chi tiết một nhật ký — xem, gửi xác nhận, xác nhận hoặc từ chối, đính chính, in.
// Người lập không tự xác nhận (IAM-02): giao diện ẩn nút, máy chủ vẫn là nơi quyết định. Nhật ký không có đơn giá.
// Bản in: bố cục dựng theo cấu hình của dự án, CHUA-DOI-CHIEU với mẫu nhà nước — không khẳng định là đúng mẫu.
// GD-3 (docs/60 mục 3): đầu trang có trạng thái và ô số liệu; nội dung trong thẻ; bảng, nút, thông báo của bộ thành phần chung.
import { ListChecks, Printer, Send, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, Badge, Status, useLoad, usePermission, Warnings, type Me } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, EmptyState, Kpi, KpiRow, Notice, PageHeader, StatusBadge, Table, TextArea } from '../components/ui';
import { cachedGet } from '../diary/cache';
import { contentFromDiary, flattenWbs, formatChainage, type DiaryDetail, type WbsNode } from '../diary/model';
import { diaryQueue, type DiaryQueue } from '../diary/queue';
import { loadProjectHeader, myPendingRole, optionalPart } from '../external/model';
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
  if (status === 'DE_XUAT') return <StatusBadge tone="cho">AI đề xuất · chưa duyệt</StatusBadge>;
  return <StatusBadge tone="nhap">{status === 'DA_SUA' ? 'AI đề xuất · người lập đã sửa' : 'AI đề xuất · người lập đã chấp nhận'}</StatusBadge>;
}

function dateTime(value: string | null): string {
  if (!value) return '—';
  // Giờ Việt Nam (UTC+7).
  const local = new Date(new Date(value).getTime() + 7 * 3600 * 1000).toISOString();
  return `${formatDate(local)} ${local.slice(11, 16)}`;
}

// M8-8 `external`: tài khoản ngoài của bên giám sát — tên dự án lấy từ danh sách dự án được mời; số hợp đồng, mã BOQ là phần phụ
// (tư vấn giám sát chỉ xem được hợp đồng khi dự án bật cờ) nên máy chủ từ chối thì bỏ trống, không báo lỗi; ẩn mọi thứ của người lập.
export function DiaryDetailPage({ id, queue = diaryQueue, external = false }: { id: string; queue?: DiaryQueue; external?: boolean }) {
  const diary = useLoad(() => api.get<DiaryDetail>(`/nhat-ky/${id}`), [id]);
  return (
    <section>
      <Status state={diary}>{(d) => <Detail d={d} reload={diary.reload} queue={queue} external={external} />}</Status>
    </section>
  );
}

function Detail({ d, reload, queue, external }: { d: DiaryDetail; reload: () => void; queue: DiaryQueue; external: boolean }) {
  const me = useLoad(() => cachedGet<MeInfo & Me>('/toi'), []);
  const project = useLoad(() => loadProjectHeader(d.projectId, external), [d.projectId, external]);
  // Cây hạng mục: mở cho bên giám sát (chỉ đọc) từ M8-8.
  const wbs = useLoad(() => optionalPart(api.get<WbsNode[]>(`/du-an/${d.projectId}/hang-muc`), [] as WbsNode[]), [d.projectId]);
  const contract = useLoad(() => {
    if (!d.contractId) return Promise.resolve(null);
    const load = api.get<{ number: string } | null>(`/hop-dong/${d.contractId}`);
    return external ? optionalPart(load, null) : load;
  }, [d.contractId, external]);
  const boq = useLoad(() => {
    if (!d.contractId) return Promise.resolve({ dong: [] });
    const load = api.get<{ dong: { lineKey: string; code: string | null }[] }>(`/hop-dong/${d.contractId}/boq?ngay=${d.date.slice(0, 10)}`);
    return external ? optionalPart(load, { dong: [] }) : load;
  }, [d.contractId, d.date, external]);
  const files = useLoad(() => api.get<AttachmentRow[]>(`/tep?doiTuong=SiteDiary&doiTuongId=${d.id}`), [d.id]);
  const mayConfirm = usePermission('NHAT_KY_XAC_NHAN', d.projectId);
  // Tài khoản ngoài chỉ xác nhận khi lần gửi này còn chờ ý kiến của đúng vai trò mình (máy chủ trả danh sách còn thiếu).
  const pendingRole = external ? myPendingRole(me.data ?? null, d.projectId, d.conThieuXacNhan) : null;
  const canConfirm = mayConfirm && (!external || pendingRole !== null);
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
      ca: d.shiftCode ?? d.shift,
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
      <div className="ui-khong-in">
        <Breadcrumb items={[{ label: 'Nhật ký thi công', href: href(`du-an/${d.projectId}/nhat-ky`) }, { label: formatDate(d.date) }]} />
      </div>
      <PageHeader title={`Nhật ký thi công ngày ${formatDate(d.date)}`} status={<Badge code={d.status} />} />
      <div className="ui-khong-in">
      <KpiRow>
        <Kpi label="Công việc" value={d.workLines.length} icon={<ListChecks />} />
        <Kpi label="Sự việc" value={d.incidents.length} tone={d.incidents.some((e) => e.severity === 'NANG') ? 'loi' : d.incidents.length > 0 ? 'cho' : 'dat'} icon={<TriangleAlert />} />
        <Kpi label="Lần gửi xác nhận" value={d.round} tone="nhap" icon={<Send />} />
      </KpiRow>
      </div>
      <Card title="Thông tin chung">
      <dl className="ui-thong-tin">
        <dt>Dự án</dt>
        <dd>{project.data ? `${project.data.code} — ${project.data.name}` : '…'}</dd>
        <dt>Hợp đồng</dt>
        <dd>{d.contractId ? (contract.data?.number ?? (contract.loading ? '…' : '—')) : '—'}</dd>
        <dt>Ca</dt>
        <dd>{d.tenCa ?? label(d.shiftCode ?? d.shift)}</dd>
        <dt>Người lập</dt>
        <dd>{d.nguoiLap ?? '—'}</dd>
        <dt>Gửi xác nhận lúc</dt>
        <dd>{dateTime(d.submittedAt)}</dd>
        <dt>Thời tiết</dt>
        <dd>
          Sáng: {d.weatherMorning ?? '—'} · Chiều: {d.weatherAfternoon ?? '—'} · Đêm: {d.weatherNight ?? '—'}
        </dd>
      </dl>
      </Card>

      {d.correctsDiaryId && (
        <Notice passive>
          Đây là <strong>bản đính chính</strong> của <a href={href(`nhat-ky/${d.correctsDiaryId}`)}>nhật ký đã xác nhận trước đó</a>. Lý do: {d.correctionReason}
        </Notice>
      )}
      {(d.dinhChinhBoi ?? []).filter((c) => !external || c.status !== 'NHAP').map((c) => (
        <Notice passive key={c.id} tone="cho">
          Nhật ký này đã có <a href={href(`nhat-ky/${c.id}`)}>bản đính chính</a> <Badge code={c.status} />. Lý do: {c.correctionReason}. Bản này được giữ nguyên để đối chiếu.
        </Notice>
      ))}

      <Warnings checks={d.canhBao} />
      {d.chamCong?.thongBao && (
        <Notice passive tone="cho" title="Lệch với chấm công">
          {d.chamCong.thongBao}
        </Notice>
      )}
      {!external && (d.thieuTruongBatBuoc ?? []).length > 0 && d.status !== 'DA_XAC_NHAN' && (
        <div className="ui-the ui-the-loi" role="note" aria-label="Mục bắt buộc còn thiếu">
          <strong>Còn thiếu mục bắt buộc theo mẫu của dự án (PL-01), chưa gửi xác nhận được:</strong>
          <ul>
            {d.thieuTruongBatBuoc!.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}

      {!external && (d.aiChoDuyet ?? 0) > 0 && (
        <p className="ui-the ui-the-loi" role="note" aria-label="AI đề xuất chờ duyệt">
          Còn {d.aiChoDuyet} dòng có nhãn "AI đề xuất" chưa được người lập chấp nhận hoặc sửa (PL-18), chưa gửi xác nhận được.
        </p>
      )}

      <h2>Công việc trong ngày</h2>
      {d.workLines.length === 0 ? (
        <EmptyState title="Không có dòng công việc." />
      ) : (
        <Table aria-label="Công việc trong ngày">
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
                  <td className="ui-giu-dong">
                    {l.description} <AiTag status={l.aiStatus} />
                  </td>
                  <td className="num">{formatQuantity(l.quantity)}</td>
                  <td>{l.unit ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </Table>
      )}

      {(['NHAN_LUC', 'THIET_BI'] as const).map((kind) => (
        <Card key={kind} title={kind === 'NHAN_LUC' ? 'Nhân lực' : 'Thiết bị'}>
          {resources(kind).length === 0 ? (
            <p className="ui-chu-phu">Không ghi.</p>
          ) : (
            <ul className="ui-ds-gon">
              {resources(kind).map((r) => (
                <li key={r.id}>
                  {r.name}: {formatQuantity(r.quantity)} {r.unit ?? ''} {r.partnerId ? '(thầu phụ)' : ''}
                </li>
              ))}
            </ul>
          )}
        </Card>
      ))}

      <Card title="Vật tư đưa vào sử dụng">
      {d.materials.length === 0 ? (
        <p className="ui-chu-phu">Không ghi.</p>
      ) : (
        <ul className="ui-ds-gon">
          {d.materials.map((m) => (
            <li key={m.id}>
              {m.name}: {formatQuantity(m.quantity)} {m.unit ?? ''} {m.lotNumber ? `· lô ${m.lotNumber}` : ''}
            </li>
          ))}
        </ul>
      )}
      </Card>

      <h2>Sự việc</h2>
      {d.incidents.length === 0 ? (
        <p className="ui-chu-phu">Không có sự việc.</p>
      ) : (
        <ul className="ui-ds-the" aria-label="Sự việc">
          {d.incidents.map((e) => (
            <li key={e.id} className={`ui-the ${e.severity === 'NANG' ? 'ui-the-loi' : ''}`}>
              <strong>{label(e.type)}</strong> · mức {label(e.severity).toLowerCase()} {wbsName(e.wbsNodeId) && `· ${wbsName(e.wbsNodeId)}`}
              <div className="ui-giu-dong">
                {e.description} <AiTag status={e.aiStatus} />
              </div>
              {e.peopleInvolved && <div className="ui-chu-phu ui-chu-nho">Người liên quan: {e.peopleInvolved}</div>}
              {e.type === 'AN_TOAN' && e.severity === 'NANG' && (
                <div className="ui-chu-nho">
                  Sự việc này sinh lệnh dừng thi công (PL-08). {!external && <a href={href(`du-an/${d.projectId}/nhat-ky/lenh-dung`)}>Xem lệnh dừng</a>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Card title="Ghi chú chung">
        <p className="ui-giu-dong">{d.generalNote ?? '—'}</p>
      </Card>

      <Card title="Ảnh, tệp kèm theo">
      <Status state={files}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="ui-chu-phu">Không có ảnh, tệp.</p>
          ) : (
            <ul className="ui-ds-gon" aria-label="Ảnh, tệp kèm theo">
              {rows.map((f) => (
                <li key={f.id}>
                  <Button variant="chu" small onClick={() => void downloadFile(`/tep/${f.id}`, f.fileName)}>
                    {f.fileName}
                  </Button>{' '}
                  <span className="ui-chu-phu ui-chu-nho">
                    {f.capturedAt ? `chụp ${dateTime(f.capturedAt)}` : ''} {f.latitude && f.longitude ? `· tọa độ ${f.latitude}, ${f.longitude}` : ''} · mã băm {f.sha256.slice(0, 12)}…
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </Status>
      </Card>

      <Card title="Xác nhận">
      {d.confirmations.length === 0 ? (
        <p className="ui-chu-phu">Chưa có ý kiến xác nhận.</p>
      ) : (
        <ul className="ui-ds-gon" aria-label="Lịch sử xác nhận">
          {d.confirmations.map((c) => (
            <li key={c.id}>
              Lần gửi {c.round}: {label(c.role)} — <Badge code={c.decision === 'XAC_NHAN' ? 'DA_XAC_NHAN' : 'TU_CHOI'} /> lúc {dateTime(c.at)}
              {c.comment ? ` — ${c.comment}` : ''}
            </li>
          ))}
        </ul>
      )}
      {(d.conThieuXacNhan ?? []).length > 0 && <p>Còn chờ xác nhận của: {d.conThieuXacNhan!.map((r) => label(r).toLowerCase()).join(', ')}.</p>}
      </Card>

      <div className="ui-thanh ui-khong-in" aria-label="Thao tác">
        {editable && !external && (
          <>
            <Button variant="phu" onClick={edit}>
              Sửa nhật ký
            </Button>
            <ActionButton action={() => api.post(`/nhat-ky/${d.id}/gui-xac-nhan`)} onDone={reload}>
              Gửi xác nhận
            </ActionButton>
            {d.status === 'NHAP' && d.round === 0 && (
              <ActionButton variant="phu" confirm="Xóa nháp nhật ký này?" action={() => api.delete(`/nhat-ky/${d.id}`)} onDone={() => goTo(`du-an/${d.projectId}/nhat-ky`)}>
                Xóa nháp
              </ActionButton>
            )}
          </>
        )}
        {isAuthor && !external && d.status === 'DA_XAC_NHAN' && (d.dinhChinhBoi ?? []).length === 0 && (
          <ButtonLink href={href(`nhat-ky/${d.id}/dinh-chinh`)}>Đính chính</ButtonLink>
        )}
        <Button variant="phu" icon={<Printer />} onClick={() => window.print()}>
          In nhật ký
        </Button>
      </div>

      {d.status === 'CHO_XAC_NHAN' && isAuthor && <p className="ui-chu-phu ui-khong-in">Bạn là người lập nên không tự xác nhận nhật ký này.</p>}
      {external && d.status === 'CHO_XAC_NHAN' && me.data && mayConfirm && pendingRole === null && (
        <p className="ui-chu-phu ui-khong-in">Lần gửi này không còn chờ ý kiến của bạn (đã có ý kiến, hoặc dự án không yêu cầu vai trò của bạn xác nhận).</p>
      )}
      {d.status === 'CHO_XAC_NHAN' && !isAuthor && canConfirm && me.data && (
        <div className="ui-the ui-khong-in" role="group" aria-label="Xác nhận nhật ký">
          {pendingRole && <p>Bạn xác nhận với tư cách <strong>{label(pendingRole).toLowerCase()}</strong>.</p>}
          <TextArea label="Ý kiến (bắt buộc khi từ chối)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="ui-thanh">
            <ActionButton action={() => api.post(`/nhat-ky/${d.id}/xac-nhan`, { yKien: comment.trim() || null })} onDone={reload}>
              Xác nhận
            </ActionButton>
            <ActionButton
              variant="phu"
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

      <p className="ui-chu-phu ui-chu-nho ui-chi-in">Bản in từ phần mềm quản trị Xây lắp 368. Bố cục theo cấu hình của dự án, chưa đối chiếu với mẫu nhà nước (CHUA-DOI-CHIEU).</p>
    </>
  );
}
