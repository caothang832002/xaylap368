// M10-2 (docs/46 mục M10): màn hình đề trình hồ sơ, hỏi đáp kỹ thuật, tồn tại hiện trường của dự án — dùng được trên máy tính và
// điện thoại (chụp ảnh tồn tại, ảnh sau sửa ngay trên điện thoại).
// Giao diện KHÔNG tự quyết quá hạn, quyền hay luồng: cờ quá hạn, "được trình lại", "người mở không tự đóng" (IAM-02) là của máy
// chủ; nút chỉ ẩn bớt theo quyền cho gọn, máy chủ vẫn là nơi từ chối. Trình lại là thêm vòng mới, các vòng cũ hiện nguyên.
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { EvidencePhotos } from '../evidence/EvidencePhotos';
import { FileNameHint, renamedFile } from '../files/FileNameHint';
import { namingNoticeText, type FileNameCheck } from '../../../server/src/completion/file-naming';
import { ClipboardList, MessageCircleQuestion, TriangleAlert, Wrench } from 'lucide-react';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, Collapsible, DataTable, DateInput, Field, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Table, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import { ObjectChatActions } from '../chat/ObjectChatActions';
import { EvidenceBanner, readEvidencePrefill } from '../chat/evidence-prefill';
import { PhotoLabelSuggest } from '../ai/PhotoLabelSuggest';
import { flattenWbs, type WbsNode } from '../diary/model';
import { loadProjectHeader } from '../external/model';
import {
  EMPTY_ANSWER_FORM, EMPTY_IMPACT_FORM, EMPTY_ISSUE_FORM, EMPTY_RESPOND_FORM, EMPTY_RFI_FORM, EMPTY_ROUND_FORM, EMPTY_SUBMITTAL_FORM, FIELDWORK_TABS, HISTORY_LABELS, impactText, ISSUE_KIND_LABELS, ISSUE_KIND_OF_LABEL_GROUP, ISSUE_SEVERITY_LABELS,
  ISSUE_SEVERITY_TONE, ISSUE_STATUS_LABELS, ISSUE_STATUS_TONE, issueToForm, overdueText, requiredReason, RFI_STATUS_LABELS, RFI_STATUS_TONE, SUBMITTAL_KIND_LABELS, SUBMITTAL_RESULT_LABELS, SUBMITTAL_STATUS_LABELS,
  SUBMITTAL_STATUS_TONE, submittalToForm, toAnswerPayload, toImpactPayload, toIssuePayload, toRespondPayload, toRfiPayload, toRoundPayload, toSubmittalPayload,
  type AnswerForm, type FieldworkTab, type HistoryRow, type ImpactChoice, type ImpactForm, type Issue, type IssueForm, type IssueHeader, type RespondForm, type Rfi, type RfiForm, type RfiHeader, type RoundForm, type Submittal,
  type SubmittalDraftForm, type SubmittalHeader,
} from '../fieldwork/model';
import { PartyDots, PartyListView, PartyStatusLabels, PartyStatusPanel, rowParties, usePartyBoard } from '../fieldwork/PartyStatus';
import { formatDate } from '../format';
import { AssignWorkButton } from '../work/AssignWorkButton';
import { canUpgrade } from '../quality/ncr-model';
import { TrailLink } from '../audit/TrailLink';
import { href } from '../router';
import { goTo } from './CreateForms';
import { UpgradeNcrDialog } from './QualityNcr';

type MeInfo = Me & { id?: string };

/** Quyền và "có phải người lập không" của người đang xem ở dự án này. Chưa tải được thì cứ hiện nút; máy chủ sẽ từ chối. */
export function useAccess(projectId: string) {
  const me = useLoad(() => api.get<MeInfo>('/toi'), []);
  return {
    can: (permission: string) => (me.data ? canDo(me.data, permission, projectId) : true),
    isMe: (userId: string | null) => (me.data?.id ? me.data.id === userId : true),
    // M8-8: tài khoản ngoài của bên giám sát tự trả lời bằng tài khoản của mình (không phải "ghi nhận hộ").
    external: me.data?.taiKhoanNgoai === true,
    // M31-7: nút NCR chỉ hiện sau khi đã biết người dùng. `can` vẫn hiện nút khi chưa tải, như trước.
    loaded: me.data !== null,
    meId: me.data?.id ?? null,
  };
}

const overdueBadge = (row: { quaHan: boolean; soNgayQuaHan: number }) => (row.quaHan ? <StatusBadge tone="loi">{overdueText(row)}</StatusBadge> : null);
const dateTime = (value: string | null) => (value ? `${formatDate(value)} ${new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : '—');

/** Trang đề trình, hỏi đáp, tồn tại của dự án. Ai xem được dự án thì xem được cả ba thẻ. */
// M8-8 `external`: tài khoản ngoài lấy tên dự án từ danh sách dự án được mời (đường dẫn chi tiết dự án không mở cho họ). Nút lập,
// sửa, đóng vốn đã ẩn theo quyền; bên giám sát chỉ có quyền trả lời đề trình, hỏi đáp.
export function FieldworkProjectPage({ projectId, tab, itemId, external = false }: { projectId: string; tab: FieldworkTab; itemId: string | null; external?: boolean }) {
  const project = useLoad(() => loadProjectHeader(projectId, external), [projectId, external]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Đề trình, tồn tại' }]} />
      <PageHeader
        title={`Đề trình, hỏi đáp, tồn tại${project.data ? ` — ${project.data.name}` : ''}`}
        actions={
          !external ? (
            <ButtonLink variant="phu" href={href(`bang-dieu-hanh-ky-thuat/${projectId}`)}>
              Bảng điều hành kỹ thuật
            </ButtonLink>
          ) : undefined
        }
      />
      <Tabs label="Các phần của đề trình, hỏi đáp, tồn tại" active={tab} items={FIELDWORK_TABS.map(([code, text]) => ({ id: code, label: text, href: href(`du-an/${projectId}/hien-truong/${code}`) }))} />
      {tab === 'de-trinh' && <SubmittalsTab projectId={projectId} itemId={itemId} />}
      {tab === 'hoi-dap' && <RfisTab projectId={projectId} itemId={itemId} />}
      {tab === 'ton-tai' && <IssuesTab projectId={projectId} itemId={itemId} />}
    </section>
  );
}

// ---------------------------------------------------------------- Dùng chung: tệp, lịch sử, ô hạng mục

interface AttachmentRow {
  id: string;
  fileName: string;
  createdAt: string;
}

/** Tệp, ảnh của một đối tượng: ai xem được thì tải về được; người có quyền thì đính kèm. `photo`: mở máy ảnh trên điện thoại. */
export function Files(props: { title: string; entityType: string; entityId: string; canAdd: boolean; addLabel: string; photo?: boolean; onChange?: () => void }) {
  // M22-6b: ảnh hiện trường (tồn tại, ảnh sau sửa) dùng thành phần ảnh có dấu — chụp trong ứng dụng, mã băm, cảnh báo.
  if (props.photo) {
    return <EvidencePhotos title={props.title} doiTuong={props.entityType} doiTuongId={props.entityId} canAdd={props.canAdd} emptyText="Chưa có ảnh." onChange={props.onChange} />;
  }
  return <PlainFiles {...props} />;
}

function PlainFiles({ title, entityType, entityId, canAdd, addLabel, photo = false, onChange }: { title: string; entityType: string; entityId: string; canAdd: boolean; addLabel: string; photo?: boolean; onChange?: () => void }) {
  const files = useLoad(() => api.get<AttachmentRow[]>(`/tep?doiTuong=${entityType}&doiTuongId=${entityId}`), [entityType, entityId]);
  const [file, setFile] = useState<File | null>(null);
  const [round, setRound] = useState(0);
  const [namingNote, setNamingNote] = useState<string | null>(null);
  return (
    <div role="group" aria-label={title}>
      <strong>{title}</strong>
      <Status state={files}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="ui-chu-phu">Chưa có tệp nào.</p>
          ) : (
            <ul className="ui-ds-gon">
              {rows.map((f) => (
                <li key={f.id}>
                  <Button variant="chu" small onClick={() => void downloadFile(`/tep/${f.id}`, f.fileName)}>
                    {f.fileName}
                  </Button>{' '}
                  <span className="ui-chu-phu ui-chu-nho">{formatDate(f.createdAt)}</span>
                </li>
              ))}
            </ul>
          )
        }
      </Status>
      {canAdd && (
        <div className="ui-thanh">
          <Field label={addLabel}>
            {/* key đổi sau mỗi lần tải lên để ô chọn tệp trống lại */}
            <input key={round} type="file" accept={photo ? 'image/*' : undefined} capture={photo ? 'environment' : undefined} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setNamingNote(null); }} />
          </Field>
          <FileNameHint tenTep={file?.name ?? null} onRename={(name) => setFile((current) => (current ? renamedFile(current, name) : current))} />
          <ActionButton
            variant="phu"
            action={() => {
              if (!file) return Promise.reject(new Error('Chưa chọn tệp.'));
              const form = new FormData();
              form.append('tep', file);
              form.append('doiTuong', entityType);
              form.append('doiTuongId', entityId);
              return api.upload<{ quyUocTen?: FileNameCheck | null }>('/tep', form);
            }}
            onDone={(result) => {
              setNamingNote(namingNoticeText((result as { quyUocTen?: FileNameCheck | null } | undefined)?.quyUocTen));
              setFile(null);
              setRound((n) => n + 1);
              files.reload();
              onChange?.();
            }}
          >
            Tải lên
          </ActionButton>
          {namingNote && <Notice passive tone="cho">{namingNote}</Notice>}
        </div>
      )}
    </div>
  );
}

function History({ rows }: { rows: HistoryRow[] }) {
  return (
    <Collapsible title="Lịch sử thao tác">
      <ul className="ui-ds-gon">
        {rows.map((h, i) => (
          <li key={i}>
            {dateTime(h.luc)} — {HISTORY_LABELS[h.thaoTac] ?? h.thaoTac}
            {h.nguoi ? ` — ${h.nguoi}` : ''}
            {h.ghiChu ? `: ${h.ghiChu}` : ''}
          </li>
        ))}
      </ul>
    </Collapsible>
  );
}

export function useWbsOptions(projectId: string) {
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`).catch(() => [] as WbsNode[]), [projectId]);
  return flattenWbs(wbs.data ?? []);
}

export function WbsSelect({ label, value, onChange, nodes }: { label: string; value: string; onChange: (id: string) => void; nodes: { id: string; label: string }[] }) {
  return (
    <SelectInput label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Không ghi hạng mục</option>
      {value && !nodes.some((n) => n.id === value) && <option value={value}>(hạng mục đang gắn)</option>}
      {nodes.map((n) => (
        <option key={n.id} value={n.id}>
          {n.label}
        </option>
      ))}
    </SelectInput>
  );
}

export const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([code, text]) => (
    <option key={code} value={code}>
      {text}
    </option>
  ));

/** Ô nhập lý do rồi gửi (hủy, trả lại): không dùng hộp thoại của trình duyệt để dùng được trên điện thoại. */
export function ReasonAction({ label, button, variant = 'phu', send, onDone }: { label: string; button: string; variant?: 'phu' | 'nguy-hiem'; send: (body: { lyDo: string }) => Promise<unknown>; onDone: () => void }) {
  const [text, setText] = useState('');
  return (
    <div className="ui-thanh">
      <TextInput label={label} value={text} onChange={(e) => setText(e.target.value)} />
      <ActionButton variant={variant} action={async () => send(requiredReason(text, label.charAt(0).toLowerCase() + label.slice(1)))} onDone={onDone}>
        {button}
      </ActionButton>
    </div>
  );
}

// ---------------------------------------------------------------- Đề trình hồ sơ

export function SubmittalsTab({ projectId, itemId }: { projectId: string; itemId: string | null }) {
  const list = useLoad(() => api.get<SubmittalHeader[]>(`/du-an/${projectId}/de-trinh`), [projectId]);
  const access = useAccess(projectId);
  const parties = usePartyBoard(projectId, 'DE_TRINH');
  const columns: Column<SubmittalHeader>[] = [
    { key: 'so', header: 'Số', render: (r) => <a href={href(`du-an/${projectId}/hien-truong/de-trinh/${r.id}`)}>{r.so}</a> },
    { key: 'tieu-de', header: 'Tiêu đề', wide: true, render: (r) => r.tieuDe },
    { key: 'loai', header: 'Loại', render: (r) => SUBMITTAL_KIND_LABELS[r.loai] ?? r.loai },
    { key: 'nguoi-nhan', header: 'Người nhận', render: (r) => r.nguoiNhan },
    { key: 'vong', header: 'Vòng', numeric: true, render: (r) => r.soVong || '—' },
    { key: 'han', header: 'Hạn trả lời', render: (r) => formatDate(r.hanTraLoi) },
    { key: 'trang-thai', header: 'Trạng thái', render: (r) => <>{<StatusBadge tone={SUBMITTAL_STATUS_TONE[r.trangThai] ?? 'nhap'}>{SUBMITTAL_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge>} {overdueBadge(r)}</> },
    { key: 'trang-thai-ben', header: 'Trạng thái các bên', render: (r) => <PartyStatusLabels current={rowParties(parties.ready, parties.byId, r.id)} /> },
  ];
  return (
    <>
      {itemId && <SubmittalDetail key={itemId} id={itemId} projectId={projectId} onChange={list.reload} onPartyChange={parties.reload} />}
      {!itemId && access.can('DE_TRINH_LAP') && <SubmittalCreateForm projectId={projectId} />}
      <Status state={list}>
        {(rows) => (
          <>
            {!itemId && (
              <KpiRow>
                <Kpi label="Đang chờ trả lời" value={rows.filter((r) => r.trangThai === 'CHO_TRA_LOI').length} tone="cho" icon={<ClipboardList />} />
                <Kpi label="Chờ trả lời quá hạn" value={rows.filter((r) => r.quaHan).length} tone={rows.some((r) => r.quaHan) ? 'loi' : 'dat'} icon={<TriangleAlert />} />
                <Kpi label="Cần trình lại" value={rows.filter((r) => r.trangThai === 'TRINH_LAI' || r.trangThai === 'KHONG_CHAP_THUAN').length} tone="tin" note="bị yêu cầu trình lại hoặc không chấp thuận" />
              </KpiRow>
            )}
            <PartyListView
              rows={rows}
              ready={parties.ready}
              byId={parties.byId}
              blocked={parties.blocked}
              error={parties.error}
              statusOrder={Object.keys(SUBMITTAL_STATUS_LABELS)}
              statusLabel={(status) => SUBMITTAL_STATUS_LABELS[status] ?? status}
              noun="đề trình"
              boardLabel="Đề trình theo trạng thái"
              caption="Đề trình hồ sơ của công trình"
              columns={columns}
              rowTone={(r) => (r.quaHan ? 'loi' : r.trangThai === 'CHO_TRA_LOI' ? 'cho' : undefined)}
              empty={{ title: 'Chưa có đề trình nào.', hint: 'Kỹ thuật lập đề trình biện pháp thi công, vật liệu, bản vẽ, thầu phụ gửi tư vấn giám sát, chủ đầu tư; quá hạn trả lời sẽ vào bảng nhắc hạn.' }}
              emptyFilter={{ title: 'Không có đề trình khớp bộ lọc trạng thái bên.' }}
              renderCard={(r) => (
                <a className="ui-the ui-the-chon" href={href(`du-an/${projectId}/hien-truong/de-trinh/${r.id}`)}>
                  <strong>{r.so}</strong>
                  <div>{r.tieuDe}</div>
                  <PartyDots current={rowParties(parties.ready, parties.byId, r.id)} />
                </a>
              )}
            />
          </>
        )}
      </Status>
    </>
  );
}

function SubmittalFields({ form, set, projectId, edit = false }: { form: SubmittalDraftForm; set: (change: Partial<SubmittalDraftForm>) => void; projectId: string; edit?: boolean }) {
  const nodes = useWbsOptions(projectId);
  const suffix = edit ? ' (sửa)' : '';
  return (
    <div className="ui-luoi-o">
      <SelectInput label={`Loại đề trình${suffix}`} value={form.loai} onChange={(e) => set({ loai: e.target.value })}>
        <option value="">Chọn loại</option>
        {options(SUBMITTAL_KIND_LABELS)}
      </SelectInput>
      <TextInput label={`Tiêu đề đề trình${suffix}`} value={form.tieuDe} onChange={(e) => set({ tieuDe: e.target.value })} />
      <TextInput label={`Người nhận${suffix}`} value={form.nguoiNhan} onChange={(e) => set({ nguoiNhan: e.target.value })} hint="Tư vấn giám sát, chủ đầu tư… (ghi tên đơn vị hoặc người nhận)." />
      <WbsSelect label={`Hạng mục${suffix}`} value={form.hangMucId} onChange={(hangMucId) => set({ hangMucId })} nodes={nodes} />
    </div>
  );
}

function SubmittalCreateForm({ projectId }: { projectId: string }) {
  const [prefill] = useState(() => readEvidencePrefill('DE_TRINH', projectId));
  const [form, setForm] = useState<SubmittalDraftForm>(prefill ? { ...EMPTY_SUBMITTAL_FORM, tieuDe: prefill.tieuDe } : EMPTY_SUBMITTAL_FORM);
  return (
    <Collapsible title="Lập đề trình" defaultOpen={Boolean(prefill)}>
      <form onSubmit={(e) => e.preventDefault()}>
        <EvidenceBanner prefill={prefill} />
        <SubmittalFields form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} projectId={projectId} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.post<{ id: string }>(`/du-an/${projectId}/de-trinh`, toSubmittalPayload(form))} onDone={(created) => goTo(`du-an/${projectId}/hien-truong/de-trinh/${(created as { id: string }).id}`)}>
            Lưu nháp đề trình
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Lưu nháp xong thì đính kèm hồ sơ, ghi nội dung và hạn trả lời rồi bấm Trình.</span>
        </div>
      </form>
    </Collapsible>
  );
}

function RoundForm({ title, contentLabel, button, send, onDone }: { title: string; contentLabel: string; button: string; send: (body: { noiDung: string; hanTraLoi: string }) => Promise<unknown>; onDone: () => void }) {
  const [form, setForm] = useState<RoundForm>(EMPTY_ROUND_FORM);
  return (
    <Card title={title}>
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <TextArea label={contentLabel} value={form.noiDung} onChange={(e) => setForm({ ...form, noiDung: e.target.value })} />
          <DateInput label="Hạn trả lời" value={form.hanTraLoi} onChange={(e) => setForm({ ...form, hanTraLoi: e.target.value })} hint="Quá hạn này mà chưa có trả lời thì vào bảng nhắc hạn." />
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => send(toRoundPayload(form, contentLabel.charAt(0).toLowerCase() + contentLabel.slice(1)))} onDone={onDone}>
            {button}
          </ActionButton>
        </div>
      </form>
    </Card>
  );
}

function SubmittalDetail({ id, projectId, onChange, onPartyChange }: { id: string; projectId: string; onChange: () => void; onPartyChange: () => void }) {
  const detail = useLoad(() => api.get<Submittal>(`/de-trinh/${id}`), [id]);
  const access = useAccess(projectId);
  const done = () => {
    detail.reload();
    onChange();
  };
  return (
    <Status state={detail}>
      {(s) => {
        const last = s.vong.at(-1) ?? null;
        const owner = access.isMe(s.nguoiLapId);
        const canCreate = access.can('DE_TRINH_LAP');
        const canRespond = access.can('DE_TRINH_TRA_LOI');
        const cancellable = owner && canCreate && !['CHAP_THUAN', 'CHAP_THUAN_CO_Y_KIEN', 'HUY'].includes(s.trangThai);
        return (
          <Card
            title={`Đề trình ${s.so} — ${s.tieuDe}`}
            actions={
              <>
                <AssignWorkButton projectId={projectId} loai="DE_TRINH" ma={s.id} nhan={`Đề trình ${s.so} — ${s.tieuDe}`} />
                <TrailLink loai="de-trinh" id={s.id} />
                <ObjectChatActions loai="DE_TRINH" ma={s.id} />
                <StatusBadge tone={SUBMITTAL_STATUS_TONE[s.trangThai] ?? 'nhap'}>{SUBMITTAL_STATUS_LABELS[s.trangThai] ?? s.trangThai}</StatusBadge> <a href={href(`du-an/${projectId}/hien-truong/de-trinh`)}>Đóng</a>
              </>
            }
          >
            <p className="ui-chu-phu">
              {SUBMITTAL_KIND_LABELS[s.loai] ?? s.loai} · gửi {s.nguoiNhan} · người lập {s.nguoiLap ?? '—'} · {s.soVong ? `đã trình ${s.soVong} vòng` : 'chưa trình'}
            </p>
            {s.quaHan && (
              <Notice passive tone="loi" title={`Chờ trả lời ${overdueText(s)}`}>
                Hạn trả lời vòng {last?.vong} là {formatDate(s.hanTraLoi)}. Việc này đang nằm trong bảng nhắc hạn.
              </Notice>
            )}
            {s.trangThai === 'HUY' && <Notice passive>Đề trình đã hủy. Lý do: {s.lyDoHuy ?? '—'}</Notice>}
            {s.vong.length > 0 && (
              <Table aria-label={`Các vòng trình của đề trình ${s.so}`}>
                <thead>
                  <tr>
                    <th>Vòng</th>
                    <th>Nội dung trình</th>
                    <th>Người trình</th>
                    <th>Hạn trả lời</th>
                    <th>Kết quả</th>
                    <th>Ý kiến</th>
                    <th>Người trả lời</th>
                  </tr>
                </thead>
                <tbody>
                  {s.vong.map((r) => (
                    <tr key={r.id}>
                      <td>{r.vong}</td>
                      <td>{r.noiDung}</td>
                      <td>
                        {r.nguoiTrinh ?? '—'}
                        <br />
                        <span className="ui-chu-phu ui-chu-nho">{formatDate(r.trinhLuc)}</span>
                      </td>
                      <td>{formatDate(r.hanTraLoi)}</td>
                      <td>{r.ketQua ? (SUBMITTAL_RESULT_LABELS[r.ketQua] ?? r.ketQua) : <span className="ui-chu-phu">chờ trả lời</span>}</td>
                      <td>{r.yKien ?? '—'}</td>
                      <td>
                        {r.ketQua ? (r.nguoiTraLoi ?? r.nguoiGhiNhan ?? '—') : '—'}
                        {r.ketQua && r.nguoiTraLoi && r.nguoiGhiNhan && (
                          <>
                            <br />
                            <span className="ui-chu-phu ui-chu-nho">ghi nhận: {r.nguoiGhiNhan}</span>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            <Files title="Hồ sơ đính kèm của đề trình" entityType="Submittal" entityId={s.id} canAdd={(canCreate || canRespond) && s.trangThai !== 'HUY'} addLabel="Chọn tệp hồ sơ" />
            {s.vong.map((r) => (
              <Files key={r.id} title={`Tệp của vòng ${r.vong}`} entityType="SubmittalRound" entityId={r.id} canAdd={(canCreate || canRespond) && r.id === last?.id && s.trangThai !== 'HUY'} addLabel={`Chọn tệp cho vòng ${r.vong}`} />
            ))}
            {s.trangThai === 'NHAP' && owner && canCreate && (
              <>
                <RoundForm title="Trình hồ sơ" contentLabel="Nội dung trình" button="Trình" send={(body) => api.post(`/de-trinh/${s.id}/gui`, body)} onDone={done} />
                <SubmittalEditForm key={`${s.loai}-${s.tieuDe}-${s.nguoiNhan}-${s.hangMucId}`} s={s} onDone={done} />
              </>
            )}
            {s.trangThai === 'CHO_TRA_LOI' && canRespond && last && <RespondCard s={s} selfRecorded={access.isMe(last.nguoiTrinhId)} external={access.external} onDone={done} />}
            {s.duocTrinhLai && canCreate && (
              <RoundForm title={`Trình lại (vòng ${s.soVong + 1})`} contentLabel="Nội dung trình lại" button="Trình lại" send={(body) => api.post(`/de-trinh/${s.id}/trinh-lai`, body)} onDone={done} />
            )}
            {s.duocTrinhLai && <p className="ui-chu-phu ui-chu-nho">Trình lại là thêm vòng mới; các vòng trước giữ nguyên nội dung, kết quả và tệp.</p>}
            {cancellable && <ReasonAction label="Lý do hủy đề trình" button="Hủy đề trình" send={(body) => api.post(`/de-trinh/${s.id}/huy`, body)} onDone={done} />}
            <PartyStatusPanel projectId={projectId} objectType="DE_TRINH" objectId={s.id} onChange={onPartyChange} />
            <History rows={s.lichSu} />
          </Card>
        );
      }}
    </Status>
  );
}

function SubmittalEditForm({ s, onDone }: { s: Submittal; onDone: () => void }) {
  const [form, setForm] = useState<SubmittalDraftForm>(() => submittalToForm(s));
  return (
    <Collapsible title="Sửa đề trình nháp">
      <form onSubmit={(e) => e.preventDefault()}>
        <SubmittalFields edit form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} projectId={s.projectId} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/de-trinh/${s.id}`, toSubmittalPayload(form))} onDone={onDone}>
            Lưu đề trình đã sửa
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

function RespondCard({ s, selfRecorded, external = false, onDone }: { s: Submittal; selfRecorded: boolean; external?: boolean; onDone: () => void }) {
  const [form, setForm] = useState<RespondForm>(EMPTY_RESPOND_FORM);
  const set = (change: Partial<RespondForm>) => setForm((f) => ({ ...f, ...change }));
  return (
    <Card title={external ? `Trả lời vòng ${s.soVong}` : `Ghi nhận trả lời vòng ${s.soVong}`}>
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <SelectInput label="Kết quả trả lời" value={form.ketQua} onChange={(e) => set({ ketQua: e.target.value })}>
            <option value="">Chọn kết quả</option>
            {options(SUBMITTAL_RESULT_LABELS)}
          </SelectInput>
          <TextArea label={external ? 'Ý kiến' : 'Ý kiến của bên nhận'} value={form.yKien} onChange={(e) => set({ yKien: e.target.value })} hint='Bắt buộc khi kết quả không phải "chấp thuận".' />
          {!external && <TextInput label="Tên người trả lời của bên nhận" value={form.nguoiTraLoi} onChange={(e) => set({ nguoiTraLoi: e.target.value })} hint={selfRecorded ? 'Bạn là người trình vòng này: bắt buộc ghi tên người trả lời.' : 'Ghi khi bạn ghi nhận hộ theo văn bản trả lời.'} />}
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.post(`/de-trinh/${s.id}/tra-loi`, toRespondPayload(form, selfRecorded))} onDone={onDone}>
            {external ? 'Gửi trả lời' : 'Ghi nhận trả lời'}
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Nên đính kèm văn bản trả lời vào tệp của vòng {s.soVong} trước khi {external ? 'gửi' : 'ghi nhận'}.</span>
        </div>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------- Hỏi đáp kỹ thuật

export function RfisTab({ projectId, itemId }: { projectId: string; itemId: string | null }) {
  const list = useLoad(() => api.get<RfiHeader[]>(`/du-an/${projectId}/hoi-dap`), [projectId]);
  const access = useAccess(projectId);
  const columns: Column<RfiHeader>[] = [
    { key: 'so', header: 'Số', render: (r) => <a href={href(`du-an/${projectId}/hien-truong/hoi-dap/${r.id}`)}>{r.so}</a> },
    { key: 'tieu-de', header: 'Câu hỏi', wide: true, render: (r) => r.tieuDe },
    { key: 'ban-ve', header: 'Bản vẽ, vị trí', render: (r) => [r.banVe, r.viTri].filter(Boolean).join(' · ') || '—' },
    { key: 'nguoi', header: 'Người trả lời', render: (r) => r.nguoiTraLoi },
    { key: 'han', header: 'Hạn trả lời', render: (r) => formatDate(r.hanTraLoi) },
    { key: 'anh-huong', header: 'Ảnh hưởng chi phí · tiến độ', render: (r) => `${impactText(r.anhHuongChiPhi)} · ${impactText(r.anhHuongTienDo)}` },
    { key: 'trang-thai', header: 'Trạng thái', render: (r) => <>{<StatusBadge tone={RFI_STATUS_TONE[r.trangThai] ?? 'nhap'}>{RFI_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge>} {overdueBadge(r)}</> },
  ];
  return (
    <>
      {itemId && <RfiDetail key={itemId} id={itemId} projectId={projectId} onChange={list.reload} />}
      {!itemId && access.can('DE_TRINH_LAP') && <RfiCreateForm projectId={projectId} />}
      <Status state={list}>
        {(rows) => (
          <>
            {!itemId && (
              <KpiRow>
                <Kpi label="Đang chờ trả lời" value={rows.filter((r) => r.trangThai === 'CHO_TRA_LOI').length} tone="cho" icon={<MessageCircleQuestion />} />
                <Kpi label="Chờ trả lời quá hạn" value={rows.filter((r) => r.quaHan).length} tone={rows.some((r) => r.quaHan) ? 'loi' : 'dat'} icon={<TriangleAlert />} />
                <Kpi label="Có ảnh hưởng chi phí hoặc tiến độ" value={rows.filter((r) => r.trangThai !== 'HUY' && (r.anhHuongChiPhi || r.anhHuongTienDo)).length} tone="tin" note="để xem xét phát sinh" />
              </KpiRow>
            )}
            <DataTable
              caption="Hỏi đáp kỹ thuật của công trình"
              columns={columns}
              rows={rows}
              rowKey={(r) => r.id}
              rowTone={(r) => (r.quaHan ? 'loi' : r.trangThai === 'CHO_TRA_LOI' ? 'cho' : undefined)}
              empty={{ title: 'Chưa có câu hỏi kỹ thuật nào.', hint: 'Kỹ thuật hỏi tư vấn thiết kế, tư vấn giám sát về bản vẽ, chỉ dẫn; quá hạn trả lời sẽ vào bảng nhắc hạn.' }}
            />
          </>
        )}
      </Status>
    </>
  );
}

function RfiCreateForm({ projectId }: { projectId: string }) {
  const [prefill] = useState(() => readEvidencePrefill('HOI_DAP', projectId));
  const [form, setForm] = useState<RfiForm>(prefill ? { ...EMPTY_RFI_FORM, tieuDe: prefill.tieuDe, cauHoi: prefill.noiDung } : EMPTY_RFI_FORM);
  const set = (change: Partial<RfiForm>) => setForm((f) => ({ ...f, ...change }));
  const nodes = useWbsOptions(projectId);
  return (
    <Collapsible title="Lập câu hỏi kỹ thuật" defaultOpen={Boolean(prefill)}>
      <form onSubmit={(e) => e.preventDefault()}>
        <EvidenceBanner prefill={prefill} />
        <div className="ui-luoi-o">
          <TextInput label="Tiêu đề câu hỏi" value={form.tieuDe} onChange={(e) => set({ tieuDe: e.target.value })} />
          <TextArea label="Nội dung câu hỏi" value={form.cauHoi} onChange={(e) => set({ cauHoi: e.target.value })} />
          <TextInput label="Bản vẽ liên quan" value={form.banVe} onChange={(e) => set({ banVe: e.target.value })} hint="Số hiệu, tên bản vẽ." />
          <TextInput label="Vị trí" value={form.viTri} onChange={(e) => set({ viTri: e.target.value })} />
          <WbsSelect label="Hạng mục" value={form.hangMucId} onChange={(hangMucId) => set({ hangMucId })} nodes={nodes} />
          <TextInput label="Người trả lời" value={form.nguoiTraLoi} onChange={(e) => set({ nguoiTraLoi: e.target.value })} hint="Tư vấn thiết kế, tư vấn giám sát…" />
          <DateInput label="Hạn trả lời" value={form.hanTraLoi} onChange={(e) => set({ hanTraLoi: e.target.value })} />
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.post<{ id: string }>(`/du-an/${projectId}/hoi-dap`, toRfiPayload(form))} onDone={(created) => goTo(`du-an/${projectId}/hien-truong/hoi-dap/${(created as { id: string }).id}`)}>
            Gửi câu hỏi
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Gửi xong thì đính kèm bản vẽ, ảnh ở trang của câu hỏi.</span>
        </div>
      </form>
    </Collapsible>
  );
}

function ImpactFields({ form, set }: { form: ImpactForm; set: (change: Partial<ImpactForm>) => void }) {
  const choice = (label: string, value: ImpactChoice, onChange: (v: ImpactChoice) => void) => (
    <SelectInput label={label} value={value} onChange={(e) => onChange(e.target.value as ImpactChoice)}>
      <option value="">Chưa đánh giá (giữ như đang có)</option>
      <option value="CO">Có</option>
      <option value="KHONG">Không</option>
    </SelectInput>
  );
  return (
    <>
      {choice('Ảnh hưởng chi phí', form.anhHuongChiPhi, (anhHuongChiPhi) => set({ anhHuongChiPhi }))}
      {choice('Ảnh hưởng tiến độ', form.anhHuongTienDo, (anhHuongTienDo) => set({ anhHuongTienDo }))}
      <TextInput label="Ghi chú ảnh hưởng" value={form.ghiChuAnhHuong} onChange={(e) => set({ ghiChuAnhHuong: e.target.value })} />
    </>
  );
}

function RfiDetail({ id, projectId, onChange }: { id: string; projectId: string; onChange: () => void }) {
  const detail = useLoad(() => api.get<Rfi>(`/hoi-dap/${id}`), [id]);
  const access = useAccess(projectId);
  const done = () => {
    detail.reload();
    onChange();
  };
  return (
    <Status state={detail}>
      {(q) => {
        const owner = access.isMe(q.nguoiHoiId);
        const canCreate = access.can('DE_TRINH_LAP');
        const canRespond = access.can('DE_TRINH_TRA_LOI');
        return (
          <Card
            title={`Câu hỏi ${q.so} — ${q.tieuDe}`}
            actions={
              <>
                <AssignWorkButton projectId={projectId} loai="HOI_DAP" ma={q.id} nhan={`Hỏi đáp ${q.so} — ${q.tieuDe}`} />
                <ObjectChatActions loai="HOI_DAP" ma={q.id} />
                <StatusBadge tone={RFI_STATUS_TONE[q.trangThai] ?? 'nhap'}>{RFI_STATUS_LABELS[q.trangThai] ?? q.trangThai}</StatusBadge> <a href={href(`du-an/${projectId}/hien-truong/hoi-dap`)}>Đóng</a>
              </>
            }
          >
            <p className="ui-chu-phu">
              Bản vẽ: {q.banVe ?? '—'} · vị trí: {q.viTri ?? '—'} · hỏi {q.nguoiTraLoi} · người hỏi {q.nguoiHoi ?? '—'} · hạn trả lời {formatDate(q.hanTraLoi)}
            </p>
            <p>
              Ảnh hưởng chi phí: <strong>{impactText(q.anhHuongChiPhi)}</strong> · ảnh hưởng tiến độ: <strong>{impactText(q.anhHuongTienDo)}</strong>
              {q.ghiChuAnhHuong ? ` — ${q.ghiChuAnhHuong}` : ''}
            </p>
            {q.quaHan && (
              <Notice passive tone="loi" title={`Chờ trả lời ${overdueText(q)}`}>
                Việc này đang nằm trong bảng nhắc hạn.
              </Notice>
            )}
            {q.trangThai === 'HUY' && <Notice passive>Câu hỏi đã hủy. Lý do: {q.lyDoHuy ?? '—'}</Notice>}
            <ul className="ui-ds-gon" aria-label={`Các lượt hỏi, trả lời của ${q.so}`}>
              {q.luot.map((l) => (
                <li key={l.id}>
                  <strong>{l.loai === 'HOI' ? 'Hỏi' : 'Trả lời'}</strong> — {l.loai === 'TRA_LOI' && l.nguoiTraLoi ? `${l.nguoiTraLoi} (ghi nhận: ${l.nguoiGhi ?? '—'})` : (l.nguoiGhi ?? '—')}, {dateTime(l.luc)}
                  <br />
                  <span>{l.noiDung}</span>
                </li>
              ))}
            </ul>
            <Files title="Bản vẽ, ảnh, văn bản trả lời" entityType="Rfi" entityId={q.id} canAdd={(canCreate || canRespond) && q.trangThai !== 'HUY' && q.trangThai !== 'DONG'} addLabel="Chọn tệp của câu hỏi" />
            {q.trangThai === 'CHO_TRA_LOI' && canRespond && <AnswerCard q={q} selfRecorded={owner} external={access.external} onDone={done} />}
            {q.trangThai === 'DA_TRA_LOI' && canCreate && (
              <RoundForm title="Hỏi lại khi trả lời chưa rõ" contentLabel="Nội dung hỏi lại" button="Hỏi lại" send={(body) => api.post(`/hoi-dap/${q.id}/hoi-lai`, body)} onDone={done} />
            )}
            {q.trangThai === 'DA_TRA_LOI' && owner && canCreate && <CloseRfiCard q={q} onDone={done} />}
            {q.trangThai === 'CHO_TRA_LOI' && owner && canCreate && <ReasonAction label="Lý do hủy câu hỏi" button="Hủy câu hỏi" send={(body) => api.post(`/hoi-dap/${q.id}/huy`, body)} onDone={done} />}
            <History rows={q.lichSu} />
          </Card>
        );
      }}
    </Status>
  );
}

function AnswerCard({ q, selfRecorded, external = false, onDone }: { q: Rfi; selfRecorded: boolean; external?: boolean; onDone: () => void }) {
  const [form, setForm] = useState<AnswerForm>(EMPTY_ANSWER_FORM);
  const set = (change: Partial<AnswerForm>) => setForm((f) => ({ ...f, ...change }));
  return (
    <Card title={external ? 'Trả lời câu hỏi' : 'Ghi nhận câu trả lời'}>
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <TextArea label="Nội dung trả lời" value={form.noiDung} onChange={(e) => set({ noiDung: e.target.value })} />
          {!external && <TextInput label="Tên người trả lời" value={form.nguoiTraLoi} onChange={(e) => set({ nguoiTraLoi: e.target.value })} hint={selfRecorded ? 'Bạn là người hỏi: bắt buộc ghi tên người trả lời.' : 'Ghi khi bạn ghi nhận hộ theo văn bản trả lời.'} />}
          <ImpactFields form={form} set={set} />
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.post(`/hoi-dap/${q.id}/tra-loi`, toAnswerPayload(form, selfRecorded))} onDone={onDone}>
            {external ? 'Gửi câu trả lời' : 'Ghi nhận câu trả lời'}
          </ActionButton>
        </div>
      </form>
    </Card>
  );
}

function CloseRfiCard({ q, onDone }: { q: Rfi; onDone: () => void }) {
  const [form, setForm] = useState<ImpactForm>(EMPTY_IMPACT_FORM);
  return (
    <Card title="Đóng câu hỏi (đã rõ)">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <ImpactFields form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} />
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.post(`/hoi-dap/${q.id}/dong`, toImpactPayload(form))} onDone={onDone}>
            Đóng câu hỏi
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Đánh giá ảnh hưởng chi phí, tiến độ để sau này xem xét phát sinh.</span>
        </div>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------- Tồn tại hiện trường

export function IssuesTab({ projectId, itemId }: { projectId: string; itemId: string | null }) {
  const list = useLoad(() => api.get<IssueHeader[]>(`/du-an/${projectId}/ton-tai`), [projectId]);
  const access = useAccess(projectId);
  const parties = usePartyBoard(projectId, 'TON_TAI');
  const columns: Column<IssueHeader>[] = [
    { key: 'so', header: 'Số', render: (r) => <a href={href(`du-an/${projectId}/hien-truong/ton-tai/${r.id}`)}>{r.so}</a> },
    { key: 'tieu-de', header: 'Tồn tại', wide: true, render: (r) => r.tieuDe },
    {
      key: 'loai', header: 'Loại',
      render: (r) => (
        <>
          {ISSUE_KIND_LABELS[r.loai] ?? r.loai}
          {r.ncr && <> <a href={href(`du-an/${projectId}/chat-luong/ncr/${r.ncr.id}`)}>NCR {r.ncr.so}</a></>}
        </>
      ),
    },
    { key: 'muc-do', header: 'Mức độ', render: (r) => <StatusBadge tone={ISSUE_SEVERITY_TONE[r.mucDo] ?? 'nhap'}>{ISSUE_SEVERITY_LABELS[r.mucDo] ?? r.mucDo}</StatusBadge> },
    { key: 'vi-tri', header: 'Vị trí', render: (r) => r.viTri },
    { key: 'nguoi', header: 'Chịu trách nhiệm', render: (r) => r.nguoiChiuTrachNhiem },
    { key: 'han', header: 'Hạn sửa', render: (r) => formatDate(r.hanSua) },
    { key: 'trang-thai', header: 'Trạng thái', render: (r) => <>{<StatusBadge tone={ISSUE_STATUS_TONE[r.trangThai] ?? 'nhap'}>{ISSUE_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge>} {overdueBadge(r)}</> },
    { key: 'trang-thai-ben', header: 'Trạng thái các bên', render: (r) => <PartyStatusLabels current={rowParties(parties.ready, parties.byId, r.id)} /> },
  ];
  return (
    <>
      {itemId && <IssueDetail key={itemId} id={itemId} projectId={projectId} onChange={list.reload} onPartyChange={parties.reload} />}
      {!itemId && access.can('TON_TAI_MO') && <IssueCreateForm projectId={projectId} suggest={access.loaded} />}
      <Status state={list}>
        {(rows) => (
          <>
            {!itemId && (
              <KpiRow>
                <Kpi label="Chưa sửa" value={rows.filter((r) => r.trangThai === 'MO').length} tone="cho" icon={<Wrench />} />
                <Kpi label="Chưa sửa quá hạn" value={rows.filter((r) => r.quaHan).length} tone={rows.some((r) => r.quaHan) ? 'loi' : 'dat'} icon={<TriangleAlert />} />
                <Kpi label="Đã sửa, chờ kiểm tra" value={rows.filter((r) => r.trangThai === 'DA_SUA').length} tone="tin" />
              </KpiRow>
            )}
            <PartyListView
              rows={rows}
              ready={parties.ready}
              byId={parties.byId}
              blocked={parties.blocked}
              error={parties.error}
              statusOrder={Object.keys(ISSUE_STATUS_LABELS)}
              statusLabel={(status) => ISSUE_STATUS_LABELS[status] ?? status}
              noun="tồn tại"
              boardLabel="Tồn tại theo trạng thái"
              caption="Tồn tại hiện trường của công trình"
              columns={columns}
              rowTone={(r) => (r.quaHan ? 'loi' : r.trangThai === 'DA_SUA' ? 'cho' : undefined)}
              empty={{ title: 'Chưa có tồn tại nào.', hint: 'Mở tồn tại kèm ảnh, người chịu trách nhiệm và hạn sửa; quá hạn chưa sửa sẽ vào bảng nhắc hạn.' }}
              emptyFilter={{ title: 'Không có tồn tại khớp bộ lọc trạng thái bên.' }}
              renderCard={(r) => (
                <a className="ui-the ui-the-chon" href={href(`du-an/${projectId}/hien-truong/ton-tai/${r.id}`)}>
                  <strong>{r.so}</strong>
                  <div>{r.tieuDe}</div>
                  <PartyDots current={rowParties(parties.ready, parties.byId, r.id)} />
                </a>
              )}
            />
          </>
        )}
      </Status>
    </>
  );
}

function IssueFields({ form, set, projectId, edit = false }: { form: IssueForm; set: (change: Partial<IssueForm>) => void; projectId: string; edit?: boolean }) {
  const nodes = useWbsOptions(projectId);
  const suffix = edit ? ' (sửa)' : '';
  return (
    <div className="ui-luoi-o">
      <SelectInput label={`Loại tồn tại${suffix}`} value={form.loai} onChange={(e) => set({ loai: e.target.value })}>
        <option value="">Chọn loại</option>
        {options(ISSUE_KIND_LABELS)}
      </SelectInput>
      <SelectInput label={`Mức độ${suffix}`} value={form.mucDo} onChange={(e) => set({ mucDo: e.target.value })}>
        <option value="">Chọn mức độ</option>
        {options(ISSUE_SEVERITY_LABELS)}
      </SelectInput>
      <TextInput label={`Tiêu đề tồn tại${suffix}`} value={form.tieuDe} onChange={(e) => set({ tieuDe: e.target.value })} />
      <TextArea label={`Mô tả${suffix}`} value={form.moTa} onChange={(e) => set({ moTa: e.target.value })} />
      <TextInput label={`Vị trí${suffix}`} value={form.viTri} onChange={(e) => set({ viTri: e.target.value })} />
      <WbsSelect label={`Hạng mục${suffix}`} value={form.hangMucId} onChange={(hangMucId) => set({ hangMucId })} nodes={nodes} />
      <TextInput label={`Người chịu trách nhiệm sửa${suffix}`} value={form.nguoiChiuTrachNhiem} onChange={(e) => set({ nguoiChiuTrachNhiem: e.target.value })} hint="Tổ đội, thầu phụ hoặc người phụ trách." />
      <DateInput label={`Hạn sửa${suffix}`} value={form.hanSua} onChange={(e) => set({ hanSua: e.target.value })} />
    </div>
  );
}

/** `suggest`: chỉ hỏi máy chủ có bộ gợi ý loại lỗi sau khi đã biết quyền người dùng (tài khoản ngoài không có form này). */
function IssueCreateForm({ projectId, suggest }: { projectId: string; suggest: boolean }) {
  const [prefill] = useState(() => readEvidencePrefill('TON_TAI', projectId));
  const [form, setForm] = useState<IssueForm>(prefill ? { ...EMPTY_ISSUE_FORM, tieuDe: prefill.tieuDe, moTa: prefill.noiDung } : EMPTY_ISSUE_FORM);
  return (
    <Collapsible title="Mở tồn tại" defaultOpen={Boolean(prefill)}>
      <form onSubmit={(e) => e.preventDefault()}>
        <EvidenceBanner prefill={prefill} />
        {/* AI-3b: gợi ý loại lỗi từ ảnh chụp (ảnh chỉ để gợi ý, không lưu); chọn thì điền loại và tiêu đề còn trống. */}
        {suggest && (
          <PhotoLabelSuggest
            projectId={projectId}
            onPick={(l) => setForm((f) => ({ ...f, loai: ISSUE_KIND_OF_LABEL_GROUP[l.nhom] ?? f.loai, tieuDe: f.tieuDe.trim() ? f.tieuDe : l.ten }))}
          />
        )}
        <IssueFields form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} projectId={projectId} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.post<{ id: string }>(`/du-an/${projectId}/ton-tai`, toIssuePayload(form))} onDone={(created) => goTo(`du-an/${projectId}/hien-truong/ton-tai/${(created as { id: string }).id}`)}>
            Mở tồn tại
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Mở xong thì chụp ảnh tồn tại ở trang của tồn tại.</span>
        </div>
      </form>
    </Collapsible>
  );
}

function IssueDetail({ id, projectId, onChange, onPartyChange }: { id: string; projectId: string; onChange: () => void; onPartyChange: () => void }) {
  const detail = useLoad(() => api.get<Issue>(`/ton-tai/${id}`), [id]);
  const access = useAccess(projectId);
  const [fixNote, setFixNote] = useState('');
  const [closeNote, setCloseNote] = useState('');
  const [upgrading, setUpgrading] = useState(false);
  const done = () => {
    detail.reload();
    onChange();
  };
  return (
    <Status state={detail}>
      {(i) => {
        const owner = access.isMe(i.nguoiMoId);
        const canOpen = access.can('TON_TAI_MO');
        const canFix = access.can('TON_TAI_SUA');
        const canClose = access.can('TON_TAI_DONG');
        const live = i.trangThai === 'MO' || i.trangThai === 'DA_SUA';
        return (
          <Card
            title={`Tồn tại ${i.so} — ${i.tieuDe}`}
            actions={
              <>
                <AssignWorkButton projectId={projectId} loai="TON_TAI" ma={i.id} nhan={`Tồn tại ${i.so} — ${i.tieuDe}`} />
                <TrailLink loai="ton-tai" id={i.id} />
                <ObjectChatActions loai="TON_TAI" ma={i.id} />
                {canUpgrade(i, access.loaded, access.can('CHAT_LUONG_LAP')) && access.meId && (
                  <Button variant="phu" onClick={() => setUpgrading(true)}>Nâng thành NCR</Button>
                )}
                {i.ncr && <a href={href(`du-an/${projectId}/chat-luong/ncr/${i.ncr.id}`)}>NCR {i.ncr.so}</a>}{' '}
                <StatusBadge tone={ISSUE_SEVERITY_TONE[i.mucDo] ?? 'nhap'}>{ISSUE_SEVERITY_LABELS[i.mucDo] ?? i.mucDo}</StatusBadge>{' '}
                <StatusBadge tone={ISSUE_STATUS_TONE[i.trangThai] ?? 'nhap'}>{ISSUE_STATUS_LABELS[i.trangThai] ?? i.trangThai}</StatusBadge> <a href={href(`du-an/${projectId}/hien-truong/ton-tai`)}>Đóng</a>
              </>
            }
          >
            <p className="ui-chu-phu">
              {ISSUE_KIND_LABELS[i.loai] ?? i.loai} · vị trí: {i.viTri} · chịu trách nhiệm: {i.nguoiChiuTrachNhiem} · hạn sửa {formatDate(i.hanSua)} · người mở {i.nguoiMo ?? '—'}
            </p>
            {i.moTa && <p>{i.moTa}</p>}
            {i.quaHan && (
              <Notice passive tone="loi" title={`Chưa sửa, ${overdueText(i)}`}>
                Việc này đang nằm trong bảng nhắc hạn.
              </Notice>
            )}
            {i.trangThai === 'MO' && i.soLanTraLai > 0 && (
              <Notice passive tone="cho" title={`Đã bị trả lại ${i.soLanTraLai} lần vì sửa chưa đạt`}>
                Lý do lần gần nhất: {i.lyDoTraLai ?? '—'}. Sửa lại và chụp ảnh sau sửa mới.
              </Notice>
            )}
            {i.trangThai === 'DA_SUA' && (
              <p>
                Đã báo sửa: {i.nguoiSua ?? '—'}, {dateTime(i.suaLuc)}
                {i.ghiChuSua ? ` — ${i.ghiChuSua}` : ''}
              </p>
            )}
            {i.trangThai === 'DONG' && (
              <p>
                Đã đóng: {i.nguoiDong ?? '—'}, {dateTime(i.dongLuc)}
                {i.ghiChuDong ? ` — ${i.ghiChuDong}` : ''}
              </p>
            )}
            {i.trangThai === 'HUY' && <Notice passive>Tồn tại đã hủy. Lý do: {i.lyDoHuy ?? '—'}</Notice>}
            <Files title={`Ảnh tồn tại (${i.soAnh})`} entityType="SiteIssue" entityId={i.id} canAdd={live && (canOpen || canFix || canClose)} addLabel="Chụp hoặc chọn ảnh tồn tại" photo onChange={detail.reload} />
            <Files title={`Ảnh sau sửa (${i.soAnhSauSua})`} entityType="SiteIssueFix" entityId={i.id} canAdd={i.trangThai === 'MO' && (canFix || canClose)} addLabel="Chụp hoặc chọn ảnh sau sửa" photo onChange={detail.reload} />
            {i.ncr && (i.trangThai === 'MO' || i.trangThai === 'DA_SUA') && (
              <Notice passive>
                Tồn tại này là {i.ncr.so}. Báo đã sửa và kiểm tra lại làm ở <a href={href(`du-an/${projectId}/chat-luong/ncr/${i.ncr.id}`)}>màn hình NCR</a>.
              </Notice>
            )}
            {i.trangThai === 'MO' && canFix && !i.ncr && (
              <div className="ui-thanh">
                <TextInput label="Ghi chú đã sửa" value={fixNote} onChange={(e) => setFixNote(e.target.value)} />
                <ActionButton action={() => api.post(`/ton-tai/${i.id}/da-sua`, { ghiChu: fixNote.trim() || null })} onDone={done}>
                  Báo đã sửa
                </ActionButton>
                <span className="ui-chu-phu ui-chu-nho">Cần có ảnh sau sửa của lần sửa này.</span>
              </div>
            )}
            {i.trangThai === 'DA_SUA' && canClose && !i.ncr && (
              <>
                {i.nguoiMoKhongTuDong ? (
                  <Notice passive tone="cho" title="Bạn là người mở tồn tại này">
                    Người mở không tự đóng tồn tại loại này. Cần người khác có quyền kiểm tra và đóng.
                  </Notice>
                ) : (
                  <div className="ui-thanh">
                    <TextInput label="Ghi chú kiểm tra" value={closeNote} onChange={(e) => setCloseNote(e.target.value)} />
                    <ActionButton action={() => api.post(`/ton-tai/${i.id}/dong`, { ghiChu: closeNote.trim() || null })} onDone={done}>
                      Đóng tồn tại (sửa đạt)
                    </ActionButton>
                  </div>
                )}
                <ReasonAction label="Lý do trả lại" button="Trả lại, sửa chưa đạt" variant="nguy-hiem" send={(body) => api.post(`/ton-tai/${i.id}/tra-lai`, body)} onDone={done} />
              </>
            )}
            {i.trangThai === 'MO' && owner && canOpen && (
              <>
                <IssueEditForm key={`${i.mucDo}-${i.hanSua}-${i.nguoiChiuTrachNhiem}-${i.tieuDe}`} i={i} onDone={done} />
                <ReasonAction label="Lý do hủy tồn tại" button="Hủy tồn tại" send={(body) => api.post(`/ton-tai/${i.id}/huy`, body)} onDone={done} />
              </>
            )}
            <PartyStatusPanel projectId={projectId} objectType="TON_TAI" objectId={i.id} onChange={onPartyChange} />
            <History rows={i.lichSu} />
            {upgrading && access.meId && (
              <UpgradeNcrDialog projectId={projectId} issueId={i.id} meId={access.meId} onClose={() => setUpgrading(false)} onDone={() => { setUpgrading(false); done(); }} />
            )}
          </Card>
        );
      }}
    </Status>
  );
}

function IssueEditForm({ i, onDone }: { i: Issue; onDone: () => void }) {
  const [form, setForm] = useState<IssueForm>(() => issueToForm(i));
  return (
    <Collapsible title="Sửa nội dung tồn tại">
      <form onSubmit={(e) => e.preventDefault()}>
        <IssueFields edit form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} projectId={i.projectId} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/ton-tai/${i.id}`, toIssuePayload(form))} onDone={onDone}>
            Lưu tồn tại đã sửa
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}
