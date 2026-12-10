// M3-3 (docs/42 mục 5): chi tiết biên bản nghiệm thu — xem, trình ký, màn ký, trả lại, hủy, phiên bản mới, nghiệm thu lại, in.
// PL-15: biên bản chỉ thành "đã ký" khi đủ thành phần ký bắt buộc (máy chủ quyết định; ở đây chỉ hiện còn thiếu ai).
// PL-16: phần mềm chỉ ghi nhận hình thức ký và tệp, không khẳng định giá trị pháp lý.
// Bản in: bố cục theo cấu hình (acceptance/model.ts), CHUA-DOI-CHIEU với mẫu nhà nước — không khẳng định là đúng mẫu.
// GD-3 (docs/60 mục 3): đầu trang, thông báo, bảng, ô nhập, nút của bộ thành phần chung; phần in giữ bố cục theo cấu hình.
import { EvidencePhotos } from '../evidence/EvidencePhotos';
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { dateTimeVietnam, DEFAULT_PRINT_TEMPLATE, OUTSIDE_FORMS, TYPE_LABELS, type AcceptanceRecord, type AcceptanceSetting, type PrintSection, type PrintTemplate } from '../acceptance/model';
import { ActionButton, Badge, Field, Status, useLoad, usePermission, Warnings, type Me } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, Notice, PageHeader, StatusBadge, Table, TextArea } from '../components/ui';
import { flattenWbs, todayVietnam, type WbsNode } from '../diary/model';
import { externalSignProblem, loadProjectHeader, myPendingRole, optionalPart } from '../external/model';
import { formatDate, formatQuantity, label } from '../format';
import { href } from '../router';
import { SignaturePanel } from '../signature/SignaturePanel';
import { TrailLink } from '../audit/TrailLink';
import { AssignWorkButton } from '../work/AssignWorkButton';
import { goTo } from './CreateForms';

// M8-8 `external`: tài khoản ngoài của bên giám sát — tên dự án lấy từ danh sách dự án được mời; số hợp đồng là phần phụ (bị từ
// chối thì bỏ trống); không gọi cấu hình ký; ký hoặc trả lại bằng màn ký riêng, bắt buộc kèm tệp đã ký (PL-16).
export function AcceptanceDetailPage({ id, template = DEFAULT_PRINT_TEMPLATE, external = false }: { id: string; template?: PrintTemplate; external?: boolean }) {
  const record = useLoad(() => api.get<AcceptanceRecord>(`/nghiem-thu/bien-ban/${id}`), [id]);
  return (
    <section>
      <Status state={record}>{(r) => <Detail r={r} reload={record.reload} template={template} external={external} />}</Status>
    </section>
  );
}

function Detail({ r, reload, template, external }: { r: AcceptanceRecord; reload: () => void; template: PrintTemplate; external: boolean }) {
  const me = useLoad(() => api.get<Me & { id: string }>('/toi'), []);
  const project = useLoad(() => loadProjectHeader(r.projectId, external), [r.projectId, external]);
  const contract = useLoad(() => {
    const load = api.get<{ number: string } | null>(`/hop-dong/${r.contractId}`);
    return external ? optionalPart(load, null) : load;
  }, [r.contractId, external]);
  // Cây hạng mục: mở cho bên giám sát (chỉ đọc) từ M8-8.
  const wbs = useLoad(() => optionalPart(api.get<WbsNode[]>(`/du-an/${r.projectId}/hang-muc`), [] as WbsNode[]), [r.projectId]);
  // M22-6b: ảnh, tệp của biên bản dùng thành phần ảnh có dấu; đổi khóa để tải lại sau khi ký kèm tệp.
  const [filesKey, setFilesKey] = useState(0);
  const files = { reload: () => setFilesKey((k) => k + 1) };
  const mayWrite = usePermission('NGHIEM_THU_LAP', r.projectId);
  const canWrite = mayWrite && !external;
  const isAuthor = me.data?.id === r.authorId;
  const wbsName = flattenWbs(wbs.data ?? []).find((n) => n.id === r.wbsNodeId)?.name;
  const current = r.signatures.filter((s) => s.round === r.round && s.decision === 'KY');
  const lastReturn = r.status === 'NHAP' ? [...r.signatures].reverse().find((s) => s.decision === 'TRA_LAI') : undefined;

  const sections: Record<PrintSection, () => React.ReactNode> = {
    THONG_TIN: () => (
      <dl className="ui-thong-tin" key="THONG_TIN">
        <dt>Dự án</dt>
        <dd>{project.data ? `${project.data.code} — ${project.data.name}` : '…'}</dd>
        <dt>Hợp đồng</dt>
        <dd>{contract.data?.number ?? (contract.loading ? '…' : '—')}</dd>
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
        <dl className="ui-thong-tin">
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
          <p className="ui-chu-phu">Không có dòng khối lượng.</p>
        ) : (
          <Table aria-label="Khối lượng nghiệm thu">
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
                  <tr key={l.id} className={l.vuotNhatKy || l.choPhatSinh ? 'ui-dong-loi' : undefined}>
                    <td>{l.maHieu ?? '—'}</td>
                    <td>
                      {l.noiDung ?? '(dòng không có trong phiên bản hợp đồng tại ngày nghiệm thu)'}
                      {l.vuotNhatKy && (
                        <span className="ui-khong-in">
                          {' '}
                          <StatusBadge tone="cho">Vượt nhật ký</StatusBadge>
                        </span>
                      )}
                      {l.choPhatSinh && (
                        <span className="ui-khong-in">
                          {' '}
                          <StatusBadge tone="cho">Chờ phát sinh</StatusBadge>
                        </span>
                      )}
                    </td>
                    <td>{l.donVi ?? '—'}</td>
                    <td className="num">{formatQuantity(l.khoiLuongHopDong)}</td>
                    <td className="num">{formatQuantity(l.quantity)}</td>
                    {template.cotLuyKe && <td className="num">{formatQuantity(l.luyKeNghiemThu)}</td>}
                    <td>{l.note ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
        )}
      </div>
    ),
    KET_LUAN: () => (
      <div key="KET_LUAN">
        <h2>Kết luận</h2>
        <p>{r.conclusion ? <Badge code={r.conclusion} /> : <span className="ui-chu-phu">Chưa kết luận.</span>}</p>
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
        <ul className="ui-ds-the ui-ds-chu-ky" aria-label="Thành phần ký">
          {r.vaiTroKyBatBuoc.map((role) => {
            const s = current.find((x) => x.role === role);
            return (
              <li key={role} className="ui-the">
                <strong>{label(role)}</strong>:{' '}
                {s ? (
                  <>
                    {s.signerName} — {label(s.form)} lúc {dateTimeVietnam(s.at)}
                    {s.onBehalf && <span className="ui-chu-phu ui-chu-nho"> (ghi nhận theo tệp đính kèm)</span>}
                    {s.comment ? ` — ${s.comment}` : ''}
                  </>
                ) : (
                  <span className="ui-chu-phu">{r.status === 'CHO_KY' ? 'chưa ký' : '—'}</span>
                )}
              </li>
            );
          })}
        </ul>
        <p className="ui-chu-phu ui-chu-nho">{r.ghiChuPhapLy}</p>
      </div>
    ),
  };

  return (
    <>
      <div className="ui-khong-in">
        <Breadcrumb items={[{ label: 'Nghiệm thu', href: href(`du-an/${r.projectId}/nghiem-thu`) }, { label: r.number }]} />
      </div>
      {template.quocHieu && (
        <p className="ui-chi-in" style={{ textAlign: 'center' }}>
          <strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong>
          <br />
          Độc lập - Tự do - Hạnh phúc
        </p>
      )}
      <p className="ui-chi-in" style={{ textAlign: 'center' }}>
        <strong>{template.tieuDe[r.type] ?? 'BIÊN BẢN NGHIỆM THU'}</strong>
        <br />
        Số: {r.number}
        {r.version > 1 ? ` (phiên bản ${r.version})` : ''}
      </p>
      <div className="ui-khong-in">
        <PageHeader
          title={`Biên bản nghiệm thu ${r.number}${r.version > 1 ? ` · phiên bản ${r.version}` : ''}`}
          status={<Badge code={r.status} />}
          actions={
            <>
              <AssignWorkButton projectId={r.projectId} loai="BIEN_BAN_NGHIEM_THU" ma={r.id} nhan={`Biên bản nghiệm thu ${r.number}`} />
              {!external && <TrailLink loai="nghiem-thu" id={r.id} />}
            </>
          }
        />
      </div>

      <div className="ui-khong-in">
        <SignaturePanel loai="NGHIEM_THU" doiTuongId={r.id} duocTaiLen={!external} />
        {r.previousVersionId && (
          <Notice passive>
            Đây là <strong>phiên bản {r.version}</strong>, sửa từ <a href={href(`nghiem-thu/${r.previousVersionId}`)}>bản đã ký trước đó</a>. Lý do: {r.revisionReason}
          </Notice>
        )}
        {r.reacceptsId && (
          <Notice passive>
            Đây là biên bản <strong>nghiệm thu lại</strong> của <a href={href(`nghiem-thu/${r.reacceptsId}`)}>biên bản không đạt</a>.
          </Notice>
        )}
        {r.biThayTheBoiId && (
          <Notice passive>
            <Badge code="CANH_BAO" /> Biên bản này đã được <a href={href(`nghiem-thu/${r.biThayTheBoiId}`)}>phiên bản mới đã ký</a> thay thế. Bản này được giữ nguyên làm chứng cứ và không còn tính vào lũy kế.
          </Notice>
        )}
        {r.phienBanMoi
          .filter((v) => v.id !== r.biThayTheBoiId)
          .map((v) => (
            <Notice passive key={v.id}>
              Đang có <a href={href(`nghiem-thu/${v.id}`)}>phiên bản {v.version}</a> ({label(v.status).toLowerCase()}). Bản này vẫn có hiệu lực cho đến khi phiên bản mới được ký.
            </Notice>
          ))}
        {r.nghiemThuLai.map((n) => (
          <Notice passive key={n.id}>
            Đã lập biên bản nghiệm thu lại: <a href={href(`nghiem-thu/${n.id}`)}>{n.number}</a> ({label(n.status).toLowerCase()}
            {n.conclusion ? `, ${label(n.conclusion).toLowerCase()}` : ''}).
          </Notice>
        ))}
        {r.status === 'HUY' && <Notice passive>Biên bản đã hủy. Lý do: {r.cancelReason ?? '—'}</Notice>}
        {lastReturn && (
          <Notice passive>
            <Badge code="CANH_BAO" /> {label(lastReturn.role)} đã trả lại lúc {dateTimeVietnam(lastReturn.at)}: {lastReturn.comment}
          </Notice>
        )}
        {r.status === 'DA_KY' && (
          <Notice>
            {r.tinhVaoLuyKe ? 'Khối lượng của biên bản này được tính vào lũy kế nghiệm thu.' : 'Khối lượng của biên bản này KHÔNG tính vào lũy kế nghiệm thu (không đạt, nội bộ, hoặc đã có phiên bản mới thay thế).'}{' '}
            {r.banDaKyNguyenVen === true && `Bản đã ký còn nguyên vẹn (mã băm ${r.signedHash?.slice(0, 12)}…).`}
            {r.banDaKyNguyenVen === false && <strong className="ui-chu-loi">Cảnh báo: dữ liệu bản đã ký không khớp mã băm lúc ký.</strong>}
          </Notice>
        )}
        <Warnings checks={r.canhBao} />
      </div>

      {template.cacPhan.map((part) => sections[part]())}

      <div className="ui-khong-in">
        <Card title="Tệp đính kèm">
          <EvidencePhotos
            key={filesKey}
            title="Tệp đính kèm"
            doiTuong="AcceptanceRecord"
            doiTuongId={r.id}
            canAdd={canWrite && r.status === 'NHAP'}
            canManage={canWrite}
            allowFiles
            emptyText="Chưa có tệp."
          />
        </Card>

        {r.signatures.length > 0 && (
          <Card title="Lịch sử ký">
            <ul className="ui-ds-gon" aria-label="Lịch sử ký">
              {r.signatures.map((s) => (
                <li key={s.id}>
                  Lần trình {s.round}: {label(s.role)} — {s.decision === 'KY' ? `ký (${label(s.form).toLowerCase()})` : 'trả lại'} lúc {dateTimeVietnam(s.at)} — {s.signerName}
                  {s.comment ? ` — ${s.comment}` : ''}
                </li>
              ))}
            </ul>
          </Card>
        )}

        <div className="ui-thanh" aria-label="Thao tác">
          {isAuthor && !external && r.status === 'NHAP' && (
            <>
              <ButtonLink variant="phu" href={href(`nghiem-thu/${r.id}/sua`)}>
                Sửa biên bản
              </ButtonLink>
              <ActionButton action={() => api.post(`/nghiem-thu/bien-ban/${r.id}/trinh-ky`)} onDone={reload}>
                Trình ký
              </ActionButton>
              {r.round === 0 && (
                <ActionButton variant="phu" confirm="Xóa nháp biên bản này?" action={() => api.delete(`/nghiem-thu/bien-ban/${r.id}`)} onDone={() => goTo(`du-an/${r.projectId}/nghiem-thu`)}>
                  Xóa nháp
                </ActionButton>
              )}
            </>
          )}
          {isAuthor && !external && (r.status === 'CHO_KY' || (r.status === 'NHAP' && r.round > 0)) && (
            <ActionButton
              variant="phu"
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
          <Button variant="phu" icon={<Printer />} onClick={() => window.print()}>
            In biên bản
          </Button>
        </div>

        {r.status === 'CHO_KY' && r.conThieuChuKy.length > 0 && <p>Còn thiếu chữ ký của: {r.conThieuChuKy.map((x) => label(x).toLowerCase()).join(', ')}. Đủ các vai trò này biên bản mới thành "đã ký".</p>}
        {r.status === 'CHO_KY' && isAuthor && <p className="ui-chu-phu">Bạn là người lập nên không ký biên bản này, kể cả ghi nhận chữ ký thay vai trò khác.</p>}
        {r.status === 'CHO_KY' && me.data && !isAuthor && !external && <SignPanel r={r} reload={() => (reload(), files.reload())} />}
        {r.status === 'CHO_KY' && me.data && external && <ExternalSignPanel r={r} me={me.data} reload={() => (reload(), files.reload())} />}

        {r.status === 'DA_KY' && canWrite && !r.biThayTheBoiId && r.phienBanMoi.length === 0 && <NewVersionForm r={r} />}
        {r.status === 'DA_KY' && canWrite && r.conclusion === 'KHONG_DAT' && !r.biThayTheBoiId && r.nghiemThuLai.length === 0 && <ReacceptForm r={r} />}
      </div>

      <p className="ui-chu-phu ui-chu-nho ui-chi-in">Bản in từ phần mềm quản trị Xây lắp 368. Bố cục theo cấu hình, chưa đối chiếu với mẫu nhà nước ({template.trangThaiDoiChieu}).</p>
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
  if (!setting.data) return <p className="ui-chu-phu">Đang tải cấu hình ký…</p>;
  return (
    <div className="ui-the" role="group" aria-label="Ký biên bản">
      {canSign && ownMissing.length > 0 && (
        <>
          <TextArea label="Ý kiến (bắt buộc khi trả lại)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="ui-thanh">
            <ActionButton action={() => api.post(`/nghiem-thu/bien-ban/${r.id}/ky`, { hinhThuc: 'DUYET_NOI_BO', yKien: comment.trim() || null })} onDone={reload}>
              Duyệt nội bộ và ký
            </ActionButton>
            <ActionButton
              variant="phu"
              action={async () => {
                if (!comment.trim()) throw new Error('Trả lại thì cần ghi ý kiến để người lập sửa.');
                return api.post(`/nghiem-thu/bien-ban/${r.id}/tra-lai`, { yKien: comment.trim() });
              }}
              onDone={reload}
            >
              Trả lại
            </ActionButton>
          </div>
          <p className="ui-chu-phu ui-chu-nho">"Duyệt nội bộ" là xác nhận trong phần mềm của nhà thầu, không phải chữ ký điện tử có giá trị pháp lý.</p>
        </>
      )}
      {canRecordOutside && outsideMissing.map((role) => <OutsideSignForm key={role} r={r} role={role} reload={reload} />)}
    </div>
  );
}

/**
 * M8-8 (docs/46 mục M8, ghi chú M8-4; PL-15, PL-16 — CHUA-DOI-CHIEU): tư vấn giám sát, chủ đầu tư ký hoặc trả lại bằng tài khoản
 * của mình, đúng tư cách của mình. Bắt buộc kèm tệp biên bản đã ký; không có hình thức "duyệt nội bộ". Phần mềm chỉ ghi nhận
 * hình thức ký người ký khai và lưu tệp, không khẳng định giá trị pháp lý của chữ ký. Máy chủ là nơi quyết định.
 */
function ExternalSignPanel({ r, me, reload }: { r: AcceptanceRecord; me: Me; reload: () => void }) {
  const role = myPendingRole(me, r.projectId, r.conThieuChuKy);
  const [form, setForm] = useState<string>(OUTSIDE_FORMS[0]);
  const [file, setFile] = useState<File | null>(null);
  const [comment, setComment] = useState('');
  if (!role) return <p className="ui-chu-phu">Lần trình ký này không còn chờ chữ ký của bạn (đã ký, hoặc dự án không yêu cầu vai trò của bạn ký loại biên bản này).</p>;
  const who = label(role).toLowerCase();
  return (
    <div className="ui-the" role="group" aria-label="Ký biên bản">
      <p>
        Bạn ký với tư cách <strong>{who}</strong>. Hãy đính kèm tệp biên bản đã ký (bản ký điện tử hoặc bản giấy quét).
      </p>
      <div className="ui-thanh">
        <Field label="Hình thức ký">
          <select value={form} onChange={(e) => setForm(e.target.value)}>
            {OUTSIDE_FORMS.map((x) => (
              <option key={x} value={x}>
                {label(x)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tệp biên bản đã ký">
          <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
      </div>
      <TextArea label="Ý kiến (bắt buộc khi trả lại)" value={comment} onChange={(e) => setComment(e.target.value)} />
      <div className="ui-thanh">
        <ActionButton
          action={async () => {
            const problem = externalSignProblem({ hinhThuc: form, coTep: file !== null });
            if (problem) throw new Error(problem);
            const data = new FormData();
            data.append('tep', file!);
            data.append('doiTuong', 'AcceptanceRecord');
            data.append('doiTuongId', r.id);
            const uploaded = await api.upload<{ id: string }>('/tep', data);
            return api.post(`/nghiem-thu/bien-ban/${r.id}/ky`, { hinhThuc: form, tepDinhKemId: uploaded.id, yKien: comment.trim() || null });
          }}
          onDone={reload}
        >
          Ký biên bản
        </ActionButton>
        <ActionButton
          variant="phu"
          action={async () => {
            if (!comment.trim()) throw new Error('Trả lại thì cần ghi ý kiến để nhà thầu sửa.');
            return api.post(`/nghiem-thu/bien-ban/${r.id}/tra-lai`, { yKien: comment.trim() });
          }}
          onDone={reload}
        >
          Trả lại
        </ActionButton>
      </div>
      <p className="ui-chu-phu ui-chu-nho">Phần mềm chỉ ghi nhận hình thức ký bạn khai và lưu tệp đã ký; không khẳng định giá trị pháp lý của chữ ký (chưa đối chiếu quy định — CHUA-DOI-CHIEU).</p>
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
    <fieldset className="ui-nhom-o ui-nhom-o-dong" aria-label={`Ghi nhận chữ ký của ${who}`}>
      <legend>Ghi nhận chữ ký của {who}</legend>
      <div className="ui-thanh">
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
    <div className="ui-the" role="group" aria-label="Lập phiên bản mới">
      <p>Biên bản đã ký không sửa đè. Muốn sửa thì lập phiên bản mới: bản này được giữ nguyên, phiên bản mới phải ký lại.</p>
      <Field label="Lý do sửa">
        <input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <ActionButton
        variant="phu"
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
    <div className="ui-the" role="group" aria-label="Nghiệm thu lại">
      <p>Biên bản này kết luận không đạt. Sau khi sửa xong tồn tại, lập biên bản nghiệm thu lại (chép sẵn đối tượng và khối lượng).</p>
      <div className="ui-thanh">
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
