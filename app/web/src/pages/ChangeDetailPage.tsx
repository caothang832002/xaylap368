// M11-5 (docs/47 mục 6.2): chi tiết một thay đổi hợp đồng — đầu trang (số hiệu, trạng thái, 3 ô số liệu), các thẻ Nội dung, Dòng,
// Duyệt, Tệp, Lịch sử; nút theo trạng thái và quyền, lỗi máy chủ hiện ngay cạnh nút (như kỳ thanh toán M4-4).
// - Giao diện không tự tính tiền, không tự chọn đơn giá (PL-25), không tự đề xuất số ngày gia hạn (PL-27): gửi số người dùng nhập rồi
//   hiện lại số máy chủ tính. Quyền, vai trò của từng cấp duyệt, "người lập không tự duyệt" (IAM-02) do máy chủ quyết định; ở đây chỉ
//   ẩn bớt nút cho gọn.
// - PL-25, PL-26, PL-27, PL-30: các quy tắc đều CHUA-DOI-CHIEU (docs/10, Issue #35) — cảnh báo hiện bằng Notice, ghi rõ CHUA-DOI-CHIEU,
//   không chặn và không khẳng định căn cứ pháp lý. TC-PL-018: thay đổi chưa được chấp thuận thì chưa đưa vào kỳ thanh toán.
// - Đơn giá, thành tiền của hợp đồng giao thầu bị máy chủ che với người không được xem: hiện "(không có quyền xem)".
// M11-6 (docs/47 mục 6.2, 4.5, 4.7): khi còn nháp, nhập được dòng gia hạn theo mốc hợp đồng (số ngày do người lập ghi — PL-27) và dòng
// điều chỉnh giá theo hai cách đơn giá, số tiền (PL-26: không có công thức theo chỉ số giá); gửi nguyên số người dùng nhập.
// M11-5b (docs/47 mục 6.2): bảng sự kiện căn cứ gợi ý đầy đủ ở thẻ Dòng (chỉ tham khảo — PL-27: không đề xuất số ngày); công việc mới
// chọn được hạng mục WBS; căn cứ chọn thêm được bản vẽ, đề trình, tồn tại; duyệt có ô ý kiến, trả lại và hủy ghi lý do trong hộp
// thoại (thay window.prompt); hợp đồng giao thầu, cấp duyệt cuối: chấp thuận một phần cho cả gia hạn và điều chỉnh giá.
import { CalendarClock, Stamp, Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { ApprovalFlow } from '../approvals/ApprovalFlow';
import { ActionButton, Status, useLoad } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, CheckInput, Collapsible, DateInput, Dialog, EmptyState, FormSection, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Table, Tabs, TextArea, TextInput, type ButtonVariant } from '../components/ui';
import {
  approvePayload, approvedLinesPayload, availableActions, basisEventRows, basisOptions, canPartialApprove, CHANGE_TABS, extraBasisOptions, filterBasisOptions, emptyLine, emptyPriceDraft, HIDDEN_TEXT, HISTORY_LABELS, initialDecision, KIND_LABELS, ORIGIN_LABELS, PRICE_BASIS_LABELS, PRICE_MODE_LABELS, sourceKey, splitWarning, STATUS_LABELS,
  STATUS_TONE, toDecisionPayload, toHeaderPayload, toLineDrafts, toLinesPayload, toPriceDrafts, toPriceLinesPayload, toTimeDrafts, toTimeLinesPayload, todayInput,
  type BasisEvents, type BoqOption, type DrawingOption, type NumberedOption, type ChangeAction, type ChangeDetail, type DecisionForm, type LineDraft, type MilestoneBoard, type OpenLeads, type PriceBasis, type PriceDraft, type TimeDraft,
} from '../changes/model';
import { flattenWbs, type WbsNode } from '../diary/model';
import { formatDate, formatMoney, formatQuantity, label } from '../format';
import { ROLE_LABELS } from '../layout/menu';
import { TrailLink } from '../audit/TrailLink';
import { href } from '../router';
import { goTo } from './CreateForms';
import { Files, useAccess } from './FieldworkPage';

interface ContractInfo {
  id: string;
  number: string;
  direction: string;
  parts: { id: string; code: string; name: string; priceType: string }[];
  subcontracts: { id: string; number: string }[];
}

const hiddenText = <span className="ui-chu-phu">{HIDDEN_TEXT}</span>;
const money = (value: string | null | undefined, hidden?: boolean) => (value === null || value === undefined ? (hidden ? hiddenText : '—') : formatMoney(value));
const dateTime = (value: string | null) => (value ? `${formatDate(value)} ${new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : '—');
const roleName = (code: string) => ROLE_LABELS[code] ?? code;
const digits = (text: string) => text.replace(/\D/g, '');

/**
 * M11-5b: một bước cần ghi chữ (lý do trả lại, lý do hủy, ý kiến duyệt) — nút mở hộp thoại có ô nhập, lỗi máy chủ hiện ngay cạnh nút
 * xác nhận trong hộp thoại. `required`: để trống thì báo lỗi, không gọi máy chủ.
 */
function StepDialog({ label: buttonLabel, variant = 'chinh', title, fieldLabel, required, note, submitLabel, action, onDone }: {
  label: string; variant?: ButtonVariant; title: string; fieldLabel: string; required?: boolean; note?: string; submitLabel: string; action: (text: string) => Promise<unknown>; onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const close = () => setOpen(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        {buttonLabel}
      </Button>
      <Dialog open={open} title={title} onClose={close}>
        <form onSubmit={(e) => e.preventDefault()} aria-label={title}>
          {note && <p className="ui-chu-phu">{note}</p>}
          <TextArea label={fieldLabel} required={required} rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="ui-thanh">
            <ActionButton
              variant={variant === 'phu' ? 'chinh' : variant}
              action={async () => {
                if (required && !text.trim()) throw new Error('Cần ghi lý do.');
                return action(text.trim());
              }}
              onDone={() => {
                close();
                setText('');
                onDone();
              }}
            >
              {submitLabel}
            </ActionButton>
            <Button variant="phu" onClick={close}>
              Đóng, không làm
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

/** Gọi `refill` khi máy chủ trả dữ liệu MỚI (sau khi lưu, trả lại…), không gọi ở lần hiện đầu để không xóa thứ người dùng đang gõ. */
function useRefill(data: unknown, refill: () => void): void {
  const seen = useRef(data);
  useEffect(() => {
    if (seen.current === data) return;
    seen.current = data;
    refill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
}

export function ChangeDetailPage({ id, tab }: { id: string; tab: string }) {
  const change = useLoad(() => api.get<ChangeDetail>(`/thay-doi/${id}`), [id]);
  return (
    <section>
      <Status state={change}>{(c) => <Detail c={c} tab={tab} reload={change.reload} />}</Status>
    </section>
  );
}

function Detail({ c, tab, reload }: { c: ChangeDetail; tab: string; reload: () => void }) {
  const access = useAccess(c.projectId);
  const contract = useLoad(() => api.get<ContractInfo>(`/hop-dong/${c.hopDongId}`), [c.hopDongId]);
  const rights = { lap: access.can('THAY_DOI_LAP'), lapNhap: access.can('THAY_DOI_LAP_NHAP'), duyet: access.can('THAY_DOI_DUYET'), ghiKetQua: access.can('THAY_DOI_GHI_KET_QUA'), laNguoiLap: access.isMe(c.nguoiLapId) };
  const actions = availableActions(c, rights);
  const editable = actions.includes('SUA_NHAP');
  const extension = c.loai === 'GIA_HAN';
  const returned = c.trangThai === 'NHAP' ? c.lichSuDuyet.filter((a) => a.quyetDinh === 'TRA_LAI').at(-1) : undefined;
  return (
    <>
      <Breadcrumb items={[{ label: 'Thay đổi hợp đồng', href: href(`du-an/${c.projectId}/thay-doi`) }, { label: `Hợp đồng ${c.soHopDong ?? '…'}`, href: href(`hop-dong/${c.hopDongId}/thay-doi`) }, { label: c.so }]} />
      <PageHeader title={`${c.so} — ${c.tieuDe}`} status={<StatusBadge tone={STATUS_TONE[c.trangThai]}>{STATUS_LABELS[c.trangThai] ?? c.trangThai}</StatusBadge>} actions={<TrailLink loai="thay-doi" id={c.id} />}>
        <p className="ui-chu-phu">
          {KIND_LABELS[c.loai] ?? c.loai} · hợp đồng {c.soHopDong ?? '—'} ({label(c.chieuHopDong).toLowerCase()}) · {ORIGIN_LABELS[c.nguonGoc] ?? c.nguonGoc}
        </p>
      </PageHeader>
      <KpiRow>
        {extension ? (
          <>
            <Kpi label="Số ngày đề nghị" value={`${c.soNgayDeNghi} ngày`} icon={<CalendarClock />} />
            <Kpi label="Số ngày chấp thuận" value={c.soNgayChapThuan === null ? 'Chưa có quyết định' : `${c.soNgayChapThuan} ngày`} tone={c.soNgayChapThuan === null ? 'nhap' : 'dat'} icon={<Stamp />} />
          </>
        ) : (
          <>
            <Kpi label="Giá trị đề nghị" value={c.giaTriDeNghi === null ? HIDDEN_TEXT : `${formatMoney(c.giaTriDeNghi)} đ`} icon={<Wallet />} note={c.loai === 'DIEU_CHINH_GIA' ? 'tổng các dòng theo số tiền' : 'làm tròn theo từng dòng rồi cộng'} />
            <Kpi
              label="Giá trị chấp thuận"
              value={c.giaTriChapThuan === null ? (c.daCheDonGia ? HIDDEN_TEXT : 'Chưa có quyết định') : `${formatMoney(c.giaTriChapThuan)} đ`}
              tone={c.giaTriChapThuan === null ? 'nhap' : 'dat'}
              note={c.duocThanhToan ? 'được đưa vào kỳ thanh toán' : 'chưa chấp thuận thì chưa thanh toán'}
              icon={<Stamp />}
            />
          </>
        )}
        <Kpi
          label="Hạn thông báo"
          value={c.hanThongBao ? formatDate(c.hanThongBao) : 'Chưa tính'}
          tone={c.quaHanThongBao ? 'loi' : c.ngayThongBao ? 'dat' : 'cho'}
          note={c.ngayThongBao ? `đã thông báo ${formatDate(c.ngayThongBao)}` : c.quaHanThongBao ? 'quá hạn, chưa ghi đã thông báo' : c.hanThongBao ? 'chưa ghi đã thông báo' : 'hợp đồng chưa khai số ngày'}
          icon={<CalendarClock />}
        />
      </KpiRow>
      {returned && (
        <Notice passive tone="cho">
          Thay đổi đã bị trả lại ở cấp {returned.cap}. Lý do: {returned.yKien ?? '—'}
        </Notice>
      )}
      {c.trangThai === 'HUY' && <Notice passive>Thay đổi đã hủy. Lý do: {c.lyDoHuy ?? '—'}</Notice>}
      <ChangeWarnings warnings={c.canhBao} />
      <ActionBar c={c} actions={actions} reload={reload} />
      {actions.includes('DA_THONG_BAO') && <NotifiedForm c={c} reload={reload} />}
      <Tabs label="Các phần của thay đổi" active={tab} items={CHANGE_TABS.map(([code, text]) => ({ id: code, label: code === 'tep' && c.soTepDinhKem ? `${text} (${c.soTepDinhKem})` : text, href: href(`thay-doi/${c.id}/${code}`) }))} />
      {tab === 'noi-dung' && <ContentTab c={c} editable={editable} canPushDown={rights.lap} contract={contract.data} reload={reload} />}
      {tab === 'dong' && <LinesTab c={c} editable={editable} contract={contract.data} reload={reload} />}
      {tab === 'duyet' && <ApprovalTab c={c} actions={actions} reload={reload} />}
      {tab === 'tep' && (
        <Card>
          <Files title="Tệp của thay đổi (ảnh hiện trường, văn bản thông báo, quyết định của bên giao thầu)" entityType="ContractChange" entityId={c.id} canAdd={c.trangThai !== 'HUY' && (rights.lap || rights.ghiKetQua || editable)} addLabel="Tệp đính kèm" onChange={reload} />
        </Card>
      )}
      {tab === 'lich-su' && <HistoryTab id={c.id} stamp={c} />}
    </>
  );
}

/**
 * Cảnh báo của máy chủ. Cảnh báo có mã quy tắc pháp lý (PL-25, PL-26, PL-27, PL-30): ghi rõ quy tắc CHUA-DOI-CHIEU — phần mềm chỉ
 * nhắc, không chặn, không khẳng định nội dung quy định.
 */
function ChangeWarnings({ warnings }: { warnings: string[] }) {
  return (
    <>
      {warnings.map((text) => {
        const w = splitWarning(text);
        if (w.maQuyTac) {
          return (
            <Notice passive tone="cho" key={text} title={`Cảnh báo pháp lý ${w.maQuyTac} (CHUA-DOI-CHIEU):`}>
              {w.noiDung} <span className="ui-chu-phu ui-chu-nho">Quy tắc chưa đối chiếu văn bản gốc — chỉ cảnh báo, không chặn.</span>
            </Notice>
          );
        }
        return (
          <Notice passive tone={text.startsWith('Quá hạn') ? 'loi' : 'cho'} key={text}>
            {text}
          </Notice>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- Nút theo trạng thái và quyền

function ActionBar({ c, actions, reload }: { c: ChangeDetail; actions: ChangeAction[]; reload: () => void }) {
  const has = (action: ChangeAction) => actions.includes(action);
  const post = (path: string, body?: unknown) => api.post(`/thay-doi/${c.id}/${path}`, body);
  if (!actions.some((a) => a !== 'DA_THONG_BAO' && a !== 'SUA_NHAP')) return null;
  const own = c.chieuHopDong === 'GIAO_THAU';
  return (
    <div className="ui-thanh ui-thanh-khung" role="group" aria-label="Các bước của thay đổi">
      {has('TRINH_DUYET') && (
        <ActionButton action={() => post('trinh-duyet')} onDone={reload}>
          Trình duyệt
        </ActionButton>
      )}
      {has('DUYET') && (
        <StepDialog
          label="Duyệt"
          title="Duyệt thay đổi"
          fieldLabel="Ý kiến duyệt"
          note={own ? 'Với hợp đồng giao thầu, duyệt cấp cuối là quyết định chấp thuận toàn bộ của 368. Chỉ chấp thuận một phần thì ghi số từng dòng ở thẻ Duyệt.' : 'Ý kiến không bắt buộc; được lưu cùng bước duyệt.'}
          submitLabel="Xác nhận duyệt"
          action={(text) => post('duyet', approvePayload(text))}
          onDone={reload}
        />
      )}
      {has('TRA_LAI') && (
        <StepDialog label="Trả lại" variant="phu" title="Trả lại thay đổi" fieldLabel="Lý do trả lại" required note="Thay đổi về nháp để người lập sửa rồi trình lại." submitLabel="Xác nhận trả lại" action={(text) => post('tra-lai', { lyDo: text })} onDone={reload} />
      )}
      {has('GUI') && (
        <ActionButton action={() => post('gui')} onDone={reload} confirm="Gửi thay đổi cho bên giao thầu? Số đề nghị sẽ được chụp lại.">
          Gửi bên giao thầu
        </ActionButton>
      )}
      {has('GHI_KET_QUA') && <ButtonLink href={href(`thay-doi/${c.id}/duyet`)}>Ghi quyết định của bên giao thầu</ButtonLink>}
      {has('HUY') && (
        <StepDialog label="Hủy thay đổi" variant="nguy-hiem" title="Hủy thay đổi" fieldLabel="Lý do hủy" required note="Thay đổi đã hủy không dùng lại được; số hiệu không cấp lại." submitLabel="Xác nhận hủy" action={(text) => post('huy', { lyDo: text })} onDone={reload} />
      )}
    </div>
  );
}

/** PL-30 (CHUA-DOI-CHIEU): ghi ngày đã thông báo cho bên giao thầu và văn bản thông báo. Quá hạn chỉ cảnh báo, không chặn. */
function NotifiedForm({ c, reload }: { c: ChangeDetail; reload: () => void }) {
  const [date, setDate] = useState(c.ngayThongBao?.slice(0, 10) ?? '');
  const [document, setDocument] = useState(c.vanBanThongBao ?? '');
  return (
    <Collapsible title={c.ngayThongBao ? 'Sửa ngày đã thông báo cho bên giao thầu' : 'Ghi đã thông báo cho bên giao thầu'}>
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()} aria-label="Ghi đã thông báo">
        <DateInput label="Ngày đã thông báo" required max={todayInput()} value={date} onChange={(e) => setDate(e.target.value)} />
        <TextInput label="Văn bản thông báo" value={document} onChange={(e) => setDocument(e.target.value)} hint="Số, ngày văn bản; tệp đính kèm ở thẻ Tệp." />
        <ActionButton
          action={async () => {
            if (!date) throw new Error('Cần ghi ngày đã thông báo.');
            return api.post(`/thay-doi/${c.id}/da-thong-bao`, { ngay: date, vanBan: document.trim() || null });
          }}
          onDone={reload}
        >
          Ghi đã thông báo
        </ActionButton>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Nội dung

function ContentTab({ c, editable, canPushDown, contract, reload }: { c: ChangeDetail; editable: boolean; canPushDown: boolean; contract: ContractInfo | null; reload: () => void }) {
  const pushable = canPushDown && c.loai === 'PHAT_SINH' && c.chieuHopDong === 'NHAN_THAU' && c.trangThai !== 'HUY' && c.trangThai !== 'KHONG_CHAP_THUAN' && (contract?.subcontracts.length ?? 0) > 0;
  return (
    <>
      <Card title="Thông tin">
        <dl className="ui-thong-tin">
          <dt>Hợp đồng</dt>
          <dd>
            <a href={href(`hop-dong/${c.hopDongId}/thay-doi`)}>{c.soHopDong ?? '—'}</a> ({label(c.chieuHopDong).toLowerCase()})
          </dd>
          <dt>Loại, nguồn gốc</dt>
          <dd>
            {KIND_LABELS[c.loai] ?? c.loai} · {ORIGIN_LABELS[c.nguonGoc] ?? c.nguonGoc}
          </dd>
          <dt>Ngày xảy ra sự việc</dt>
          <dd>{formatDate(c.ngaySuViec)}</dd>
          <dt>Hạn thông báo</dt>
          <dd>{c.hanThongBao ? formatDate(c.hanThongBao) : 'Chưa tính (hợp đồng chưa khai số ngày phải thông báo)'}</dd>
          <dt>Đã thông báo</dt>
          <dd>{c.ngayThongBao ? `${formatDate(c.ngayThongBao)}${c.vanBanThongBao ? ` — ${c.vanBanThongBao}` : ''}` : 'Chưa ghi'}</dd>
          <dt>Mô tả</dt>
          <dd>{c.moTa ?? '—'}</dd>
          <dt>Người lập</dt>
          <dd>
            {c.nguoiLap ?? '—'}, {dateTime(c.lapLuc)}
          </dd>
          {c.trinhLuc && (
            <>
              <dt>Trình duyệt</dt>
              <dd>
                {c.nguoiTrinh ?? '—'}, {dateTime(c.trinhLuc)}
              </dd>
            </>
          )}
          {c.guiLuc && (
            <>
              <dt>Gửi bên giao thầu</dt>
              <dd>
                {c.nguoiGui ?? '—'}, {dateTime(c.guiLuc)}
              </dd>
            </>
          )}
          {c.phuLuc && (
            <>
              <dt>Phụ lục</dt>
              <dd>
                <a href={href(`hop-dong/${c.hopDongId}/phien-ban`)}>{c.phuLuc.so ?? `Phụ lục số thứ tự ${c.phuLuc.seq}`}</a> ({label(c.phuLuc.trangThai).toLowerCase()})
              </dd>
            </>
          )}
          {c.thayDoiChaId && (
            <>
              <dt>Theo thay đổi của hợp đồng nhận thầu</dt>
              <dd>
                <a href={href(`thay-doi/${c.thayDoiChaId}`)}>Mở thay đổi cha</a>
              </dd>
            </>
          )}
        </dl>
      </Card>
      {editable ? (
        <HeaderEditor c={c} reload={reload} />
      ) : (
        <Card title="Căn cứ">
          {c.canCu.length === 0 ? (
            <p className="ui-chu-phu">Chưa gắn căn cứ nào (phiếu hỏi đáp, sự việc nhật ký, lệnh dừng, bản vẽ, đề trình, tồn tại).</p>
          ) : (
            <ul className="ui-ds-gon" aria-label="Căn cứ của thay đổi">
              {c.canCu.map((s) => (
                <li key={sourceKey(s)}>{s.nhan}</li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {(c.thayDoiThauPhu.length > 0 || pushable) && (
        <Card title="Thay đổi cho thầu phụ">
          {c.thayDoiThauPhu.length > 0 && (
            <ul className="ui-ds-gon">
              {c.thayDoiThauPhu.map((t) => (
                <li key={t.id}>
                  <a href={href(`thay-doi/${t.id}`)}>{t.so}</a> <StatusBadge tone={STATUS_TONE[t.trangThai]}>{STATUS_LABELS[t.trangThai] ?? t.trangThai}</StatusBadge>
                </li>
              ))}
            </ul>
          )}
          {pushable && contract && <PushDownForm c={c} contract={contract} />}
        </Card>
      )}
    </>
  );
}

/** Sửa phần đầu và căn cứ khi còn nháp (PUT /thay-doi/:id không gửi `dong` thì dòng giữ nguyên). */
function HeaderEditor({ c, reload }: { c: ChangeDetail; reload: () => void }) {
  const start = () => ({ tieuDe: c.tieuDe, moTa: c.moTa ?? '', nguonGoc: c.nguonGoc, ngaySuViec: c.ngaySuViec.slice(0, 10) });
  const [form, setForm] = useState(start);
  const [sources, setSources] = useState(() => c.canCu.map(sourceKey));
  useRefill(c, () => {
    setForm(start());
    setSources(c.canCu.map(sourceKey));
  });
  const events = useLoad(() => api.get<BasisEvents>(`/hop-dong/${c.hopDongId}/thay-doi/su-kien-can-cu`), [c.hopDongId]);
  const leads = useLoad(() => api.get<OpenLeads>(`/du-an/${c.projectId}/thay-doi/dau-moi`), [c.projectId]);
  const set = (change: Partial<ReturnType<typeof start>>) => setForm((old) => ({ ...old, ...change }));
  const options = basisOptions(events.data, leads.data, c.canCu);
  // M11-5b: căn cứ loại bản vẽ, đề trình, tồn tại. Danh sách nào không tải được (không có quyền, mất mạng) thì bỏ qua loại đó.
  const drawings = useLoad(() => api.get<DrawingOption[]>(`/du-an/${c.projectId}/ban-ve`), [c.projectId]);
  const submittals = useLoad(() => api.get<NumberedOption[]>(`/du-an/${c.projectId}/de-trinh`), [c.projectId]);
  const issues = useLoad(() => api.get<NumberedOption[]>(`/du-an/${c.projectId}/ton-tai`), [c.projectId]);
  const [search, setSearch] = useState('');
  const extras = extraBasisOptions(drawings.data, submittals.data, issues.data).filter((o) => !options.some((m) => m.key === o.key));
  const shown = filterBasisOptions(extras, sources, search);
  const toggle = (key: string, on: boolean) => setSources((old) => (on ? [...old, key] : old.filter((k) => k !== key)));
  return (
    <Card title="Sửa thông tin và căn cứ">
      <form onSubmit={(e) => e.preventDefault()} aria-label="Sửa thông tin và căn cứ">
        <div className="ui-luoi-o">
          <TextInput label="Tiêu đề" required maxLength={300} value={form.tieuDe} onChange={(e) => set({ tieuDe: e.target.value })} />
          <SelectInput label="Nguồn gốc" required value={form.nguonGoc} onChange={(e) => set({ nguonGoc: e.target.value })}>
            {Object.entries(ORIGIN_LABELS).map(([code, text]) => (
              <option key={code} value={code}>
                {text}
              </option>
            ))}
          </SelectInput>
          <DateInput label="Ngày xảy ra sự việc" required max={todayInput()} value={form.ngaySuViec} onChange={(e) => set({ ngaySuViec: e.target.value })} />
          <TextArea label="Mô tả" rows={4} maxLength={4000} value={form.moTa} onChange={(e) => set({ moTa: e.target.value })} />
        </div>
        <div role="group" aria-label="Chọn căn cứ">
          <strong>Căn cứ</strong>
          {c.loai === 'GIA_HAN' && events.data && <p className="ui-chu-phu ui-chu-nho">Tổng số ngày dừng theo các lệnh dừng của dự án: {events.data.tongNgayDungThamKhao} ngày — chỉ để tham khảo, phần mềm không đề xuất số ngày gia hạn (PL-27, CHUA-DOI-CHIEU).</p>}
          {options.length === 0 && <p className="ui-chu-phu">{events.loading || leads.loading ? 'Đang tải danh sách căn cứ…' : 'Dự án chưa có phiếu hỏi đáp, sự việc nhật ký hay lệnh dừng nào để chọn.'}</p>}
          {options.map((o) => (
            <CheckInput key={o.key} checked={sources.includes(o.key)} onChange={(e) => toggle(o.key, e.target.checked)}>
              {o.nhan}
            </CheckInput>
          ))}
        </div>
        <Collapsible title={`Căn cứ là bản vẽ, đề trình, tồn tại (${extras.filter((o) => sources.includes(o.key)).length} đang chọn)`}>
          <div role="group" aria-label="Chọn căn cứ là bản vẽ, đề trình, tồn tại">
            {extras.length === 0 ? (
              <p className="ui-chu-phu">{drawings.loading || submittals.loading || issues.loading ? 'Đang tải bản vẽ, đề trình, tồn tại…' : 'Dự án chưa có bản vẽ hiện hành, đề trình hay tồn tại nào để chọn.'}</p>
            ) : (
              <>
                <TextInput label="Tìm bản vẽ, đề trình, tồn tại" value={search} onChange={(e) => setSearch(e.target.value)} hint="Gõ số hiệu hoặc một phần tên." />
                {shown.hien.map((o) => (
                  <CheckInput key={o.key} checked={sources.includes(o.key)} onChange={(e) => toggle(o.key, e.target.checked)}>
                    {o.nhan}
                  </CheckInput>
                ))}
                {shown.an > 0 && <p className="ui-chu-phu ui-chu-nho">Còn {shown.an} mục chưa hiện — gõ thêm chữ để tìm.</p>}
                <p className="ui-chu-phu ui-chu-nho">Bản vẽ: chỉ chọn được bản hiện hành để thi công và bản hoàn công. Phần mềm chỉ ghi liên kết, không chép nội dung.</p>
              </>
            )}
          </div>
        </Collapsible>
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/thay-doi/${c.id}`, toHeaderPayload(form, sources))} onDone={reload}>
            Lưu thông tin
          </ActionButton>
        </div>
      </form>
    </Card>
  );
}

/** docs/47 mục 4.8: lập thay đổi NHÁP trên một hợp đồng giao thầu con, chép các dòng có dòng giao thầu tương ứng. */
function PushDownForm({ c, contract }: { c: ChangeDetail; contract: ContractInfo }) {
  const [target, setTarget] = useState(contract.subcontracts[0]?.id ?? '');
  return (
    <div className="ui-thanh">
      <SelectInput label="Hợp đồng thầu phụ" value={target} onChange={(e) => setTarget(e.target.value)}>
        {contract.subcontracts.map((s) => (
          <option key={s.id} value={s.id}>
            {s.number}
          </option>
        ))}
      </SelectInput>
      <ActionButton variant="phu" action={() => api.post<{ id: string }>(`/thay-doi/${c.id}/tao-cho-thau-phu`, { hopDongThauPhuId: target })} onDone={(created) => goTo(`thay-doi/${(created as { id: string }).id}/dong`)}>
        Tạo thay đổi cho thầu phụ
      </ActionButton>
    </div>
  );
}

// ---------------------------------------------------------------- Dòng

function LinesTab(props: { c: ChangeDetail; editable: boolean; contract: ContractInfo | null; reload: () => void }) {
  return (
    <>
      <LinesBody {...props} />
      <BasisEventsCard c={props.c} />
    </>
  );
}

/**
 * M11-5b (docs/47 mục 4.7, 6.2): bảng sự kiện căn cứ gợi ý của hợp đồng — lệnh dừng (kèm số ngày dừng), sự việc nhật ký, phiếu hỏi
 * đáp có ảnh hưởng tiến độ, phát sinh. PL-27 (CHUA-DOI-CHIEU): chỉ để tham khảo; phần mềm KHÔNG đề xuất số ngày gia hạn hay số tiền.
 */
function BasisEventsCard({ c }: { c: ChangeDetail }) {
  const events = useLoad(() => api.get<BasisEvents>(`/hop-dong/${c.hopDongId}/thay-doi/su-kien-can-cu`), [c.hopDongId]);
  if (!events.data) return events.error ? <p className="ui-chu-phu ui-chu-nho">Chưa tải được bảng sự kiện căn cứ gợi ý: {events.error}</p> : null;
  const rows = basisEventRows(events.data, c.canCu);
  return (
    <Card title="Sự kiện căn cứ gợi ý">
      {c.loai === 'GIA_HAN' && (
        <p>
          Tổng số ngày dừng theo các lệnh dừng: <strong>{events.data.tongNgayDungThamKhao} ngày</strong> <span className="ui-chu-phu">(tham khảo)</span>
        </p>
      )}
      {rows.length === 0 ? (
        <p className="ui-chu-phu">Hợp đồng chưa có lệnh dừng, sự việc nhật ký, phiếu hỏi đáp ảnh hưởng tiến độ hay phát sinh nào.</p>
      ) : (
        <Table aria-label="Sự kiện căn cứ gợi ý">
          <thead>
            <tr>
              <th>Loại</th>
              <th>Ngày</th>
              <th>Nội dung</th>
              <th>Ghi chú</th>
              <th>Căn cứ của thay đổi này</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.loai}</td>
                <td>{r.ngay ? <span className="ui-khong-xuong-dong">{formatDate(r.ngay)}</span> : '—'}</td>
                <td className="ui-cot-rong">{r.thayDoiId && r.thayDoiId !== c.id ? <a href={href(`thay-doi/${r.thayDoiId}`)}>{r.noiDung}</a> : r.noiDung}</td>
                <td>{r.ghiChu || '—'}</td>
                <td>{r.thayDoiId ? (r.thayDoiId === c.id ? 'Chính thay đổi này' : '—') : r.daGan ? <StatusBadge tone="dat">Đã gắn</StatusBadge> : <StatusBadge tone="nhap">Chưa gắn</StatusBadge>}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <p className="ui-chu-phu ui-chu-nho">Chỉ để tham khảo: phần mềm không đề xuất số ngày gia hạn hay số tiền (PL-27, CHUA-DOI-CHIEU). Gắn căn cứ ở thẻ Nội dung khi thay đổi còn nháp.</p>
    </Card>
  );
}

function LinesBody({ c, editable, contract, reload }: { c: ChangeDetail; editable: boolean; contract: ContractInfo | null; reload: () => void }) {
  if (c.loai === 'GIA_HAN') return <TimeLines c={c} editable={editable} reload={reload} />;
  if (c.loai === 'DIEU_CHINH_GIA') return <PriceLines c={c} editable={editable} reload={reload} />;
  const hidden = c.daCheDonGia === true;
  return (
    <>
      {/* PL-25 (CHUA-DOI-CHIEU): phần mềm không tự chọn hay tự tính đơn giá; chỉ nhắc kiểm tra căn cứ. */}
      <Notice passive tone="cho" title="PL-25 (CHUA-DOI-CHIEU):">
        Phần mềm không tự chọn hay tự tính đơn giá phát sinh. Hãy kiểm tra căn cứ xác định đơn giá theo hợp đồng và quy định; với phần trọn gói, kiểm tra điều khoản hợp đồng về phát sinh. Thành tiền mỗi dòng do máy chủ tính, làm tròn theo quy tắc của hợp đồng rồi mới cộng.
      </Notice>
      {c.dong.length === 0 ? (
        <EmptyState title="Thay đổi chưa có dòng phát sinh." hint={editable ? 'Thêm dòng BOQ có sẵn hoặc công việc mới ở khung bên dưới.' : 'Người lập thêm dòng khi thay đổi còn nháp.'} />
      ) : (
        <Table aria-label="Dòng phát sinh">
          <thead>
            <tr>
              <th>Mã hiệu</th>
              <th>Nội dung</th>
              <th>Đơn vị</th>
              <th className="num">Khối lượng tăng giảm</th>
              <th className="num">Đơn giá đề nghị (đồng)</th>
              <th>Căn cứ đơn giá</th>
              <th className="num">Thành tiền đề nghị (đồng)</th>
              <th className="num">Khối lượng chấp thuận</th>
              <th className="num">Đơn giá chấp thuận (đồng)</th>
              <th className="num">Thành tiền chấp thuận (đồng)</th>
            </tr>
          </thead>
          <tbody>
            {c.dong.map((l) => (
              <tr key={l.id}>
                <td>{l.ma ?? '—'}</td>
                <td className="ui-cot-rong">
                  {l.noiDung} {l.congViecMoi && <StatusBadge tone="tin">Công việc mới</StatusBadge>}
                  <div className="ui-chu-phu ui-chu-nho">
                    Phần {l.maPhan ?? '—'} · {label(l.loaiGia).toLowerCase()}
                    {l.muc ? ` · ${l.muc}` : ''}
                  </div>
                </td>
                <td>{l.donVi ?? '—'}</td>
                <td className="num">{formatQuantity(l.khoiLuong)}</td>
                <td className="num">{money(l.unitPrice, l.daCheDonGia)}</td>
                <td>
                  {l.canCuDonGia ? PRICE_BASIS_LABELS[l.canCuDonGia] : <StatusBadge tone="cho">Chưa ghi căn cứ</StatusBadge>}
                  {l.ghiChuCanCu && <div className="ui-chu-phu ui-chu-nho">{l.ghiChuCanCu}</div>}
                </td>
                <td className="num">{money(l.amount, l.daCheDonGia)}</td>
                <td className="num">{formatQuantity(l.khoiLuongChapThuan)}</td>
                <td className="num">{money(l.approvedUnitPrice, l.daCheDonGia && l.khoiLuongChapThuan !== null)}</td>
                <td className="num">{money(l.approvedAmount, l.daCheDonGia && l.khoiLuongChapThuan !== null)}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={6}>
                <strong>Tổng</strong>
              </td>
              <td className="num">
                <strong>{money(c.giaTriDeNghi, hidden)}</strong>
              </td>
              <td colSpan={2} />
              <td className="num">
                <strong>{money(c.giaTriChapThuan, hidden && c.ngayQuyetDinh !== null)}</strong>
              </td>
            </tr>
          </tbody>
        </Table>
      )}
      {editable &&
        (hidden ? (
          <p className="ui-chu-phu">Bạn không được xem đơn giá giao thầu nên không sửa được dòng phát sinh của hợp đồng giao thầu.</p>
        ) : (
          <LinesEditor c={c} contract={contract} reload={reload} />
        ))}
      {!editable && c.trangThai !== 'NHAP' && <p className="ui-chu-phu ui-chu-nho">Dòng chỉ sửa được khi thay đổi còn nháp; số đề nghị đã được chụp lại khi trình duyệt.</p>}
    </>
  );
}

/** Nhập dòng phát sinh: chọn dòng BOQ có sẵn (tăng, giảm khối lượng) hoặc thêm công việc mới chưa có trong BOQ. */
function LinesEditor({ c, contract, reload }: { c: ChangeDetail; contract: ContractInfo | null; reload: () => void }) {
  const boq = useLoad(() => api.get<{ dong: BoqOption[] }>(`/hop-dong/${c.hopDongId}/boq`), [c.hopDongId]);
  const [drafts, setDrafts] = useState<LineDraft[]>(() => toLineDrafts(c.dong));
  useRefill(c, () => setDrafts(toLineDrafts(c.dong)));
  const setDraft = (i: number, change: Partial<LineDraft>) => setDrafts((old) => old.map((d, j) => (j === i ? { ...d, ...change } : d)));
  const boqLines = boq.data?.dong ?? [];
  const parts = contract?.parts ?? [];
  // M11-5b: công việc mới gắn được hạng mục WBS của dự án (không bắt buộc); máy chủ kiểm hạng mục thuộc đúng dự án.
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${c.projectId}/hang-muc`), [c.projectId]);
  const wbsOptions = flattenWbs(wbs.data ?? []);
  const basisSelect = (d: LineDraft, i: number) => (
    <SelectInput label={`Căn cứ đơn giá ${i + 1}`} value={d.canCuDonGia} onChange={(e) => setDraft(i, { canCuDonGia: e.target.value as PriceBasis | '' })}>
      <option value="">Chọn căn cứ</option>
      {Object.entries(PRICE_BASIS_LABELS).map(([code, text]) => (
        <option key={code} value={code}>
          {text}
        </option>
      ))}
    </SelectInput>
  );
  return (
    <Card title="Sửa dòng phát sinh">
      <form onSubmit={(e) => e.preventDefault()} aria-label="Sửa dòng phát sinh">
        <div className="ui-dong-lap">
          {drafts.length === 0 && <p className="ui-chu-phu">Chưa có dòng nào. Thêm dòng BOQ có sẵn hoặc công việc mới.</p>}
          {drafts.map((d, i) => {
            const chosen = boqLines.find((b) => b.lineKey === d.dongBoqKey);
            const priceHint = d.donGia ? `${formatMoney(d.donGia)} đồng` : undefined;
            return (
              <FormSection key={i} title={`Dòng ${i + 1} — ${d.moi ? 'công việc mới' : 'dòng BOQ có sẵn'}`}>
                  {d.moi ? (
                    <>
                      <SelectInput label={`Phần hợp đồng ${i + 1}`} required value={d.phanId} onChange={(e) => setDraft(i, { phanId: e.target.value })}>
                        <option value="">Chọn phần hợp đồng</option>
                        {parts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code} — {p.name} ({label(p.priceType).toLowerCase()})
                          </option>
                        ))}
                      </SelectInput>
                      <TextInput label={`Mã hiệu ${i + 1}`} value={d.ma} onChange={(e) => setDraft(i, { ma: e.target.value })} />
                      <TextInput label={`Nội dung công việc ${i + 1}`} required value={d.noiDung} onChange={(e) => setDraft(i, { noiDung: e.target.value })} />
                      <TextInput label={`Đơn vị ${i + 1}`} required value={d.donVi} onChange={(e) => setDraft(i, { donVi: e.target.value })} />
                      <SelectInput label={`Hạng mục ${i + 1}`} value={d.hangMucId ?? ''} onChange={(e) => setDraft(i, { hangMucId: e.target.value || null })} hint={wbs.error ? 'Chưa tải được cây hạng mục.' : undefined}>
                        <option value="">{wbs.loading ? 'Đang tải hạng mục…' : 'Không gắn hạng mục'}</option>
                        {/* Hạng mục đã lưu mà cây chưa tải được vẫn giữ để lưu lại không bị mất. */}
                        {d.hangMucId && !wbsOptions.some((w) => w.id === d.hangMucId) && <option value={d.hangMucId}>Hạng mục đã gắn</option>}
                        {wbsOptions.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.label}
                          </option>
                        ))}
                      </SelectInput>
                      <TextInput label={`Mục ${i + 1}`} value={d.muc} onChange={(e) => setDraft(i, { muc: e.target.value })} />
                    </>
                  ) : (
                    <SelectInput
                      label={`Dòng BOQ ${i + 1}`}
                      required
                      value={d.dongBoqKey}
                      onChange={(e) => setDraft(i, { dongBoqKey: e.target.value })}
                      hint={chosen ? `Hợp đồng: ${formatQuantity(chosen.quantity)} ${chosen.unit ?? ''} · đơn giá ${formatMoney(chosen.unitPrice)} đồng` : undefined}
                    >
                      <option value="">{boq.loading ? 'Đang tải BOQ…' : 'Chọn dòng BOQ'}</option>
                      {/* Dòng đã lưu mà không còn trong phiên bản hiện hành vẫn hiện để người lập thấy và đổi. */}
                      {d.dongBoqKey && !chosen && <option value={d.dongBoqKey}>{d.noiDung || 'Dòng không còn trong phiên bản hiện hành'}</option>}
                      {boqLines.map((b) => (
                        <option key={b.lineKey} value={b.lineKey}>
                          {b.code ? `${b.code} — ` : ''}
                          {b.description}
                        </option>
                      ))}
                    </SelectInput>
                  )}
                  <TextInput label={`Khối lượng tăng giảm ${i + 1}`} required inputMode="decimal" value={d.khoiLuong} onChange={(e) => setDraft(i, { khoiLuong: e.target.value })} hint="Tăng ghi số dương, giảm ghi số âm (ví dụ -12,5)." />
                  <TextInput
                    label={`Đơn giá đề nghị ${i + 1} (đồng)`}
                    required={d.moi}
                    inputMode="numeric"
                    value={d.donGia}
                    onChange={(e) => setDraft(i, { donGia: digits(e.target.value), ...(d.moi || digits(e.target.value) ? {} : { canCuDonGia: 'DON_GIA_HOP_DONG' as const }) })}
                    hint={priceHint ?? (d.moi ? 'Người lập tự ghi; phần mềm không tự chọn đơn giá.' : 'Để trống = đơn giá hợp đồng.')}
                  />
                  {(d.moi || d.donGia !== '') && basisSelect(d, i)}
                  {(d.moi || d.donGia !== '') && <TextInput label={`Ghi chú căn cứ ${i + 1}`} value={d.ghiChuCanCu} onChange={(e) => setDraft(i, { ghiChuCanCu: e.target.value })} />}
                  <Button variant="phu" onClick={() => setDrafts((old) => old.filter((_, j) => j !== i))}>
                    Bỏ dòng {i + 1}
                  </Button>
              </FormSection>
            );
          })}
        </div>
        <div className="ui-thanh">
          <Button variant="phu" onClick={() => setDrafts((old) => [...old, emptyLine(false)])}>
            Thêm dòng BOQ có sẵn
          </Button>
          <Button variant="phu" onClick={() => setDrafts((old) => [...old, emptyLine(true)])}>
            Thêm công việc mới
          </Button>
          <ActionButton action={async () => api.put(`/thay-doi/${c.id}`, { ...toHeaderPayload({ tieuDe: c.tieuDe, moTa: c.moTa ?? '', nguonGoc: c.nguonGoc, ngaySuViec: c.ngaySuViec.slice(0, 10) }, c.canCu.map(sourceKey)), dong: toLinesPayload(drafts) })} onDone={reload}>
            Lưu dòng
          </ActionButton>
          <Button variant="phu" onClick={() => setDrafts(toLineDrafts(c.dong))}>
            Bỏ thay đổi
          </Button>
        </div>
      </form>
    </Card>
  );
}

const headerOf = (c: ChangeDetail) => toHeaderPayload({ tieuDe: c.tieuDe, moTa: c.moTa ?? '', nguonGoc: c.nguonGoc, ngaySuViec: c.ngaySuViec.slice(0, 10) }, c.canCu.map(sourceKey));

/** Dòng gia hạn theo mốc hợp đồng (PL-27, CHUA-DOI-CHIEU); còn nháp thì nhập được ở khung bên dưới. */
function TimeLines({ c, editable, reload }: { c: ChangeDetail; editable: boolean; reload: () => void }) {
  if (c.giaHan.length === 0) {
    return (
      <>
        <EmptyState title="Thay đổi chưa có dòng gia hạn theo mốc hợp đồng." hint={editable ? 'Chọn mốc và ghi số ngày ở khung bên dưới.' : 'Người lập ghi số ngày theo mốc khi thay đổi còn nháp.'} />
        {editable && <TimeLinesEditor c={c} reload={reload} />}
      </>
    );
  }
  return (
    <>
      <Table aria-label="Dòng gia hạn theo mốc">
        <thead>
          <tr>
            <th>Mã mốc</th>
            <th>Mốc hợp đồng</th>
            <th className="num">Số ngày đề nghị</th>
            <th className="num">Số ngày chấp thuận</th>
          </tr>
        </thead>
        <tbody>
          {c.giaHan.map((l) => (
            <tr key={l.id}>
              <td>{l.maMoc}</td>
              <td className="ui-cot-rong">{l.tenMoc}</td>
              <td className="num">{l.soNgay}</td>
              <td className="num">{l.soNgayChapThuan ?? '—'}</td>
            </tr>
          ))}
          <tr>
            <td colSpan={2}>
              <strong>Tổng</strong>
            </td>
            <td className="num">
              <strong>{c.soNgayDeNghi}</strong>
            </td>
            <td className="num">
              <strong>{c.soNgayChapThuan ?? '—'}</strong>
            </td>
          </tr>
        </tbody>
      </Table>
      <p className="ui-chu-phu ui-chu-nho">Số ngày âm là rút ngắn. Gia hạn đã chấp thuận có hiệu lực về ngày của mốc từ ngày quyết định, không cần chờ phụ lục. Phần mềm không tính tiền phạt chậm tiến độ.</p>
      {editable && <TimeLinesEditor c={c} reload={reload} />}
    </>
  );
}

/** M11-6: nhập dòng gia hạn theo mốc. PL-27 (CHUA-DOI-CHIEU): số ngày do người lập ghi; phần mềm không đề xuất, không lấy từ tổng ngày dừng. */
function TimeLinesEditor({ c, reload }: { c: ChangeDetail; reload: () => void }) {
  const board = useLoad(() => api.get<MilestoneBoard>(`/hop-dong/${c.hopDongId}/moc`), [c.hopDongId]);
  const [drafts, setDrafts] = useState<TimeDraft[]>(() => toTimeDrafts(c.giaHan));
  useRefill(c, () => setDrafts(toTimeDrafts(c.giaHan)));
  const setDraft = (i: number, change: Partial<TimeDraft>) => setDrafts((old) => old.map((d, j) => (j === i ? { ...d, ...change } : d)));
  const milestones = board.data?.moc ?? [];
  return (
    <Card title="Sửa dòng gia hạn">
      <form onSubmit={(e) => e.preventDefault()} aria-label="Sửa dòng gia hạn">
        {board.data && milestones.length === 0 && (
          <Notice passive tone="cho">
            Hợp đồng chưa có mốc nào. Thêm mốc ở <a href={href(`hop-dong/${c.hopDongId}/moc`)}>thẻ Mốc của hợp đồng</a> rồi quay lại ghi số ngày gia hạn.
          </Notice>
        )}
        <div className="ui-dong-lap">
          {drafts.map((d, i) => {
            const chosen = milestones.find((m) => m.id === d.mocId);
            return (
              <div key={i} className="ui-luoi-o">
                <SelectInput label={`Mốc hợp đồng ${i + 1}`} required value={d.mocId} onChange={(e) => setDraft(i, { mocId: e.target.value })} hint={chosen ? `Ngày hiện hành ${formatDate(chosen.ngayHienHanh)}, đã gia hạn ${chosen.soNgayDaGiaHan} ngày` : undefined}>
                  <option value="">{board.loading ? 'Đang tải mốc…' : 'Chọn mốc'}</option>
                  {milestones.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.ma} — {m.ten}
                    </option>
                  ))}
                </SelectInput>
                <TextInput label={`Số ngày gia hạn ${i + 1}`} required inputMode="numeric" value={d.soNgay} onChange={(e) => setDraft(i, { soNgay: e.target.value.replace(/[^\d-]/g, '') })} hint="Số nguyên khác 0; ghi số âm nếu rút ngắn." />
                <Button variant="phu" onClick={() => setDrafts((old) => old.filter((_, j) => j !== i))}>
                  Bỏ dòng gia hạn {i + 1}
                </Button>
              </div>
            );
          })}
        </div>
        <div className="ui-thanh">
          <Button variant="phu" onClick={() => setDrafts((old) => [...old, { mocId: '', soNgay: '' }])}>
            Thêm dòng gia hạn
          </Button>
          <ActionButton action={async () => api.put(`/thay-doi/${c.id}`, { ...headerOf(c), giaHan: toTimeLinesPayload(drafts) })} onDone={reload}>
            Lưu dòng gia hạn
          </ActionButton>
        </div>
        <p className="ui-chu-phu ui-chu-nho">Số ngày đề nghị của thay đổi là tổng các dòng, do máy chủ cộng. Phần mềm không đề xuất số ngày (PL-27, CHUA-DOI-CHIEU).</p>
      </form>
    </Card>
  );
}

/** Dòng điều chỉnh giá (PL-26, CHUA-DOI-CHIEU); còn nháp thì nhập được ở khung bên dưới. Không có công thức điều chỉnh theo chỉ số giá. */
function PriceLines({ c, editable, reload }: { c: ChangeDetail; editable: boolean; reload: () => void }) {
  return (
    <>
      <Notice passive tone="cho" title="PL-26 (CHUA-DOI-CHIEU):">
        Phần mềm không tính công thức điều chỉnh giá theo chỉ số: người lập ghi đơn giá hoặc số tiền điều chỉnh và đính kèm bảng tính của mình. Hãy kiểm tra điều khoản điều chỉnh giá của hợp đồng.
      </Notice>
      {c.dieuChinhGia.length === 0 ? (
        <EmptyState title="Thay đổi chưa có dòng điều chỉnh giá." hint={editable ? 'Thêm dòng theo đơn giá hoặc theo số tiền ở khung bên dưới.' : 'Người lập ghi dòng điều chỉnh giá khi thay đổi còn nháp.'} />
      ) : (
        <Table aria-label="Dòng điều chỉnh giá">
          <thead>
            <tr>
              <th>Cách</th>
              <th>Diễn giải</th>
              <th>Áp dụng</th>
              <th className="num">Đơn giá hợp đồng (đồng)</th>
              <th className="num">Đơn giá điều chỉnh đề nghị (đồng)</th>
              <th className="num">Đơn giá điều chỉnh chấp thuận (đồng)</th>
              <th className="num">Số tiền đề nghị (đồng)</th>
              <th className="num">Số tiền chấp thuận (đồng)</th>
            </tr>
          </thead>
          <tbody>
            {c.dieuChinhGia.map((l) => {
              const unit = l.cach === 'DON_GIA';
              return (
                <tr key={l.id}>
                  <td>{PRICE_MODE_LABELS[l.cach] ?? l.cach}</td>
                  <td className="ui-cot-rong">
                    {l.dienGiai}
                    {l.maPhan && (
                      <div className="ui-chu-phu ui-chu-nho">
                        Phần {l.maPhan} · {label(l.loaiGia).toLowerCase()}
                      </div>
                    )}
                  </td>
                  <td>{unit ? <span className="ui-khong-xuong-dong">{`${formatDate(l.tuNgay)} – ${formatDate(l.denNgay)}`}</span> : l.kyThanhToanId ? <a href={href(`thanh-toan/${l.kyThanhToanId}/tong-hop`)}>Đã đưa vào kỳ</a> : 'Chưa đưa vào kỳ'}</td>
                  <td className="num">{unit ? money(l.donGiaHopDong, l.daCheDonGia) : '—'}</td>
                  <td className="num">{unit ? money(l.donGia, l.daCheDonGia) : '—'}</td>
                  <td className="num">{unit ? money(l.donGiaChapThuan, l.daCheDonGia && c.ngayQuyetDinh !== null) : '—'}</td>
                  <td className="num">{unit ? '—' : money(l.soTien, l.daCheDonGia)}</td>
                  <td className="num">{unit ? '—' : money(l.soTienChapThuan, l.daCheDonGia && c.ngayQuyetDinh !== null)}</td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {c.canDieuChinhKyThanhToan.length > 0 && (
        <Card title="Cần điều chỉnh ở kỳ thanh toán sau" tone="cho">
          <ul className="ui-ds-gon">
            {c.canDieuChinhKyThanhToan.map((a) => (
              <li key={a.id}>
                {a.lyDo}
                {a.soTien !== null ? ` — ${formatMoney(a.soTien)} đồng` : ''} {a.daDuaVaoKyId ? <a href={href(`thanh-toan/${a.daDuaVaoKyId}/tong-hop`)}>đã đưa vào kỳ</a> : <StatusBadge tone="cho">Chưa đưa vào kỳ</StatusBadge>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {editable && (c.daCheDonGia ? <p className="ui-chu-phu">Bạn không được xem đơn giá giao thầu nên không sửa được dòng điều chỉnh giá của hợp đồng giao thầu.</p> : <PriceLinesEditor c={c} reload={reload} />)}
    </>
  );
}

/**
 * M11-6: nhập dòng điều chỉnh giá, hai cách. Theo ĐƠN GIÁ: dòng BOQ, khoảng ngày áp dụng, đơn giá điều chỉnh — phần chênh từng kỳ
 * do máy chủ tính theo khối lượng kỳ có ngày cuối kỳ trong khoảng. Theo SỐ TIỀN: một số tiền (có thể âm) kèm diễn giải.
 * PL-26 (CHUA-DOI-CHIEU): phần mềm không tính đơn giá điều chỉnh; người lập ghi và đính kèm bảng tính ở thẻ Tệp.
 */
function PriceLinesEditor({ c, reload }: { c: ChangeDetail; reload: () => void }) {
  const boq = useLoad(() => api.get<{ dong: BoqOption[] }>(`/hop-dong/${c.hopDongId}/boq`), [c.hopDongId]);
  const [drafts, setDrafts] = useState<PriceDraft[]>(() => toPriceDrafts(c.dieuChinhGia));
  useRefill(c, () => setDrafts(toPriceDrafts(c.dieuChinhGia)));
  const setDraft = (i: number, change: Partial<PriceDraft>) => setDrafts((old) => old.map((d, j) => (j === i ? { ...d, ...change } : d)));
  const boqLines = boq.data?.dong ?? [];
  return (
    <Card title="Sửa dòng điều chỉnh giá">
      <form onSubmit={(e) => e.preventDefault()} aria-label="Sửa dòng điều chỉnh giá">
        <div className="ui-dong-lap">
          {drafts.length === 0 && <p className="ui-chu-phu">Chưa có dòng nào. Thêm dòng theo đơn giá hoặc theo số tiền.</p>}
          {drafts.map((d, i) => {
            const chosen = boqLines.find((b) => b.lineKey === d.dongBoqKey);
            return (
              <FormSection key={i} title={`Dòng ${i + 1} — ${PRICE_MODE_LABELS[d.cach].toLowerCase()}`}>
                {d.cach === 'DON_GIA' ? (
                  <>
                    <SelectInput label={`Dòng BOQ điều chỉnh ${i + 1}`} required value={d.dongBoqKey} onChange={(e) => setDraft(i, { dongBoqKey: e.target.value })} hint={chosen ? `Đơn giá hợp đồng ${formatMoney(chosen.unitPrice)} đồng/${chosen.unit ?? ''}` : undefined}>
                      <option value="">{boq.loading ? 'Đang tải BOQ…' : 'Chọn dòng BOQ'}</option>
                      {boqLines.map((b) => (
                        <option key={b.lineKey} value={b.lineKey}>
                          {b.code ? `${b.code} — ` : ''}
                          {b.description}
                        </option>
                      ))}
                    </SelectInput>
                    <DateInput label={`Áp dụng từ ngày ${i + 1}`} required value={d.tuNgay} onChange={(e) => setDraft(i, { tuNgay: e.target.value })} />
                    <DateInput label={`Áp dụng đến ngày ${i + 1}`} required value={d.denNgay} onChange={(e) => setDraft(i, { denNgay: e.target.value })} hint="Kỳ thanh toán có ngày cuối kỳ trong khoảng này mới tính chênh." />
                    <TextInput label={`Đơn giá điều chỉnh ${i + 1} (đồng)`} required inputMode="numeric" value={d.donGia} onChange={(e) => setDraft(i, { donGia: digits(e.target.value) })} hint={d.donGia ? `${formatMoney(d.donGia)} đồng` : 'Người lập tự ghi; phần mềm không tính đơn giá.'} />
                  </>
                ) : (
                  <>
                    <TextInput label={`Diễn giải ${i + 1}`} required maxLength={1000} value={d.dienGiai} onChange={(e) => setDraft(i, { dienGiai: e.target.value })} />
                    <TextInput label={`Số tiền điều chỉnh ${i + 1} (đồng, có thể âm)`} required value={d.soTien} onChange={(e) => setDraft(i, { soTien: e.target.value.replace(/[^\d-]/g, '') })} hint={d.soTien && d.soTien !== '-' ? `${formatMoney(d.soTien)} đồng` : undefined} />
                  </>
                )}
                <Button variant="phu" onClick={() => setDrafts((old) => old.filter((_, j) => j !== i))}>
                  Bỏ dòng điều chỉnh {i + 1}
                </Button>
              </FormSection>
            );
          })}
        </div>
        <div className="ui-thanh">
          <Button variant="phu" onClick={() => setDrafts((old) => [...old, emptyPriceDraft('DON_GIA')])}>
            Thêm dòng theo đơn giá
          </Button>
          <Button variant="phu" onClick={() => setDrafts((old) => [...old, emptyPriceDraft('SO_TIEN')])}>
            Thêm dòng theo số tiền
          </Button>
          <ActionButton action={async () => api.put(`/thay-doi/${c.id}`, { ...headerOf(c), dieuChinhGia: toPriceLinesPayload(drafts) })} onDone={reload}>
            Lưu dòng điều chỉnh giá
          </ActionButton>
        </div>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------- Duyệt, quyết định của bên giao thầu

function ApprovalTab({ c, actions, reload }: { c: ChangeDetail; actions: ChangeAction[]; reload: () => void }) {
  const own = c.chieuHopDong === 'GIAO_THAU';
  const lastLevel = c.capDuyet.filter((s) => !s.daDuyet).length === 1;
  const decided = c.ngayQuyetDinh !== null;
  return (
    <>
      <Card title="Duyệt nội bộ">
        {c.capDuyet.length === 0 ? (
          <p className="ui-chu-phu">Các cấp duyệt được xác định theo hạn mức cấu hình khi trình duyệt. Thay đổi chưa được trình.</p>
        ) : (
          <Table aria-label="Các cấp duyệt nội bộ">
            <thead>
              <tr>
                <th>Cấp</th>
                <th>Vai trò cần</th>
                <th>Trạng thái</th>
                <th>Người duyệt</th>
                <th>Thời điểm</th>
                <th>Ý kiến</th>
              </tr>
            </thead>
            <tbody>
              {c.capDuyet.map((s) => (
                <tr key={s.cap}>
                  <td>Cấp {s.cap}</td>
                  <td>{roleName(s.vaiTro)}</td>
                  <td>
                    <StatusBadge tone={s.daDuyet ? 'dat' : c.trangThai === 'CHO_DUYET' ? 'cho' : 'nhap'}>{s.daDuyet ? 'Đã duyệt' : c.trangThai === 'CHO_DUYET' ? 'Đang chờ' : 'Chưa duyệt'}</StatusBadge>
                  </td>
                  <td>{s.nguoi ?? '—'}</td>
                  <td>{dateTime(s.luc)}</td>
                  <td className="ui-cot-rong">{s.yKien ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p className="ui-chu-phu ui-chu-nho">Hạn mức duyệt là cấu hình của công ty. Người lập, người trình không tự duyệt; một người không duyệt hai cấp của cùng một thay đổi.</p>
        {c.lichSuDuyet.length > 0 && (
          <ul className="ui-ds-gon" aria-label="Lịch sử duyệt">
            {c.lichSuDuyet.map((a, i) => (
              <li key={i}>
                Lần trình {a.lanTrinh}, cấp {a.cap} ({roleName(a.vaiTro)}): <StatusBadge tone={a.quyetDinh === 'DUYET' ? 'dat' : 'cho'}>{a.quyetDinh === 'DUYET' ? 'Duyệt' : 'Trả lại'}</StatusBadge> — {a.nguoi ?? '—'}, {dateTime(a.luc)}
                {a.yKien ? `: ${a.yKien}` : ''}
              </li>
            ))}
          </ul>
        )}
        {actions.includes('DUYET') && own && lastLevel && canPartialApprove(c) && <PartialApproveForm c={c} reload={reload} />}
      </Card>
      {/* M14-3: khung Luồng duyệt dùng chung — bảng hạn mức đã áp, duyệt thay cho ai, đang chờ ai. */}
      <ApprovalFlow key={`${c.trangThai}-${c.lichSuDuyet.length}`} loai="THAY_DOI_HOP_DONG" chungTuId={c.id} />
      <Card title={own ? 'Quyết định của 368 (hợp đồng giao thầu)' : 'Quyết định của bên giao thầu'}>
        {own && <p className="ui-chu-phu ui-chu-nho">Hợp đồng giao thầu không có bước gửi: duyệt đủ các cấp nội bộ là quyết định của 368.</p>}
        {decided ? (
          <dl className="ui-thong-tin">
            <dt>Kết quả</dt>
            <dd>
              <StatusBadge tone={STATUS_TONE[c.trangThai]}>{STATUS_LABELS[c.trangThai] ?? c.trangThai}</StatusBadge>
            </dd>
            <dt>Ngày quyết định</dt>
            <dd>{formatDate(c.ngayQuyetDinh)}</dd>
            <dt>Số văn bản</dt>
            <dd>{c.soVanBanQuyetDinh ?? '—'}</dd>
            <dt>Ghi chú</dt>
            <dd>{c.ghiChuQuyetDinh ?? '—'}</dd>
            <dt>Người ghi</dt>
            <dd>{c.nguoiGhiQuyetDinh ?? '—'}</dd>
          </dl>
        ) : actions.includes('GHI_KET_QUA') ? (
          <DecisionEditor c={c} reload={reload} />
        ) : (
          <p className="ui-chu-phu">{c.trangThai === 'DA_GUI' ? 'Đã gửi, đang chờ quyết định. Người có quyền ghi kết quả sẽ ghi số văn bản và ngày quyết định ở đây.' : 'Chưa có quyết định.'}</p>
        )}
      </Card>
      {c.kiemTraPhapLy.length > 0 && (
        <Card title="Kết quả kiểm tra quy tắc pháp lý lần gần nhất">
          <Table aria-label="Kết quả kiểm tra quy tắc pháp lý">
            <thead>
              <tr>
                <th>Mã quy tắc</th>
                <th className="num">Phiên bản</th>
                <th>Kết quả</th>
                <th>Nội dung</th>
                <th>Thời điểm</th>
              </tr>
            </thead>
            <tbody>
              {c.kiemTraPhapLy.map((k, i) => (
                <tr key={i}>
                  <td>{k.maQuyTac}</td>
                  <td className="num">{k.phienBanQuyTac}</td>
                  <td>
                    <StatusBadge tone={k.ketQua === 'DAT' ? 'dat' : k.ketQua === 'KHONG_AP_DUNG' ? 'nhap' : 'cho'}>{label(k.ketQua)}</StatusBadge>
                  </td>
                  <td className="ui-cot-rong">{k.noiDung}</td>
                  <td>{dateTime(k.luc)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          <p className="ui-chu-phu ui-chu-nho">Các quy tắc PL-25, PL-26, PL-27, PL-30 của phần thay đổi hợp đồng đang ở trạng thái CHUA-DOI-CHIEU (chưa đối chiếu văn bản gốc): chỉ cảnh báo, không chặn.</p>
        </Card>
      )}
    </>
  );
}

/** Ô nhập số được chấp thuận của từng dòng (chấp thuận một phần — docs/47 mục 4.1). Điền sẵn số đề nghị. */
function ApprovedInputs({ c, form, setForm }: { c: ChangeDetail; form: Pick<DecisionForm, 'dong' | 'giaHan' | 'dieuChinhGia'>; setForm: (change: Partial<DecisionForm>) => void }) {
  if (c.loai === 'GIA_HAN') {
    return (
      <div className="ui-luoi-o">
        {c.giaHan.map((l) => (
          <TextInput key={l.id} label={`Số ngày được chấp thuận — ${l.tenMoc}`} inputMode="numeric" value={form.giaHan[l.mocId] ?? ''} onChange={(e) => setForm({ giaHan: { ...form.giaHan, [l.mocId]: e.target.value.replace(/[^\d-]/g, '') } })} hint={`Đề nghị ${l.soNgay} ngày`} />
        ))}
      </div>
    );
  }
  if (c.loai === 'DIEU_CHINH_GIA') {
    return (
      <div className="ui-luoi-o">
        {c.dieuChinhGia.map((l) => (
          <TextInput
            key={l.id}
            label={`${l.cach === 'DON_GIA' ? 'Đơn giá điều chỉnh được chấp thuận' : 'Số tiền được chấp thuận'} — ${l.dienGiai}`}
            value={form.dieuChinhGia[l.id] ?? ''}
            onChange={(e) => setForm({ dieuChinhGia: { ...form.dieuChinhGia, [l.id]: e.target.value.replace(l.cach === 'DON_GIA' ? /\D/g : /[^\d-]/g, '') } })}
            hint={l.cach === 'DON_GIA' ? `Đề nghị ${formatMoney(l.donGia)} đồng; để trống = không chấp thuận dòng này` : `Đề nghị ${formatMoney(l.soTien)} đồng; 0 = không chấp thuận`}
          />
        ))}
      </div>
    );
  }
  const setLine = (id: string, change: Partial<{ khoiLuong: string; donGia: string }>) => setForm({ dong: { ...form.dong, [id]: { ...(form.dong[id] ?? { khoiLuong: '', donGia: '' }), ...change } } });
  return (
    <div className="ui-dong-lap">
      {c.dong.map((l) => (
        <div key={l.id} className="ui-luoi-o">
          <TextInput label={`Khối lượng được chấp thuận — ${l.noiDung}`} inputMode="decimal" value={form.dong[l.id]?.khoiLuong ?? ''} onChange={(e) => setLine(l.id, { khoiLuong: e.target.value })} hint={`Đề nghị ${formatQuantity(l.khoiLuong)} ${l.donVi ?? ''}; 0 = không chấp thuận dòng này`} />
          <TextInput label={`Đơn giá được chấp thuận (đồng) — ${l.noiDung}`} inputMode="numeric" value={form.dong[l.id]?.donGia ?? ''} onChange={(e) => setLine(l.id, { donGia: digits(e.target.value) })} hint={form.dong[l.id]?.donGia ? `${formatMoney(form.dong[l.id].donGia)} đồng` : undefined} />
        </div>
      ))}
    </div>
  );
}

/** Ghi quyết định của bên giao thầu: cần số văn bản và ngày; chấp thuận một phần phải ghi số của TỪNG dòng. */
function DecisionEditor({ c, reload }: { c: ChangeDetail; reload: () => void }) {
  const [form, setFormState] = useState<DecisionForm>(() => initialDecision(c));
  const setForm = (change: Partial<DecisionForm>) => setFormState((old) => ({ ...old, ...change }));
  const partial = form.ketQua === 'CHAP_THUAN_MOT_PHAN';
  return (
    <form onSubmit={(e) => e.preventDefault()} aria-label="Ghi quyết định của bên giao thầu">
      <div className="ui-luoi-o">
        <SelectInput label="Kết quả" required value={form.ketQua} onChange={(e) => setForm({ ketQua: e.target.value as DecisionForm['ketQua'] })} hint={form.ketQua === 'CHAP_THUAN' ? 'Lấy nguyên số đề nghị.' : undefined}>
          <option value="CHAP_THUAN">Chấp thuận toàn bộ</option>
          <option value="CHAP_THUAN_MOT_PHAN">Chấp thuận một phần</option>
          <option value="KHONG_CHAP_THUAN">Không chấp thuận</option>
        </SelectInput>
        <DateInput label="Ngày quyết định" required max={todayInput()} value={form.ngay} onChange={(e) => setForm({ ngay: e.target.value })} />
        <TextInput label="Số văn bản quyết định" required maxLength={200} value={form.soVanBan} onChange={(e) => setForm({ soVanBan: e.target.value })} />
        <TextInput label="Ghi chú" value={form.ghiChu} onChange={(e) => setForm({ ghiChu: e.target.value })} />
      </div>
      {partial && (c.daCheDonGia ? <p className="ui-chu-phu">Bạn không được xem đơn giá của hợp đồng này nên không ghi được số chấp thuận từng dòng.</p> : <ApprovedInputs c={c} form={form} setForm={setForm} />)}
      {c.soTepDinhKem === 0 && (
        <Notice passive tone="cho">
          Chưa đính kèm tệp văn bản quyết định. Nên đính kèm ở thẻ Tệp; thiếu tệp chỉ bị cảnh báo, không chặn.
        </Notice>
      )}
      <div className="ui-thanh">
        <ActionButton action={async () => api.post(`/thay-doi/${c.id}/ket-qua`, toDecisionPayload(c, form))} onDone={reload} confirm="Ghi quyết định? Thay đổi đã có quyết định thì không sửa, không hủy được.">
          Ghi quyết định
        </ActionButton>
      </div>
    </form>
  );
}

/**
 * Hợp đồng giao thầu, cấp duyệt cuối: 368 chỉ chấp thuận một phần thì ghi số được chấp thuận từng dòng khi duyệt — dòng phát sinh,
 * số ngày từng mốc của gia hạn, đơn giá hoặc số tiền của từng dòng điều chỉnh giá (M11-5b; máy chủ nhận `dong`, `giaHan`, `dieuChinhGia`).
 */
function PartialApproveForm({ c, reload }: { c: ChangeDetail; reload: () => void }) {
  const [form, setFormState] = useState<DecisionForm>(() => initialDecision(c));
  const [note, setNote] = useState('');
  const setForm = (change: Partial<DecisionForm>) => setFormState((old) => ({ ...old, ...change }));
  return (
    <Collapsible title="Duyệt và chỉ chấp thuận một phần">
      <form onSubmit={(e) => e.preventDefault()} aria-label="Duyệt và chỉ chấp thuận một phần">
        <ApprovedInputs c={c} form={form} setForm={setForm} />
        <TextInput label="Ý kiến duyệt" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.post(`/thay-doi/${c.id}/duyet`, { ...approvePayload(note), ...approvedLinesPayload(c, form) })} onDone={reload} confirm="Duyệt và ghi số được chấp thuận? Đây là quyết định của 368 với thầu phụ.">
            Duyệt, chấp thuận một phần
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Lịch sử

function HistoryTab({ id, stamp }: { id: string; stamp: unknown }) {
  const log = useLoad(() => api.get<{ thaoTac: string; luc: string; nguoi: string | null; ghiChu: string | null }[]>(`/thay-doi/${id}/lich-su`), [id, stamp]);
  return (
    <Status state={log}>
      {(rows) =>
        rows.length === 0 ? (
          <EmptyState title="Chưa có lịch sử thao tác." />
        ) : (
          <ul className="ui-ds-gon" aria-label="Lịch sử thao tác">
            {rows.map((h, i) => (
              <li key={i}>
                {dateTime(h.luc)} — {HISTORY_LABELS[h.thaoTac] ?? h.thaoTac}
                {h.nguoi ? ` — ${h.nguoi}` : ''}
                {h.ghiChu ? `: ${h.ghiChu}` : ''}
              </li>
            ))}
          </ul>
        )
      }
    </Status>
  );
}
