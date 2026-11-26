// M3-3 (docs/42 mục 5): chi tiết biên bản nghiệm thu — xem, trình ký, màn ký, trả lại, hủy, phiên bản mới, nghiệm thu lại, in.
// PL-15: biên bản chỉ thành "đã ký" khi đủ thành phần ký bắt buộc (máy chủ quyết định; ở đây chỉ hiện còn thiếu ai).
// PL-16: phần mềm chỉ ghi nhận hình thức ký và tệp, không khẳng định giá trị pháp lý.
// Bản in: bố cục theo cấu hình (acceptance/model.ts), CHUA-DOI-CHIEU với mẫu nhà nước — không khẳng định là đúng mẫu.
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { dateTimeVietnam, DEFAULT_PRINT_TEMPLATE, OUTSIDE_FORMS, TYPE_LABELS, type AcceptanceRecord, type AcceptanceSetting, type PrintSection, type PrintTemplate } from '../acceptance/model';
import { ActionButton, Badge, Field, Status, useLoad, usePermission, Warnings } from '../components/common';
import { flattenWbs, todayVietnam, type WbsNode } from '../diary/model';
import { formatDate, formatQuantity, label } from '../format';
import { href } from '../router';
import { goTo } from './CreateForms';

interface AttachmentRow {
  id: string;
  fileName: string;
  size: number;
  sha256: string;
}

export function AcceptanceDetailPage({ id, template = DEFAULT_PRINT_TEMPLATE }: { id: string; template?: PrintTemplate }) {
  const record = useLoad(() => api.get<AcceptanceRecord>(`/nghiem-thu/bien-ban/${id}`), [id]);
  return (
    <section className="acceptance-detail">
      <Status state={record}>{(r) => <Detail r={r} reload={record.reload} template={template} />}</Status>
    </section>
  );
}

function Detail({ r, reload, template }: { r: AcceptanceRecord; reload: () => void; template: PrintTemplate }) {
  const me = useLoad(() => api.get<{ id: string }>('/toi'), []);
  const project = useLoad(() => api.get<{ code: string; name: string }>(`/du-an/${r.projectId}`), [r.projectId]);
  const contract = useLoad(() => api.get<{ number: string }>(`/hop-dong/${r.contractId}`), [r.contractId]);
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${r.projectId}/hang-muc`), [r.projectId]);
  const files = useLoad(() => api.get<AttachmentRow[]>(`/tep?doiTuong=AcceptanceRecord&doiTuongId=${r.id}`), [r.id]);
  const canWrite = usePermission('NGHIEM_THU_LAP', r.projectId);
  const isAuthor = me.data?.id === r.authorId;
  const wbsName = flattenWbs(wbs.data ?? []).find((n) => n.id === r.wbsNodeId)?.name;
  const current = r.signatures.filter((s) => s.round === r.round && s.decision === 'KY');
  const lastReturn = r.status === 'NHAP' ? [...r.signatures].reverse().find((s) => s.decision === 'TRA_LAI') : undefined;

  const sections: Record<PrintSection, () => React.ReactNode> = {
    THONG_TIN: () => (
      <dl className="facts" key="THONG_TIN">
        <dt>Dự án</dt>
        <dd>{project.data ? `${project.data.code} — ${project.data.name}` : '…'}</dd>
        <dt>Hợp đồng</dt>
        <dd>{contract.data?.number ?? '…'}</dd>
        <dt>Loại</dt>
        <dd>{TYPE_LABELS[r.type] ?? r.type}</dd>
        <dt>Ngày nghiệm thu</dt>
        <dd>{formatDate(r.date)}</dd>
        <dt>Đối tượng</dt>
        <dd>{[wbsName, r.location].filter(Boolean).join(' · ') || '—'}</dd>
        <dt>Người lập</dt>
        <dd>{r.nguoiLap ?? '—'}</dd>
      </dl>
    ),
    CAN_CU: () => (
      <div key="CAN_CU">
        <h2>Căn cứ nghiệm thu</h2>
        <dl className="facts">
          <dt>Bản vẽ</dt>
          <dd>{r.basisDrawings ?? '—'}</dd>
          <dt>Tiêu chuẩn, quy chuẩn</dt>
          <dd>{r.basisStandards ?? '—'}</dd>
          <dt>Kết quả thí nghiệm</dt>
          <dd>{r.basisTests ?? '—'}</dd>
          <dt>Chứng chỉ vật liệu</dt>
          <dd>{r.basisMaterialCerts ?? '—'}</dd>
          <dt>Nhật ký liên quan</dt>
          <dd>
            {r.diaryIds.length === 0
              ? '—'
              : r.diaryIds.map((d, i) => (
                  <span key={d}>
                    {i > 0 && ', '}
                    <a href={href(`nhat-ky/${d}`)}>nhật ký {i + 1}</a>
                  </span>
                ))}
          </dd>
          {r.internalRecordId && (
            <>
              <dt>Nghiệm thu nội bộ</dt>
              <dd>
                <a href={href(`nghiem-thu/${r.internalRecordId}`)}>biên bản nội bộ làm căn cứ</a>
              </dd>
            </>
          )}
        </dl>
      </div>
    ),
    KHOI_LUONG: () => (
      <div key="KHOI_LUONG">
        <h2>Khối lượng nghiệm thu đợt này</h2>
        {r.lines.length === 0 ? (
          <p className="muted">Không có dòng khối lượng.</p>
        ) : (
          <div className="table-wrap">
            <table aria-label="Khối lượng nghiệm thu">
              <thead>
                <tr>
                  <th>Mã hiệu</th>
                  <th>Nội dung</th>
                  <th>Đơn vị</th>
                  <th className="num">Hợp đồng</th>
                  <th className="num">Đợt này</th>
                  {template.cotLuyKe && <th className="num">Lũy kế nghiệm thu</th>}
                  <th>Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {r.lines.map((l) => (
                  <tr key={l.id} className={l.vuotNhatKy || l.choPhatSinh ? 'row-bad' : undefined}>
                    <td>{l.maHieu ?? '—'}</td>
                    <td>
                      {l.noiDung ?? '(dòng không có trong phiên bản hợp đồng tại ngày nghiệm thu)'}
                      {l.vuotNhatKy && <span className="badge badge-warn no-print">Vượt nhật ký</span>}
                      {l.choPhatSinh && <span className="badge badge-warn no-print">Chờ phát sinh</span>}
                    </td>
                    <td>{l.donVi ?? '—'}</td>
                    <td className="num">{formatQuantity(l.khoiLuongHopDong)}</td>
                    <td className="num">{formatQuantity(l.quantity)}</td>
                    {template.cotLuyKe && <td className="num">{formatQuantity(l.luyKeNghiemThu)}</td>}
                    <td>{l.note ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    ),
    KET_LUAN: () => (
      <div key="KET_LUAN">
        <h2>Kết luận</h2>
        <p>{r.conclusion ? <Badge code={r.conclusion} /> : <span className="muted">Chưa kết luận.</span>}</p>
        {r.defects && (
          <p>
            <strong>Tồn tại cần sửa:</strong> {r.defects}
            {r.defectsDueDate ? ` — hạn ${formatDate(r.defectsDueDate)}` : ''}
          </p>
        )}
      </div>
    ),
    CHU_KY: () => (
      <div key="CHU_KY">
        <h2>Thành phần ký</h2>
        <ul className="cards" aria-label="Thành phần ký">
          {r.vaiTroKyBatBuoc.map((role) => {
            const s = current.find((x) => x.role === role);
            return (
              <li key={role} className="card">
                <strong>{label(role)}</strong>:{' '}
                {s ? (
                  <>
                    {s.signerName} — {label(s.form)} lúc {dateTimeVietnam(s.at)}
                    {s.onBehalf && <span className="muted small"> (ghi nhận theo tệp đính kèm)</span>}
                    {s.comment ? ` — ${s.comment}` : ''}
                  </>
                ) : (
                  <span className="muted">{r.status === 'CHO_KY' ? 'chưa ký' : '—'}</span>
                )}
              </li>
            );
          })}
        </ul>
        <p className="muted small">{r.ghiChuPhapLy}</p>
      </div>
    ),
  };

  return (
    <>
      <p className="crumbs no-print">
        <a href={href(`du-an/${r.projectId}/nghiem-thu`)}>Nghiệm thu</a> / {r.number}
      </p>
      {template.quocHieu && (
        <p className="print-only" style={{ textAlign: 'center' }}>
          <strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong>
          <br />
          Độc lập - Tự do - Hạnh phúc
        </p>
      )}
      <p className="print-only" style={{ textAlign: 'center' }}>
        <strong>{template.tieuDe[r.type] ?? 'BIÊN BẢN NGHIỆM THU'}</strong>
        <br />
        Số: {r.number}
        {r.version > 1 ? ` (phiên bản ${r.version})` : ''}
      </p>
      <h1 className="no-print">
        Biên bản nghiệm thu {r.number}
        {r.version > 1 ? ` · phiên bản ${r.version}` : ''} <Badge code={r.status} />
      </h1>

      <div className="no-print">
        {r.previousVersionId && (
          <p className="card">
            Đây là <strong>phiên bản {r.version}</strong>, sửa từ <a href={href(`nghiem-thu/${r.previousVersionId}`)}>bản đã ký trước đó</a>. Lý do: {r.revisionReason}
          </p>
        )}
        {r.reacceptsId && (
          <p className="card">
            Đây là biên bản <strong>nghiệm thu lại</strong> của <a href={href(`nghiem-thu/${r.reacceptsId}`)}>biên bản không đạt</a>.
          </p>
        )}
        {r.biThayTheBoiId && (
          <p className="card">
            <Badge code="CANH_BAO" /> Biên bản này đã được <a href={href(`nghiem-thu/${r.biThayTheBoiId}`)}>phiên bản mới đã ký</a> thay thế. Bản này được giữ nguyên làm chứng cứ và không còn tính vào lũy kế.
          </p>
        )}
        {r.phienBanMoi
          .filter((v) => v.id !== r.biThayTheBoiId)
          .map((v) => (
            <p className="card" key={v.id}>
              Đang có <a href={href(`nghiem-thu/${v.id}`)}>phiên bản {v.version}</a> ({label(v.status).toLowerCase()}). Bản này vẫn có hiệu lực cho đến khi phiên bản mới được ký.
            </p>
          ))}
        {r.nghiemThuLai.map((n) => (
          <p className="card" key={n.id}>
            Đã lập biên bản nghiệm thu lại: <a href={href(`nghiem-thu/${n.id}`)}>{n.number}</a> ({label(n.status).toLowerCase()}
            {n.conclusion ? `, ${label(n.conclusion).toLowerCase()}` : ''}).
          </p>
        ))}
        {r.status === 'HUY' && <p className="card">Biên bản đã hủy. Lý do: {r.cancelReason ?? '—'}</p>}
        {lastReturn && (
          <p className="card">
            <Badge code="CANH_BAO" /> {label(lastReturn.role)} đã trả lại lúc {dateTimeVietnam(lastReturn.at)}: {lastReturn.comment}
          </p>
        )}
        {r.status === 'DA_KY' && (
          <p className="card" role="status">
            {r.tinhVaoLuyKe ? 'Khối lượng của biên bản này được tính vào lũy kế nghiệm thu.' : 'Khối lượng của biên bản này KHÔNG tính vào lũy kế nghiệm thu (không đạt, nội bộ, hoặc đã có phiên bản mới thay thế).'}{' '}
            {r.banDaKyNguyenVen === true && `Bản đã ký còn nguyên vẹn (mã băm ${r.signedHash?.slice(0, 12)}…).`}
            {r.banDaKyNguyenVen === false && <strong className="error">Cảnh báo: dữ liệu bản đã ký không khớp mã băm lúc ký.</strong>}
          </p>
        )}
        <Warnings checks={r.canhBao} />
      </div>

      {template.cacPhan.map((part) => sections[part]())}

      <div className="no-print">
        <h2>Tệp đính kèm</h2>
        <Status state={files}>
          {(list) =>
            list.length === 0 ? (
              <p className="muted">Chưa có tệp.</p>
            ) : (
              <ul aria-label="Tệp đính kèm">
                {list.map((f) => (
                  <li key={f.id}>
                    <button type="button" className="link" onClick={() => void downloadFile(`/tep/${f.id}`, f.fileName)}>
                      {f.fileName}
                    </button>{' '}
                    <span className="muted small">mã băm {f.sha256.slice(0, 12)}…</span>
                  </li>
                ))}
              </ul>
            )
          }
        </Status>

        {r.signatures.length > 0 && (
          <>
            <h2>Lịch sử ký</h2>
            <ul aria-label="Lịch sử ký">
              {r.signatures.map((s) => (
                <li key={s.id}>
                  Lần trình {s.round}: {label(s.role)} — {s.decision === 'KY' ? `ký (${label(s.form).toLowerCase()})` : 'trả lại'} lúc {dateTimeVietnam(s.at)} — {s.signerName}
                  {s.comment ? ` — ${s.comment}` : ''}
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="toolbar" aria-label="Thao tác">
          {isAuthor && r.status === 'NHAP' && (
            <>
              <a className="button secondary" href={href(`nghiem-thu/${r.id}/sua`)}>
                Sửa biên bản
              </a>
              <ActionButton action={() => api.post(`/nghiem-thu/bien-ban/${r.id}/trinh-ky`)} onDone={reload}>
                Trình ký
              </ActionButton>
              {r.round === 0 && (
                <ActionButton className="secondary" confirm="Xóa nháp biên bản này?" action={() => api.delete(`/nghiem-thu/bien-ban/${r.id}`)} onDone={() => goTo(`du-an/${r.projectId}/nghiem-thu`)}>
                  Xóa nháp
                </ActionButton>
              )}
            </>
          )}
          {isAuthor && (r.status === 'CHO_KY' || (r.status === 'NHAP' && r.round > 0)) && (
            <ActionButton
              className="secondary"
              action={async () => {
                const lyDo = window.prompt('Lý do hủy biên bản:');
                if (!lyDo?.trim()) throw new Error('Cần ghi lý do hủy.');
                return api.post(`/nghiem-thu/bien-ban/${r.id}/huy`, { lyDo: lyDo.trim() });
              }}
              onDone={reload}
            >
              Hủy biên bản
            </ActionButton>
          )}
          <button type="button" className="secondary" onClick={() => window.print()}>
            In biên bản
          </button>
        </div>

        {r.status === 'CHO_KY' && r.conThieuChuKy.length > 0 && <p>Còn thiếu chữ ký của: {r.conThieuChuKy.map((x) => label(x).toLowerCase()).join(', ')}. Đủ các vai trò này biên bản mới thành "đã ký".</p>}
        {r.status === 'CHO_KY' && isAuthor && <p className="muted">Bạn là người lập nên không ký biên bản này, kể cả ghi nhận chữ ký thay vai trò khác.</p>}
        {r.status === 'CHO_KY' && me.data && !isAuthor && <SignPanel r={r} reload={() => (reload(), files.reload())} />}

        {r.status === 'DA_KY' && canWrite && !r.biThayTheBoiId && r.phienBanMoi.length === 0 && <NewVersionForm r={r} />}
        {r.status === 'DA_KY' && canWrite && r.conclusion === 'KHONG_DAT' && !r.biThayTheBoiId && r.nghiemThuLai.length === 0 && <ReacceptForm r={r} />}
      </div>

      <p className="muted small print-only">Bản in từ phần mềm quản trị Xây lắp 368. Bố cục theo cấu hình, chưa đối chiếu với mẫu nhà nước ({template.trangThaiDoiChieu}).</p>
    </>
  );
}

// ---------------------------------------------------------------- Màn ký

function SignPanel({ r, reload }: { r: AcceptanceRecord; reload: () => void }) {
  const setting = useLoad(() => api.get<AcceptanceSetting>(`/du-an/${r.projectId}/nghiem-thu/cau-hinh`), [r.projectId]);
  const canSign = usePermission('NGHIEM_THU_KY', r.projectId);
  const canRecordOutside = usePermission('NGHIEM_THU_GHI_NHAN_KY_NGOAI', r.projectId);
  const [comment, setComment] = useState('');
  const hasAccount = (role: string) => setting.data?.vaiTroCoThe.find((v) => v.ma === role)?.coTaiKhoan ?? false;
  const ownMissing = r.conThieuChuKy.filter(hasAccount);
  const outsideMissing = r.conThieuChuKy.filter((role) => !hasAccount(role));
  if (!canSign && !canRecordOutside) return null;
  if (!setting.data) return <p className="muted">Đang tải cấu hình ký…</p>;
  return (
    <div className="card" role="group" aria-label="Ký biên bản">
      {canSign && ownMissing.length > 0 && (
        <>
          <Field label="Ý kiến (bắt buộc khi trả lại)">
            <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          <div className="toolbar">
            <ActionButton action={() => api.post(`/nghiem-thu/bien-ban/${r.id}/ky`, { hinhThuc: 'DUYET_NOI_BO', yKien: comment.trim() || null })} onDone={reload}>
              Duyệt nội bộ và ký
            </ActionButton>
            <ActionButton
              className="secondary"
              action={async () => {
                if (!comment.trim()) throw new Error('Trả lại thì cần ghi ý kiến để người lập sửa.');
                return api.post(`/nghiem-thu/bien-ban/${r.id}/tra-lai`, { yKien: comment.trim() });
              }}
              onDone={reload}
            >
              Trả lại
            </ActionButton>
          </div>
          <p className="muted small">"Duyệt nội bộ" là xác nhận trong phần mềm của nhà thầu, không phải chữ ký điện tử có giá trị pháp lý.</p>
        </>
      )}
      {canRecordOutside && outsideMissing.map((role) => <OutsideSignForm key={role} r={r} role={role} reload={reload} />)}
    </div>
  );
}

/** Ghi nhận chữ ký của bên ngoài (chưa có tài khoản): bắt buộc họ tên người ký và tệp bản quét hoặc bản ký điện tử. */
function OutsideSignForm({ r, role, reload }: { r: AcceptanceRecord; role: string; reload: () => void }) {
  const [form, setForm] = useState<string>(OUTSIDE_FORMS[0]);
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [comment, setComment] = useState('');
  const who = label(role).toLowerCase();
  return (
    <fieldset aria-label={`Ghi nhận chữ ký của ${who}`}>
      <legend>Ghi nhận chữ ký của {who}</legend>
      <div className="toolbar">
        <Field label={`Hình thức ký (${who})`}>
          <select value={form} onChange={(e) => setForm(e.target.value)}>
            {OUTSIDE_FORMS.map((x) => (
              <option key={x} value={x}>
                {label(x)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Họ tên người ký (${who})`}>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={`Tệp biên bản đã ký (${who})`}>
          <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
        <Field label={`Ý kiến của ${who}`}>
          <input value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
      </div>
      <ActionButton
        action={async () => {
          if (!name.trim()) throw new Error('Cần ghi họ tên người ký.');
          if (!file) throw new Error('Cần đính kèm tệp biên bản đã ký (bản quét hoặc bản ký điện tử).');
          const data = new FormData();
          data.append('tep', file);
          data.append('doiTuong', 'AcceptanceRecord');
          data.append('doiTuongId', r.id);
          const uploaded = await api.upload<{ id: string }>('/tep', data);
          return api.post(`/nghiem-thu/bien-ban/${r.id}/ky`, { vaiTro: role, hinhThuc: form, nguoiKy: name.trim(), tepDinhKemId: uploaded.id, yKien: comment.trim() || null });
        }}
        onDone={reload}
      >
        Ghi nhận chữ ký của {who}
      </ActionButton>
    </fieldset>
  );
}

// ---------------------------------------------------------------- Phiên bản mới, nghiệm thu lại

function NewVersionForm({ r }: { r: AcceptanceRecord }) {
  const [reason, setReason] = useState('');
  return (
    <div className="card" role="group" aria-label="Lập phiên bản mới">
      <p>Biên bản đã ký không sửa đè. Muốn sửa thì lập phiên bản mới: bản này được giữ nguyên, phiên bản mới phải ký lại.</p>
      <Field label="Lý do sửa">
        <input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <ActionButton
        className="secondary"
        action={async () => {
          if (!reason.trim()) throw new Error('Cần ghi lý do sửa.');
          return api.post<{ id: string }>(`/nghiem-thu/bien-ban/${r.id}/phien-ban-moi`, { lyDo: reason.trim() });
        }}
        onDone={(created) => goTo(`nghiem-thu/${(created as { id: string }).id}/sua`)}
      >
        Lập phiên bản mới
      </ActionButton>
    </div>
  );
}

function ReacceptForm({ r }: { r: AcceptanceRecord }) {
  const [number, setNumber] = useState('');
  const [date, setDate] = useState(todayVietnam);
  return (
    <div className="card" role="group" aria-label="Nghiệm thu lại">
      <p>Biên bản này kết luận không đạt. Sau khi sửa xong tồn tại, lập biên bản nghiệm thu lại (chép sẵn đối tượng và khối lượng).</p>
      <div className="toolbar">
        <Field label="Số biên bản nghiệm thu lại">
          <input value={number} onChange={(e) => setNumber(e.target.value)} />
        </Field>
        <Field label="Ngày nghiệm thu lại">
          <input type="date" value={date} max={todayVietnam()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
      </div>
      <ActionButton
        action={async () => {
          if (!number.trim()) throw new Error('Cần nhập số biên bản nghiệm thu lại.');
          return api.post<{ id: string }>(`/nghiem-thu/bien-ban/${r.id}/nghiem-thu-lai`, { so: number.trim(), ngay: date });
        }}
        onDone={(created) => goTo(`nghiem-thu/${(created as { id: string }).id}/sua`)}
      >
        Lập biên bản nghiệm thu lại
      </ActionButton>
    </div>
  );
}
