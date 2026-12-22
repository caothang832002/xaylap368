// docs/71: danh sách mô hình IFC. Bộ xem 3D tải lười để không phình bó chính.
// VC-1e (docs/74; PL-85 CHUA-DOI-CHIEU; PL-07): vòng đời thông tin — nhóm theo chuỗi phiên bản, tải phiên bản mới, chia sẻ, rút về / trả lại,
// ghi nhận duyệt theo văn bản, hủy. Quyền chỉ để ẩn nút; máy chủ (VC-1c) kiểm lại.
import { lazy, Suspense, useState } from 'react';
import { api, getToken } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Breadcrumb, ButtonLink, Card, DataTable, DateInput, Notice, PageHeader, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import {
  EMPTY_UPLOAD_FORM, groupModelSeries, modelActions, MODEL_STATUS_LABELS, toUploadForm, versionText,
  type ModelDetail, type ModelLifecycleFields, type ModelRow, type ModelVersionBrief, type UploadForm,
} from '../bim/model';
import { BimClashSection } from '../bim/BimClashSection';
import { BimDiffSection } from '../bim/BimDiffSection';
import { BimProgressSection } from '../bim/BimProgressSection';
import { elementName } from '../bim/IfcNameTag';
import { CDE_STATE_TONE, EMPTY_APPROVE_FORM, toApprovePayload, type ApproveForm } from '../dossier/model';
import { formatDate } from '../format';
import { href } from '../router';
import { ReasonAction } from './FieldworkPage';
import { FileNameHint, renamedFile } from '../files/FileNameHint';
import { namingNoticeText } from '../../../server/src/completion/file-naming';

const IfcViewport = lazy(() => import('../bim/IfcViewport').then((mod) => ({ default: mod.IfcViewport })));

/** VC-1e: nhãn vòng đời và dấu "Được dùng thi công" theo cờ máy chủ; máy chủ cũ không gửi thì không hiện gì. */
function LifecycleBadges({ row }: { row: Partial<ModelLifecycleFields> }) {
  return (
    <span className="ui-thanh">
      {row.trangThaiVongDoi && <StatusBadge tone={CDE_STATE_TONE[row.trangThaiVongDoi] ?? 'nhap'}>Vòng đời: {row.nhanTrangThaiVongDoi ?? row.trangThaiVongDoi}</StatusBadge>}
      {row.duocDungThiCong && <StatusBadge tone="dat">Được dùng thi công</StatusBadge>}
    </span>
  );
}

export function BimProjectPage({ projectId }: { projectId: string }) {
  const list = useLoad(() => api.get<ModelRow[]>(`/du-an/${projectId}/mo-hinh`), [projectId]);
  const canUpload = usePermission('BAN_VE_SUA', projectId);
  const [file, setFile] = useState<File | null>(null);
  const [namingNote, setNamingNote] = useState<string | null>(null);
  const [form, setForm] = useState<UploadForm>(EMPTY_UPLOAD_FORM);
  const set = (change: Partial<UploadForm>) => setForm((f) => ({ ...f, ...change }));
  const series = groupModelSeries(list.data ?? []);
  const columns: Column<ModelRow>[] = [
    { key: 'ban', header: 'Phiên bản', render: (row) => <a href={href(`du-an/${projectId}/mo-hinh/${row.id}`)}>{versionText(row) === '—' ? row.ten : versionText(row)}</a> },
    { key: 'tep', header: 'Tệp', render: (row) => row.tep },
    { key: 'so', header: 'Phần tử đọc được', numeric: true, render: (row) => row.soPhanTu.toLocaleString('vi-VN') },
    { key: 'duyet', header: 'Ghi nhận duyệt', render: (row) => (row.trangThai ? MODEL_STATUS_LABELS[row.trangThai] ?? row.trangThai : '—') },
    { key: 'vong-doi', header: 'Vòng đời', render: (row) => <LifecycleBadges row={row} /> },
  ];
  return (
    <section>
      <Breadcrumb items={[{ label: 'Mô hình BIM' }]} />
      <PageHeader title="Mô hình BIM" />
      <Notice passive>Tải tệp IFC. Bộ xem 3D chỉ tải khi mở một mô hình, không nằm trong bó trang chính. Ghim tồn tại hoặc hỏi đáp lên phần tử, và gắn phần tử với công việc tiến độ.</Notice>
      <Notice passive tone="tin">
        Mỗi mô hình có các phiên bản theo chuỗi, đi qua bốn trạng thái: Đang soạn, Chia sẻ (gửi xem xét), Phát hành (đã ghi nhận duyệt theo văn bản), Lưu trữ (bị thay thế hoặc đã hủy).
        Chỉ bản Phát hành hiện hành được dùng thi công. Căn cứ TCVN 14177-1:2024 chưa đối chiếu (CHUA-DOI-CHIEU).
      </Notice>
      {canUpload && (
        <Card title={form.thayChoId ? 'Tải phiên bản mới' : 'Tải mô hình'}>
          <div className="ui-luoi-o">
            <SelectInput label="Thay cho mô hình" value={form.thayChoId} onChange={(event) => set({ thayChoId: event.target.value })} hint="Để trống nếu là mô hình mới. Chọn mô hình đã có để tải phiên bản mới của nó.">
              <option value="">— Mô hình mới —</option>
              {series.map((s) => <option key={s.chuoiId} value={s.phienBan[0]!.id}>{s.ten}</option>)}
            </SelectInput>
            <TextInput label="Tên mô hình" value={form.ten} onChange={(event) => set({ ten: event.target.value })} hint={form.thayChoId ? 'Để trống thì giữ tên cũ.' : undefined} />
            <TextInput label="Ký hiệu phiên bản" value={form.kyHieu} onChange={(event) => set({ kyHieu: event.target.value })} hint="Không bắt buộc, ví dụ A, B, 01." />
          </div>
          {form.thayChoId && <TextArea label="Nội dung thay đổi" value={form.noiDungThayDoi} onChange={(event) => set({ noiDungThayDoi: event.target.value })} />}
          <input aria-label="Tệp IFC" type="file" accept=".ifc,application/octet-stream" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setNamingNote(null); }} />
          <FileNameHint tenTep={file?.name ?? null} onRename={(name) => setFile((current) => (current ? renamedFile(current, name) : current))} />
          <ActionButton
            action={async () => {
              const result = await api.post<{ quyUocTen?: { canhBao: string | null; tenGoiY: string | null } | null }>(`/du-an/${projectId}/mo-hinh`, toUploadForm(file, form));
              setNamingNote(namingNoticeText(result.quyUocTen));
              setForm(EMPTY_UPLOAD_FORM);
              list.reload();
            }}
          >
            {form.thayChoId ? 'Tải phiên bản mới' : 'Tải lên'}
          </ActionButton>
          {namingNote && <Notice passive tone="cho">{namingNote}</Notice>}
        </Card>
      )}
      <Status state={list}>
        {() => (
          <>
            {series.length ? (
              series.map((s) => (
                <Card key={s.chuoiId} title={s.ten}>
                  <DataTable caption={`Phiên bản của ${s.ten}`} columns={columns} rows={s.phienBan} rowKey={(row) => row.id} empty={{ title: 'Chưa có phiên bản.' }} />
                </Card>
              ))
            ) : (
              <DataTable caption="Mô hình" columns={columns} rows={[]} rowKey={(row) => row.id} empty={{ title: 'Chưa có mô hình.', hint: 'Tải một tệp IFC của dự án giả lập.' }} />
            )}
            <BimClashSection projectId={projectId} models={list.data ?? []} />
          </>
        )}
      </Status>
    </section>
  );
}

/** VC-1e: thẻ vòng đời thông tin của một phiên bản mô hình — nhãn, chia sẻ, rút về / trả lại, ghi nhận duyệt, hủy, các phiên bản cùng chuỗi. */
function ModelLifecycleCard({ projectId, model, onDone }: { projectId: string; model: ModelDetail; onDone: () => void }) {
  const me = useLoad(() => api.get<{ id?: string }>('/toi'), []);
  const canEdit = usePermission('BAN_VE_SUA', projectId);
  const canApprove = usePermission('BAN_VE_DUYET', projectId);
  const [shareNote, setShareNote] = useState('');
  const [form, setForm] = useState<ApproveForm>(EMPTY_APPROVE_FORM);
  const set = (change: Partial<ApproveForm>) => setForm((f) => ({ ...f, ...change }));
  if (!model.trangThaiVongDoi) return null;
  const can = modelActions(model, { id: me.data?.id ?? null, canEdit, canApprove });
  const versionColumns: Column<ModelVersionBrief>[] = [
    { key: 'ban', header: 'Phiên bản', render: (v) => (v.id === model.id ? <strong>{versionText(v)} — đang xem</strong> : <a href={href(`du-an/${projectId}/mo-hinh/${v.id}`)}>{versionText(v)}</a>) },
    { key: 'luc', header: 'Tải lúc', render: (v) => formatDate(v.luc) },
    { key: 'duyet', header: 'Ghi nhận duyệt', render: (v) => MODEL_STATUS_LABELS[v.trangThai] ?? v.trangThai },
    { key: 'vong-doi', header: 'Vòng đời', render: (v) => <LifecycleBadges row={v} /> },
  ];
  return (
    <Card title={`Vòng đời thông tin — ${versionText(model)}`}>
      <p className="ui-thanh">
        {model.trangThai && <StatusBadge tone={model.trangThai === 'DA_DUYET' ? 'dat' : model.trangThai === 'HUY' ? 'nhap' : 'cho'}>{MODEL_STATUS_LABELS[model.trangThai] ?? model.trangThai}</StatusBadge>}
        <LifecycleBadges row={model} />
        {model.laBanHienHanh && <StatusBadge tone="tin">Bản hiện hành</StatusBadge>}
      </p>
      <p className="ui-chu-phu">
        Người tải: {model.nguoiLap ?? '—'}{model.noiDungThayDoi ? ` · Nội dung thay đổi: ${model.noiDungThayDoi}` : ''}
      </p>
      {model.trangThai === 'DA_DUYET' && (
        <p>Duyệt bởi {model.nguoiDuyet ?? '—'}, văn bản {model.vanBanDuyet ?? '—'}, ngày {model.ngayDuyet ? formatDate(model.ngayDuyet) : '—'}; người ghi nhận {model.nguoiGhiNhanDuyet ?? '—'}.</p>
      )}
      {model.trangThai === 'HUY' && <Notice passive>Phiên bản đã hủy. Lý do: {model.lyDoHuy ?? '—'}</Notice>}
      {model.trangThaiVongDoi === 'CHIA_SE' && (
        <Notice passive tone="cho" title="Đang chia sẻ để xem xét">
          Chia sẻ bởi {model.nguoiChiaSe ?? '—'}, {model.chiaSeLuc ? formatDate(model.chiaSeLuc) : '—'}{model.ghiChuChiaSe ? ` · ghi chú: ${model.ghiChuChiaSe}` : ''}. Chưa được dùng thi công cho tới khi ghi nhận duyệt (Phát hành).
        </Notice>
      )}
      {can.chiaSe && (
        <div className="ui-thanh">
          <TextInput label="Ghi chú khi chia sẻ" value={shareNote} onChange={(e) => setShareNote(e.target.value)} hint="Không bắt buộc." />
          <ActionButton variant="phu" action={async () => api.post(`/mo-hinh/${model.id}/chia-se`, shareNote.trim() ? { ghiChu: shareNote.trim() } : {})} onDone={() => { setShareNote(''); onDone(); }}>
            Chia sẻ để xem xét
          </ActionButton>
        </div>
      )}
      {can.rutVe && <ReasonAction label="Lý do rút về Đang soạn" button="Rút về Đang soạn" send={(body) => api.post(`/mo-hinh/${model.id}/tra-ve-dang-soan`, body)} onDone={onDone} />}
      {can.traLai && <ReasonAction label="Lý do trả lại" button="Trả lại Đang soạn" send={(body) => api.post(`/mo-hinh/${model.id}/tra-ve-dang-soan`, body)} onDone={onDone} />}
      {can.baoKhongTuDuyet && (
        <Notice passive tone="cho" title="Bạn là người tải phiên bản này">
          Người tải bản điều chỉnh của mô hình không tự ghi nhận duyệt cho bản của mình. Cần người khác có quyền ghi nhận theo văn bản duyệt.
        </Notice>
      )}
      {can.ghiNhanDuyet && (
        <form onSubmit={(e) => e.preventDefault()} aria-label="Ghi nhận duyệt phiên bản mô hình">
          <div className="ui-luoi-o">
            <TextInput label="Người hoặc đơn vị duyệt" value={form.nguoiDuyet} onChange={(e) => set({ nguoiDuyet: e.target.value })} />
            <TextInput label="Số văn bản duyệt" value={form.vanBanDuyet} onChange={(e) => set({ vanBanDuyet: e.target.value })} />
            <DateInput label="Ngày duyệt" value={form.ngayDuyet} onChange={(e) => set({ ngayDuyet: e.target.value })} />
          </div>
          <ActionButton action={async () => api.post(`/mo-hinh/${model.id}/ghi-nhan-duyet`, toApprovePayload(form))} onDone={() => { setForm(EMPTY_APPROVE_FORM); onDone(); }}>
            Ghi nhận duyệt
          </ActionButton>
        </form>
      )}
      {can.huy && <ReasonAction label="Lý do hủy phiên bản" button="Hủy phiên bản" variant="nguy-hiem" send={(body) => api.post(`/mo-hinh/${model.id}/huy`, body)} onDone={onDone} />}
      {model.cacPhienBan && model.cacPhienBan.length > 0 && (
        <DataTable caption="Các phiên bản cùng mô hình" columns={versionColumns} rows={[...model.cacPhienBan].sort((a, b) => b.thuTu - a.thuTu)} rowKey={(v) => v.id} empty={{ title: 'Chưa có phiên bản.' }} />
      )}
    </Card>
  );
}

export function BimModelPage({ projectId, modelId }: { projectId: string; modelId: string }) {
  const detail = useLoad(() => api.get<ModelDetail>(`/mo-hinh/${modelId}`), [modelId]);
  const [expressId, setExpressId] = useState<number | null>(null);
  const [issueId, setIssueId] = useState('');
  const [taskId, setTaskId] = useState('');
  const [showViewer, setShowViewer] = useState(false);
  // SX-9: bảng màu tiến độ cho bộ xem (null = màu theo tệp IFC).
  const [progressColors, setProgressColors] = useState<Map<number, string> | null>(null);
  const issues = useLoad(() => api.get<{ id: string; so: string; tieuDe: string }[]>(`/du-an/${projectId}/ton-tai`).catch(() => []), [projectId]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Mô hình BIM', href: href(`du-an/${projectId}/mo-hinh`) }, { label: 'Chi tiết' }]} />
      <Status state={detail}>
        {(model) => (
          <>
            <PageHeader title={model.ten} actions={<ButtonLink href={href(`du-an/${projectId}/mo-hinh`)}>Danh sách</ButtonLink>} />
            {model.cat && <Notice tone="cho">Chỉ mục chỉ giữ 5.000 phần tử đầu đọc được theo dòng. Bộ xem vẫn mở cả tệp.</Notice>}
            <ModelLifecycleCard projectId={projectId} model={model} onDone={detail.reload} />
            {/* VC-8: so sánh với phiên bản khác cùng mô hình. */}
            <BimDiffSection model={model} />
            <Card title="Phần tử">
              <label>
                Chọn phần tử
                <select aria-label="Phần tử IFC" value={expressId ?? ''} onChange={(event) => setExpressId(event.target.value ? Number(event.target.value) : null)}>
                  <option value="">—</option>
                  {model.phanTu.map((item) => (
                    <option key={item.expressId} value={item.expressId}>
                      #{item.expressId} {item.type} {item.name ?? item.globalId ?? ''}
                    </option>
                  ))}
                </select>
              </label>
              {expressId !== null && <p>Đang chọn: <strong>{elementName(model.phanTu.find((item) => item.expressId === expressId), expressId)}</strong> (#{expressId}).</p>}
              <div className="ui-thanh">
                <SelectInput label="Tồn tại" value={issueId} onChange={(event) => setIssueId(event.target.value)}>
                  <option value="">—</option>
                  {(issues.data ?? []).map((issue) => (
                    <option key={issue.id} value={issue.id}>
                      {issue.so} {issue.tieuDe}
                    </option>
                  ))}
                </SelectInput>
                <ActionButton
                  action={async () => {
                    if (expressId === null) throw new Error('Hãy chọn một phần tử.');
                    if (!issueId) throw new Error('Hãy chọn một tồn tại.');
                    const element = model.phanTu.find((item) => item.expressId === expressId);
                    await api.post(`/mo-hinh/${modelId}/ghim`, { loai: 'TON_TAI', expressId, globalId: element?.globalId ?? null, tonTaiId: issueId });
                    detail.reload();
                  }}
                >
                  Ghim tồn tại
                </ActionButton>
              </div>
              <div className="ui-thanh">
                <TextInput label="Mã công việc tiến độ" value={taskId} onChange={(event) => setTaskId(event.target.value)} hint="Mã công việc trên bản tiến độ của cùng dự án." />
                <ActionButton
                  action={async () => {
                    if (expressId === null) throw new Error('Hãy chọn một phần tử.');
                    if (!taskId.trim()) throw new Error('Hãy nhập mã công việc tiến độ.');
                    const element = model.phanTu.find((item) => item.expressId === expressId);
                    await api.post(`/mo-hinh/${modelId}/gan-tien-do`, { expressId, globalId: element?.globalId ?? null, congViecId: taskId.trim() });
                    detail.reload();
                  }}
                >
                  Gắn tiến độ
                </ActionButton>
              </div>
              {model.ghim.length > 0 && (
                <ul>
                  {model.ghim.map((pin) => (
                    <li key={pin.id}>
                      #{pin.expressId} —{' '}
                      {pin.tonTaiId ? <a href={href(`du-an/${projectId}/hien-truong/ton-tai/${pin.tonTaiId}`)}>{pin.tieuDe}</a> : pin.tieuDe} ({pin.loai}, {pin.trangThai})
                      {pin.ghiChu ? <span className="ui-chu-nho"> · {pin.ghiChu}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
              {model.ganTienDo.length > 0 && (
                <ul>
                  {model.ganTienDo.map((link) => (
                    <li key={link.id}>
                      #{link.expressId} — {link.tenCongViec}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <BimProgressSection modelId={modelId} onColors={setProgressColors} />
            <Card title="Xem trong trình duyệt">
              {!showViewer && (
                <ActionButton action={async () => setShowViewer(true)}>Mở bộ xem 3D</ActionButton>
              )}
              {showViewer && (
                <Suspense fallback={<p>Đang tải bộ xem…</p>}>
                  <IfcViewport modelId={modelId} onPick={setExpressId} colors={progressColors} selectedId={expressId} nameOf={(id) => elementName(model.phanTu.find((item) => item.expressId === id), id)} />
                </Suspense>
              )}
              {!getToken() && <Notice passive>Chưa có phiên đăng nhập trong bộ nhớ thì bộ xem không tải được tệp.</Notice>}
            </Card>
          </>
        )}
      </Status>
    </section>
  );
}
