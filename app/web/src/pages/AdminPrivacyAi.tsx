// M8-9 (docs/46 mục M8, ghi chú M8-3, M8-5; PL-17, PL-18 — CHUA-DOI-CHIEU): hai thẻ của màn hình Quản trị.
// - "Dữ liệu cá nhân" (PL-17): bảng kê dữ liệu cá nhân hệ thống giữ; xử lý yêu cầu XUẤT, XÓA của một người dùng hoặc một nhân sự
//   chủ chốt (bắt buộc ghi căn cứ; hỏi lại trước khi xóa vì không khôi phục được); hiện kết quả đã xóa – giữ lại kèm lý do; sổ
//   các lần đã xử lý.
// - "AI" (PL-18, PL-17): sổ đăng ký chức năng AI (368 tự khai mức rủi ro tự đánh giá và người giám sát; thiếu thì chỉ nhắc, không
//   chặn); theo từng dự án: bật tắt cho phép gửi dữ liệu ra dịch vụ AI ngoài (mặc định tắt) và nhật ký AI.
// Giao diện không tự quyết quyền, không tự đặt thời hạn lưu, không khẳng định phân loại theo luật: chỉ hiện điều máy chủ trả.
// GD-2 (docs/60): dùng bộ thành phần chung, không viết kiểu dáng rời.
import { Fragment, useState } from 'react';
import { api } from '../api';
import { formatDateTime, scopeText, type ProjectOption } from '../admin/model';
import {
  dataLabel, exportFileName, REQUEST_KIND_LABELS, requestError, requestSummary, riskTone, shorten, SUBJECT_KIND_OPTIONS, subjectOptions, valueText,
  type AiFunctionRow, type AiLogPage, type AiLogRow, type AiRegistry, type AiSetting, type EraseResult, type ExportResult, type Inventory, type RequestRow, type RetainedRow, type SubjectKind, type SubjectList,
} from '../admin/privacy-model';
import { PhotoLabelAdmin } from '../ai/PhotoLabelAdmin';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, CheckInput, DataTable, Dialog, FormActions, Notice, Pagination, SelectInput, StatusBadge, TextArea, type Column } from '../components/ui';

function useProjects(): ProjectOption[] {
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an'), []);
  return Array.isArray(projects.data) ? projects.data : [];
}

// ------------------------------------------------------------ Thẻ Dữ liệu cá nhân

/** Tải dữ liệu vừa xuất về máy dạng tệp .json để trao cho chủ thể. Tệp chỉ tạo trong trình duyệt, không gửi đi đâu. */
function downloadJson(result: ExportResult): void {
  const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = exportFileName(result);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function ExportCard({ result, groupName, subject }: { result: ExportResult; groupName: (code: string) => string; subject: string }) {
  return (
    <Card title="Dữ liệu đã xuất" actions={<Button variant="phu" small onClick={() => downloadJson(result)}>Tải về tệp .json</Button>}>
      <p className="ui-chu-phu">
        Chủ thể: {subject}. Xuất lúc {formatDateTime(result.xuatLuc)}. Lượt xuất này đã vào sổ yêu cầu và nhật ký truy cập. Chứng từ người này lập, duyệt, ký chỉ được đếm số lượng: nội dung chứng từ là hồ sơ công trình, không trả ở đây.
      </p>
      {result.duLieu.map((group) => (
        <section key={group.nhom} aria-label={groupName(group.nhom)}>
          <h3>{groupName(group.nhom)}</h3>
          <dl className="ui-thong-tin">
            {Object.entries(group.noiDung).map(([key, value]) => (
              <Fragment key={key}>
                <dt>{dataLabel(key)}</dt>
                <dd>{valueText(value)}</dd>
              </Fragment>
            ))}
          </dl>
        </section>
      ))}
    </Card>
  );
}

function EraseCard({ result, groupName }: { result: EraseResult; groupName: (code: string) => string }) {
  const deleted: Column<EraseResult['daXoa'][number]>[] = [
    { key: 'nhom', header: 'Nhóm dữ liệu', render: (r) => groupName(r.nhom) },
    { key: 'noiDung', header: 'Đã xóa', wide: true, render: (r) => r.noiDung },
  ];
  const kept: Column<RetainedRow>[] = [
    { key: 'bang', header: 'Bảng dữ liệu', render: (r) => r.bang },
    { key: 'truong', header: 'Phần giữ lại', wide: true, render: (r) => r.truong },
    { key: 'soDong', header: 'Số dòng', numeric: true, render: (r) => r.soDong },
    { key: 'lyDo', header: 'Lý do giữ', wide: true, render: (r) => r.lyDo },
  ];
  return (
    <Card title="Kết quả xử lý xóa">
      <Notice tone="dat">
        Đã xử lý yêu cầu xóa của {result.chuThe} lúc {formatDateTime(result.xuLyLuc)}. {result.daAnDanhHoTen ? 'Họ tên và tên đăng nhập đã được ẩn danh.' : 'Họ tên được giữ lại (xem lý do ở bảng "Giữ lại").'}
      </Notice>
      <DataTable caption="Dữ liệu đã xóa" columns={deleted} rows={result.daXoa} rowKey={(r) => r.nhom} />
      <h3>Giữ lại và đánh dấu</h3>
      <p className="ui-chu-phu">Chứng từ, hồ sơ công trình và vết kiểm soát không bị xóa. Căn cứ pháp lý cụ thể cho từng phần chờ pháp chế 368 xác nhận.</p>
      <DataTable caption="Dữ liệu giữ lại" columns={kept} rows={result.giuLai} rowKey={(r, i) => `${r.bang}-${i}`} empty={{ title: 'Không còn phần nào phải giữ lại.' }} />
    </Card>
  );
}

function RequestForm({ subjects, groupName, onHandled }: { subjects: SubjectList | null; groupName: (code: string) => string; onHandled: () => void }) {
  const [kind, setKind] = useState<SubjectKind>('NGUOI_DUNG');
  const [subjectId, setSubjectId] = useState('');
  const [basis, setBasis] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [exported, setExported] = useState<{ result: ExportResult; subject: string } | null>(null);
  const [erased, setErased] = useState<EraseResult | null>(null);

  const options = subjectOptions(subjects, kind);
  const chosen = options.find((o) => o.id === subjectId) ?? null;
  const problems = requestError(subjectId, basis);
  const valid = !problems.chuThe && !problems.canCu;
  const body = () => ({ loaiChuThe: kind, chuTheId: subjectId, canCu: basis.trim() });

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onHandled();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const doExport = () => {
    setTouched(true);
    if (!valid || !chosen) return;
    void run(async () => {
      const result = await api.post<ExportResult>('/du-lieu-ca-nhan/xuat', body());
      setErased(null);
      setExported({ result, subject: chosen.nhan });
    });
  };
  const askErase = () => {
    setTouched(true);
    if (valid) setConfirming(true);
  };
  const doErase = () => {
    setConfirming(false);
    void run(async () => {
      const result = await api.post<EraseResult>('/du-lieu-ca-nhan/xoa', body());
      setExported(null);
      setErased(result);
      setSubjectId('');
      setBasis('');
      setTouched(false);
    });
  };

  return (
    <>
      <Card title="Xử lý yêu cầu của chủ thể dữ liệu">
        <p className="ui-chu-phu">Dùng khi một người có văn bản hoặc thư yêu cầu được nhận bản dữ liệu về mình, hoặc yêu cầu xóa. Mỗi lần xử lý đều ghi vào sổ bên dưới, vết thao tác và nhật ký truy cập.</p>
        <form onSubmit={(e) => e.preventDefault()}>
          <div className="ui-luoi-o">
            <SelectInput
              label="Loại chủ thể"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as SubjectKind);
                setSubjectId('');
              }}
            >
              {SUBJECT_KIND_OPTIONS.map((o) => (
                <option key={o.ma} value={o.ma}>
                  {o.ten}
                </option>
              ))}
            </SelectInput>
            <SelectInput label="Chủ thể dữ liệu" required value={subjectId} onChange={(e) => setSubjectId(e.target.value)} error={touched ? problems.chuThe : null}>
              <option value="">— Chọn người —</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nhan}
                </option>
              ))}
            </SelectInput>
          </div>
          <TextArea label="Căn cứ" required value={basis} onChange={(e) => setBasis(e.target.value)} error={touched ? problems.canCu : null} hint="Số, ngày của văn bản hoặc thư yêu cầu của chủ thể dữ liệu. Không ghi lại họ tên, số giấy tờ của người đó ở đây." />
          {chosen?.daXuLyXoa && (
            <Notice tone="cho" passive>
              Dữ liệu cá nhân của người này đã được xử lý xóa trước đó; mỗi chủ thể chỉ xử lý xóa một lần. Vẫn xuất được phần còn giữ lại.
            </Notice>
          )}
          <FormActions>
            <Button disabled={busy} onClick={doExport}>
              {busy ? 'Đang xử lý…' : 'Xuất dữ liệu'}
            </Button>
            <Button variant="nguy-hiem" disabled={busy || (chosen?.daXuLyXoa ?? false)} onClick={askErase}>
              Xóa dữ liệu theo yêu cầu…
            </Button>
          </FormActions>
        </form>
        {error && <Notice tone="loi">{error}</Notice>}
      </Card>

      <Dialog
        open={confirming}
        title="Xóa dữ liệu cá nhân theo yêu cầu?"
        onClose={() => setConfirming(false)}
        footer={
          <>
            <Button variant="phu" onClick={() => setConfirming(false)}>
              Thôi
            </Button>
            <Button variant="nguy-hiem" onClick={doErase}>
              Xóa dữ liệu cá nhân
            </Button>
          </>
        }
      >
        <p>
          <strong>{chosen?.nhan}</strong>
        </p>
        {kind === 'NGUOI_DUNG' ? (
          <ul>
            <li>Mật khẩu bị hủy; vai trò, quyền cấp riêng và thông báo nhắc hạn bị xóa.</li>
            <li>Tài khoản bị khóa vĩnh viễn: không mở khóa, không đặt lại mật khẩu, không gán quyền lại được.</li>
            <li>Họ tên, tên đăng nhập chỉ được ẩn danh nếu người này chưa lập, duyệt, ký chứng từ nào.</li>
            <li>Chứng từ, nhật ký truy cập, vết thao tác được giữ nguyên và liệt kê trong kết quả.</li>
          </ul>
        ) : (
          <ul>
            <li>Xóa phần lý lịch: trình độ, chuyên ngành, số tháng kinh nghiệm, công trình đã làm.</li>
            <li>Giữ họ tên, vị trí, quyết định giao, chứng chỉ, kết luận đánh giá và tệp đính kèm (hồ sơ năng lực của dự án).</li>
          </ul>
        )}
        <Notice tone="cho" passive>
          Không khôi phục được sau khi xóa.
        </Notice>
      </Dialog>

      {exported && <ExportCard result={exported.result} subject={exported.subject} groupName={groupName} />}
      {erased && <EraseCard result={erased} groupName={groupName} />}
    </>
  );
}

export function PersonalDataTab() {
  const inventory = useLoad(() => api.get<Inventory>('/du-lieu-ca-nhan/bang-ke'), []);
  const subjects = useLoad(() => api.get<SubjectList>('/du-lieu-ca-nhan/chu-the'), []);
  const requests = useLoad(() => api.get<RequestRow[]>('/du-lieu-ca-nhan/yeu-cau'), []);
  const groupName = (code: string) => inventory.data?.nhom.find((g) => g.ma === code)?.ten ?? code;

  const requestColumns: Column<RequestRow>[] = [
    { key: 'luc', header: 'Thời điểm', render: (r) => <span className="ui-khong-xuong-dong">{formatDateTime(r.luc)}</span> },
    { key: 'loai', header: 'Loại', render: (r) => <StatusBadge tone={r.loai === 'XOA' ? 'loi' : 'tin'}>{REQUEST_KIND_LABELS[r.loai] ?? r.loai}</StatusBadge> },
    { key: 'chuThe', header: 'Chủ thể', render: (r) => r.chuThe },
    { key: 'canCu', header: 'Căn cứ', wide: true, render: (r) => r.canCu },
    { key: 'nguoiXuLy', header: 'Người xử lý', render: (r) => r.nguoiXuLy ?? '—' },
    { key: 'ketQua', header: 'Kết quả', wide: true, render: (r) => requestSummary(r) },
  ];
  const inventoryColumns: Column<Inventory['nhom'][number]>[] = [
    { key: 'ten', header: 'Nhóm dữ liệu', wide: true, render: (g) => g.ten },
    { key: 'chuThe', header: 'Của ai', wide: true, render: (g) => g.tenChuThe },
    { key: 'mucDich', header: 'Dùng để làm gì', wide: true, render: (g) => g.mucDich },
    { key: 'thoiHan', header: 'Thời hạn lưu', wide: true, render: (g) => g.thoiHanLuu },
    {
      key: 'khiXoa',
      header: 'Khi có yêu cầu xóa',
      wide: true,
      render: (g) => (
        <>
          {g.tenKhiXoa}
          {g.ghiChu && <div className="ui-chu-phu ui-chu-nho">{g.ghiChu}</div>}
        </>
      ),
    },
    { key: 'truong', header: 'Nơi lưu (bảng.cột)', wide: true, render: (g) => <span className="ui-chu-phu ui-chu-nho">{g.truong.join(', ')}</span> },
  ];

  return (
    <>
      <Status state={inventory}>
        {(inv) => (
          <Notice tone="cho" passive title={`Trạng thái đối chiếu pháp lý: ${inv.trangThaiDoiChieu}.`}>
            {inv.ghiChu}
          </Notice>
        )}
      </Status>
      <RequestForm
        subjects={subjects.data}
        groupName={groupName}
        onHandled={() => {
          subjects.reload();
          requests.reload();
        }}
      />
      {subjects.error && <Notice tone="loi">{subjects.error}</Notice>}
      <Status state={requests}>
        {(rows) => (
          <Card title={`Sổ các lần đã xử lý (${rows.length})`}>
            <p className="ui-chu-phu">Sổ chỉ thêm, không sửa xóa được. Sổ không lưu họ tên chủ thể, chỉ lưu loại và mã, để không thành nơi giữ lại dữ liệu vừa xóa.</p>
            <DataTable caption="Sổ yêu cầu dữ liệu cá nhân" columns={requestColumns} rows={rows} rowKey={(r) => r.id} empty={{ title: 'Chưa xử lý yêu cầu nào.' }} />
          </Card>
        )}
      </Status>
      <Status state={inventory}>
        {(inv) => (
          <Card title={`Bảng kê dữ liệu cá nhân hệ thống đang giữ (${inv.nhom.length} nhóm)`}>
            <DataTable caption="Bảng kê dữ liệu cá nhân" columns={inventoryColumns} rows={inv.nhom} rowKey={(g) => g.ma} />
          </Card>
        )}
      </Status>
    </>
  );
}

// ------------------------------------------------------------ Thẻ AI

function RegistrationDialog({ fn, registry, onClose, onDone }: { fn: AiFunctionRow; registry: AiRegistry; onClose: () => void; onDone: () => void }) {
  const [level, setLevel] = useState(fn.mucRuiRo);
  const [note, setNote] = useState(fn.ghiChuRuiRo ?? '');
  const [supervisorId, setSupervisorId] = useState(fn.nguoiGiamSat?.dangHoatDong ? fn.nguoiGiamSat.id : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.put(`/ai/so-dang-ky/${fn.ma}`, { mucRuiRo: level, ghiChuRuiRo: note.trim() || null, nguoiGiamSatId: supervisorId || null });
      onDone();
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title="Ghi phần 368 tự khai"
      onClose={onClose}
      footer={
        <>
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <Button disabled={busy} onClick={save}>
            {busy ? 'Đang xử lý…' : 'Lưu'}
          </Button>
        </>
      }
    >
      <p className="ui-chu-phu">{fn.ten}</p>
      <form onSubmit={(e) => e.preventDefault()}>
        <SelectInput label="Mức rủi ro tự đánh giá" value={level} onChange={(e) => setLevel(e.target.value)} hint="Thang nội bộ của 368, không phải kết luận phân loại theo quy định pháp luật.">
          {registry.mucRuiRo.map((m) => (
            <option key={m.ma} value={m.ma}>
              {m.ten}
            </option>
          ))}
        </SelectInput>
        <TextArea label="Ghi chú đánh giá" value={note} onChange={(e) => setNote(e.target.value)} hint="Ví dụ: lý do chọn mức này; kết luận phân loại của pháp chế nếu đã có." />
        <SelectInput label="Người giám sát" value={supervisorId} onChange={(e) => setSupervisorId(e.target.value)} hint="Người trong công ty chịu trách nhiệm theo dõi chức năng này.">
          <option value="">— Chưa ghi —</option>
          {(registry.ungVienGiamSat ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.hoTen}
            </option>
          ))}
        </SelectInput>
      </form>
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function FunctionCard({ fn, canEdit, onEdit }: { fn: AiFunctionRow; canEdit: boolean; onEdit: () => void }) {
  return (
    <Card
      title={fn.ten}
      tone={fn.canhBao.length > 0 ? 'cho' : undefined}
      actions={
        canEdit ? (
          <Button variant="phu" small onClick={onEdit} aria-label={`Ghi mức rủi ro và người giám sát: ${fn.ten}`}>
            Ghi mức rủi ro, người giám sát
          </Button>
        ) : undefined
      }
    >
      <dl className="ui-thong-tin">
        <dt>Phân hệ</dt>
        <dd>{fn.phanHe}</dd>
        <dt>Dùng để làm gì</dt>
        <dd>{fn.mucDich}</dd>
        <dt>Dữ liệu đưa cho AI</dt>
        <dd>{fn.duLieuDauVao}</dd>
        <dt>Con người quyết định</dt>
        <dd>{fn.nguoiQuyetDinh}</dd>
        <dt>Nơi lưu vết</dt>
        <dd>{fn.luuVet}</dd>
        <dt>Mức rủi ro tự đánh giá</dt>
        <dd>
          <StatusBadge tone={riskTone(fn.mucRuiRo)}>{fn.tenMucRuiRo}</StatusBadge>
          {fn.ghiChuRuiRo && <div className="ui-chu-phu">{fn.ghiChuRuiRo}</div>}
        </dd>
        <dt>Người giám sát</dt>
        <dd>{fn.nguoiGiamSat ? `${fn.nguoiGiamSat.hoTen}${fn.nguoiGiamSat.dangHoatDong ? '' : ' (tài khoản đã khóa)'}` : 'Chưa ghi'}</dd>
        <dt>Cập nhật lần cuối</dt>
        <dd>{formatDateTime(fn.capNhatLuc)}</dd>
      </dl>
      {fn.canhBao.length > 0 && (
        <Notice tone="cho" passive title="Còn thiếu:">
          {fn.canhBao.join(' ')} Chức năng vẫn chạy; phần mềm chỉ nhắc.
        </Notice>
      )}
    </Card>
  );
}

function ProjectAiSetting({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const setting = useLoad(() => api.get<AiSetting>(`/du-an/${projectId}/ai/cau-hinh`), [projectId]);
  const [edited, setEdited] = useState<boolean | null>(null);
  const [saved, setSaved] = useState(false);
  return (
    <Status state={setting}>
      {(s) => {
        const value = edited ?? s.choPhepGuiRaNgoai;
        return (
          <form onSubmit={(e) => e.preventDefault()}>
            <CheckInput
              checked={value}
              disabled={!canEdit}
              onChange={(e) => {
                setSaved(false);
                setEdited(e.target.checked);
              }}
            >
              Cho phép gửi dữ liệu của dự án này ra dịch vụ AI ngoài
            </CheckInput>
            <p className="ui-chu-phu">
              Mặc định TẮT. Đang dùng: {s.nhaCungCapDangDung.ten} ({s.nhaCungCapDangDung.goiRaNgoai ? 'có gửi dữ liệu ra ngoài' : 'chạy nội bộ, không gửi dữ liệu ra ngoài'}).{' '}
              {s.nhaCungCapNgoaiDaDangKy.length === 0 ? 'Phần mềm chưa nối dịch vụ AI ngoài nào, nên bật cũng chưa có dữ liệu nào được gửi đi.' : `Dịch vụ ngoài đã nối: ${s.nhaCungCapNgoaiDaDangKy.map((p) => p.ten).join(', ')}.`}
            </p>
            {canEdit ? (
              <FormActions>
                <ActionButton
                  confirm={value && !s.choPhepGuiRaNgoai ? 'Bật cho phép gửi dữ liệu của dự án này (lời nói, ghi chú nhật ký, mã và nội dung dòng BOQ) ra dịch vụ AI ngoài?' : undefined}
                  action={() => api.put(`/du-an/${projectId}/ai/cau-hinh`, { choPhepGuiRaNgoai: value })}
                  onDone={() => {
                    setEdited(null);
                    setSaved(true);
                    setting.reload();
                  }}
                >
                  Lưu cấu hình AI của dự án
                </ActionButton>
              </FormActions>
            ) : (
              <p className="ui-chu-phu">Chỉ người có quyền cấu hình AI của dự án này (mặc định: giám đốc dự án, quản trị) đổi được.</p>
            )}
            {saved && <Notice tone="dat">Đã lưu. Mỗi lần đổi đều có ghi vết.</Notice>}
          </form>
        );
      }}
    </Status>
  );
}

function ProjectAiLog({ projectId }: { projectId: string }) {
  const [page, setPage] = useState(1);
  const log = useLoad(() => api.get<AiLogPage>(`/du-an/${projectId}/ai/nhat-ky${page > 1 ? `?trang=${page}` : ''}`), [projectId, page]);
  const columns: Column<AiLogRow>[] = [
    { key: 'luc', header: 'Thời điểm', render: (r) => <span className="ui-khong-xuong-dong">{formatDateTime(r.luc)}</span> },
    { key: 'chucNang', header: 'Chức năng', wide: true, render: (r) => r.tenChucNang },
    { key: 'nguoi', header: 'Người yêu cầu', render: (r) => r.nguoiYeuCau ?? '—' },
    { key: 'dauVao', header: 'Văn bản đưa cho AI', wide: true, render: (r) => shorten(r.vanBanDauVao) },
    { key: 'raNgoai', header: 'Gửi ra ngoài', render: (r) => (r.goiRaNgoai ? <StatusBadge tone="cho">Có gửi ra ngoài</StatusBadge> : <StatusBadge tone="dat">Nội bộ</StatusBadge>) },
    { key: 'duyet', header: 'Người duyệt', wide: true, render: (r) => (r.daDuyet ? `${r.nguoiDuyet ?? '—'} · ${formatDateTime(r.duyetLuc)}` : <StatusBadge tone="nhap">Chưa duyệt</StatusBadge>) },
  ];
  return (
    <Status state={log}>
      {(p) => (
        <>
          <h3>Nhật ký AI của dự án ({p.tong} lần đề xuất)</h3>
          <DataTable caption="Nhật ký AI của dự án" columns={columns} rows={p.dong} rowKey={(r) => r.deXuatId} rowTone={(r) => (r.goiRaNgoai ? 'cho' : undefined)} empty={{ title: 'Dự án này chưa có lần nào AI đề xuất.' }} />
          <Pagination page={p.trang} pageSize={p.soDongMoiTrang} total={p.tong} onChange={setPage} />
        </>
      )}
    </Status>
  );
}

export function AiTab({ me }: { me: Me | null }) {
  const registry = useLoad(() => api.get<AiRegistry>('/ai/so-dang-ky'), []);
  const projects = useProjects();
  const [editing, setEditing] = useState<AiFunctionRow | null>(null);
  const [projectId, setProjectId] = useState('');
  return (
    <>
      <Status state={registry}>
        {(r) => (
          <>
            <Notice tone="cho" passive title={`Trạng thái đối chiếu pháp lý: ${r.trangThaiDoiChieu}.`}>
              {r.ghiChu} Nguyên tắc chung: AI chỉ đề xuất, người có trách nhiệm chấp nhận hoặc sửa rồi mới thành dữ liệu.
            </Notice>
            <h2>Sổ đăng ký chức năng AI ({r.chucNang.length})</h2>
            {r.chucNang.map((fn) => (
              <FunctionCard key={fn.ma} fn={fn} canEdit={r.duocSua} onEdit={() => setEditing(fn)} />
            ))}
            {editing && <RegistrationDialog fn={editing} registry={r} onClose={() => setEditing(null)} onDone={registry.reload} />}
          </>
        )}
      </Status>
      <Card title="Theo từng dự án">
        <div className="ui-luoi-o">
          <SelectInput label="Dự án cần xem" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">— Chọn dự án —</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} – {p.name}
              </option>
            ))}
          </SelectInput>
        </div>
        {projectId ? (
          <>
            <p className="ui-chu-phu">Dự án {scopeText(projectId, projects)}.</p>
            <ProjectAiSetting key={`cau-hinh-${projectId}`} projectId={projectId} canEdit={me === null || canDo(me, 'AI_CAU_HINH_SUA', projectId)} />
            <ProjectAiLog key={`nhat-ky-${projectId}`} projectId={projectId} />
          </>
        ) : (
          <p className="ui-chu-phu">Chọn một dự án để bật tắt việc gửi dữ liệu ra dịch vụ AI ngoài và xem nhật ký các lần AI đề xuất.</p>
        )}
      </Card>
      {/* AI-3b: thống kê và danh mục nhãn của gợi ý loại lỗi từ ảnh (máy chủ chỉ cho người có AI_CAU_HINH_SUA). */}
      {(me === null || canDo(me, 'AI_CAU_HINH_SUA', 'BAT_KY')) && <PhotoLabelAdmin canEdit={me === null || canDo(me, 'AI_CAU_HINH_SUA', null)} />}
    </>
  );
}
