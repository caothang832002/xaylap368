// M17-4 (docs/51 mục M17.6; BID-01, BID-03): mục menu "Đấu thầu" — thẻ Cơ hội (ô số, bảng có hạn nộp tô màu, dạng cột theo trạng thái trên
// máy tính) và trang chi tiết cơ hội (thông tin, yêu cầu năng lực, khung đối chiếu năng lực và cảnh báo, liên danh, bảo lãnh dự thầu, giá
// dự thầu (bấm sang trang giá dự thầu — M17-4b), làm rõ, hồ sơ nộp, kết quả, nút "Chuyển thành dự án"). Quyền do máy chủ quyết định (DAU_THAU_XEM, DAU_THAU_SUA,
// DAU_THAU_CHUYEN_DU_AN, NANG_LUC_XEM, BAO_LANH_SUA); giao diện chỉ ẩn bớt nút. Cảnh báo khi trình quyết định tham gia chỉ cảnh báo, không
// chặn (PL-42, PL-56 đề xuất — CHUA-DOI-CHIEU). Hồ sơ năng lực ở M17-4c. Dùng bộ thành phần chung.
import { AlertTriangle, Building2, Download, FilePlus2, Send, ShieldCheck } from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';
import { api, downloadFile } from '../api';
import { ApprovalFlow } from '../approvals/ApprovalFlow';
import {
  annualPlanPayload,
  BID_STATUSES,
  bidActions,
  bidKpis,
  bidsByStatus,
  bidStatusText,
  bidStatusTone,
  deadlineInfo,
  EMPTY_OPPORTUNITY_FORM,
  filterBids,
  formatVietnamDateTime,
  formOfDetail,
  opportunityPayload,
  PLAN_CLOSED_STATUSES,
  requirementLines,
  showAnnualPlan,
  updatePayload,
  vietnamDateTimeToIso,
  vietnamToday,
  type BidConfig,
  type BidDetail,
  type BidListView,
  type BidSummary,
  type CapabilityCheck,
  type OpportunityForm,
} from '../bidding/model';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, CheckInput, DataTable, DateInput, Dialog, EmptyState, Field, FormActions, FormSection, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate, formatMoney, formatRateBp, label } from '../format';
import { parseMoneyInput } from '../payments/model';
import { href } from '../router';
import { AssignWorkButton } from '../work/AssignWorkButton';

interface PartnerOption {
  id: string;
  code?: string;
  name: string;
}

interface CapabilityConfig {
  loaiCongTrinh: { ma: string; ten: string }[];
  loaiChungChi: { ma: string; ten: string }[];
}

function useMe() {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  // Chưa tải được thông tin người dùng thì cứ hiện nút; máy chủ sẽ từ chối nếu thiếu quyền. Quyền đấu thầu là quyền toàn công ty.
  return (permission: string) => !me.data || canDo(me.data, permission, null);
}

function useCapabilityConfig() {
  // Người không có quyền xem kho năng lực nhận lỗi: khi đó ô chọn loại công trình, chứng chỉ không hiện (vẫn lập được cơ hội).
  const state = useLoad(() => api.get<CapabilityConfig>('/cau-hinh-nang-luc'), []);
  const config = state.data && Array.isArray(state.data.loaiCongTrinh) ? state.data : null;
  const name = (list: { ma: string; ten: string }[] | undefined) => (ma: string) => list?.find((i) => i.ma === ma)?.ten ?? ma;
  return { config, loaiCongTrinh: name(config?.loaiCongTrinh), chungChi: name(config?.loaiChungChi) };
}

const go = (path: string) => {
  window.location.hash = href(path);
};

function StatusTag({ status }: { status: string }) {
  return <StatusBadge tone={bidStatusTone(status)}>{bidStatusText(status)}</StatusBadge>;
}

function DeadlineCell({ row, today }: { row: BidSummary; today: string }) {
  const info = deadlineInfo(row, today);
  return (
    <span className="ui-giu-dong">
      {formatVietnamDateTime(row.hanNop)}
      {info.text && (
        <>
          {' '}
          {info.tone ? <StatusBadge tone={info.tone}>{info.text}</StatusBadge> : <span className="ui-chu-phu">({info.text})</span>}
        </>
      )}
    </span>
  );
}

// ---------------------------------------------------------------- Danh sách cơ hội

export function BidListPage({ view, now }: { view: BidListView; now?: Date }) {
  const can = useMe();
  const list = useLoad(() => api.get<BidSummary[]>('/dau-thau/co-hoi'), []);
  const [text, setText] = useState('');
  const [creating, setCreating] = useState(false);
  const today = vietnamToday(now);
  return (
    <section>
      <PageHeader
        title="Đấu thầu"
        actions={
          can('DAU_THAU_SUA') ? (
            <Button icon={<FilePlus2 size={18} />} onClick={() => setCreating(true)}>
              Lập cơ hội
            </Button>
          ) : undefined
        }
      >
        <p className="ui-chu-phu">Cơ hội dự thầu toàn công ty: theo dõi đến quyết định tham gia, nộp thầu, kết quả; gói trúng chuyển thành dự án một lần.</p>
      </PageHeader>
      <Tabs
        items={[
          { id: 'bang', label: 'Bảng', href: href('dau-thau') },
          { id: 'cot', label: 'Theo trạng thái', href: href('dau-thau/cot') },
        ]}
        active={view}
        label="Dạng xem cơ hội"
      />
      <Status state={list}>
        {(data) => {
          const rows = Array.isArray(data) ? data : [];
          const k = bidKpis(rows, today);
          const shown = filterBids(rows, text);
          return (
            <>
              <KpiRow>
                <Kpi label="Đang theo dõi" value={k.dangTheoDoi} note="chưa nộp, chưa kết thúc" />
                <Kpi label="Sắp hạn nộp" value={k.sapHanNop} note="trong 7 ngày tới" tone={k.sapHanNop ? 'cho' : undefined} />
                <Kpi label="Đã nộp, chờ kết quả" value={k.choKetQua} />
                <Kpi label={`Tỷ lệ trúng năm ${today.slice(0, 4)}`} value={k.tyLeTrungPhanVan === null ? '—' : formatRateBp(k.tyLeTrungPhanVan)} note={k.coKetQua ? `${k.trung}/${k.coKetQua} gói có kết quả` : 'chưa có kết quả trong năm'} />
              </KpiRow>
              <Card>
                <div className="ui-thanh" role="search" aria-label="Lọc cơ hội">
                  <TextInput label="Tìm" placeholder="Mã, tên gói thầu, dự án, bên mời thầu" value={text} onChange={(e) => setText(e.target.value)} />
                </div>
                {rows.length === 0 ? (
                  <EmptyState title="Chưa có cơ hội dự thầu nào." hint={can('DAU_THAU_SUA') ? 'Bấm "Lập cơ hội" để bắt đầu theo dõi một gói thầu.' : undefined} />
                ) : view === 'cot' ? (
                  <BidBoard rows={shown} today={today} />
                ) : (
                  <BidTable rows={shown} today={today} />
                )}
              </Card>
            </>
          );
        }}
      </Status>
      {creating && <OpportunityDialog onClose={() => setCreating(false)} onSaved={(d) => go(`dau-thau/co-hoi/${d.id}`)} />}
    </section>
  );
}

function BidTable({ rows, today }: { rows: BidSummary[]; today: string }) {
  const columns: Column<BidSummary>[] = [
    { key: 'ma', header: 'Mã', render: (r) => <a href={href(`dau-thau/co-hoi/${r.id}`)}>{r.ma}</a> },
    { key: 'ten', header: 'Gói thầu', wide: true, render: (r) => <>{r.tenGoiThau}{r.tenDuAn && <div className="ui-chu-phu ui-chu-nho">{r.tenDuAn}</div>}</> },
    { key: 'ben', header: 'Bên mời thầu', render: (r) => r.benMoiThau?.ten ?? '—' },
    { key: 'gia', header: 'Giá gói thầu (đồng)', numeric: true, render: (r) => formatMoney(r.giaGoiThau) },
    { key: 'han', header: 'Hạn nộp', render: (r) => <DeadlineCell row={r} today={today} /> },
    { key: 'tt', header: 'Trạng thái', render: (r) => <StatusTag status={r.trangThai} /> },
  ];
  return (
    <>
      <div className="bo-cuc-chi-may-tinh">
        <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} caption="Cơ hội dự thầu" empty={{ title: 'Không có cơ hội khớp ô tìm.' }} rowTone={(r) => deadlineInfo(r, today).tone === 'loi' ? 'loi' : undefined} />
      </div>
      <ul className="ui-ds-the bo-cuc-chi-dien-thoai" aria-label="Danh sách cơ hội">
        {rows.map((r) => (
          <li key={r.id} className="ui-the">
            <BidCard row={r} today={today} withStatus />
          </li>
        ))}
      </ul>
    </>
  );
}

function BidCard({ row: r, today, withStatus }: { row: BidSummary; today: string; withStatus?: boolean }) {
  return (
    <a className="ui-the ui-the-chon" href={href(`dau-thau/co-hoi/${r.id}`)}>
      <strong>{r.ma}</strong> {withStatus && <StatusTag status={r.trangThai} />}
      <div>{r.tenGoiThau}</div>
      <div className="ui-chu-nho">
        Hạn nộp: <DeadlineCell row={r} today={today} />
      </div>
      {r.giaGoiThau && <div className="ui-chu-nho">Giá gói thầu: {formatMoney(r.giaGoiThau)} đồng</div>}
    </a>
  );
}

function BidBoard({ rows, today }: { rows: BidSummary[]; today: string }) {
  const groups = bidsByStatus(rows);
  return (
    <>
      <div className="ui-cot-trang-thai bo-cuc-chi-may-tinh" aria-label="Cơ hội theo trạng thái">
        {BID_STATUSES.map((s) => (
          <section key={s} className="ui-cot-trang-thai-cot" aria-label={`${bidStatusText(s)}: ${groups[s].length} cơ hội`}>
            <h3>
              {bidStatusText(s)} <span className="ui-chu-phu">({groups[s].length})</span>
            </h3>
            {groups[s].map((r) => (
              <BidCard key={r.id} row={r} today={today} />
            ))}
          </section>
        ))}
      </div>
      <ul className="ui-ds-the bo-cuc-chi-dien-thoai" aria-label="Danh sách cơ hội">
        {rows.map((r) => (
          <li key={r.id} className="ui-the">
            <BidCard row={r} today={today} withStatus />
          </li>
        ))}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------- Biểu mẫu cơ hội (lập, sửa)

function OpportunityDialog({ detail, onClose, onSaved }: { detail?: BidDetail; onClose: () => void; onSaved: (d: BidDetail) => void }) {
  const [form, setForm] = useState<OpportunityForm>(() => (detail ? formOfDetail(detail) : EMPTY_OPPORTUNITY_FORM));
  const partners = useLoad(() => api.get<PartnerOption[]>('/doi-tac'), []);
  const cap = useCapabilityConfig();
  const set = <K extends keyof OpportunityForm>(key: K, value: OpportunityForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const toggle = (key: 'hdLoaiCongTrinh' | 'chungChi', code: string) => setForm((f) => ({ ...f, [key]: f[key].includes(code) ? f[key].filter((c) => c !== code) : [...f[key], code] }));
  const partnerList = Array.isArray(partners.data) ? partners.data : [];
  return (
    <Dialog
      open
      title={detail ? `Sửa cơ hội ${detail.ma}` : 'Lập cơ hội dự thầu'}
      onClose={onClose}
      footer={
        <ActionButton
          action={() => (detail ? api.put<BidDetail>(`/dau-thau/co-hoi/${detail.id}`, updatePayload(form, detail)) : api.post<BidDetail>('/dau-thau/co-hoi', opportunityPayload(form)))}
          onDone={(d) => {
            onSaved(d as BidDetail);
            onClose();
          }}
        >
          Lưu
        </ActionButton>
      }
    >
      <FormSection title="Gói thầu">
        <div className="ui-luoi-o">
          {!detail && <TextInput label="Mã cơ hội" required value={form.ma} onChange={(e) => set('ma', e.target.value)} />}
          <TextInput label="Tên gói thầu" required value={form.tenGoiThau} onChange={(e) => set('tenGoiThau', e.target.value)} />
          <TextInput label="Tên dự án" value={form.tenDuAn} onChange={(e) => set('tenDuAn', e.target.value)} />
          <SelectInput label="Bên mời thầu" value={form.benMoiThauId} onChange={(e) => set('benMoiThauId', e.target.value)}>
            <option value="">— Chưa chọn —</option>
            {partnerList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code ? `${p.code} – ` : ''}
                {p.name}
              </option>
            ))}
          </SelectInput>
          <TextInput label="Nguồn tin" value={form.nguonTin} onChange={(e) => set('nguonTin', e.target.value)} />
          <TextInput label="Hình thức lựa chọn" value={form.hinhThucLuaChon} onChange={(e) => set('hinhThucLuaChon', e.target.value)} />
          <TextInput label="Loại hợp đồng dự kiến" value={form.loaiHopDong} onChange={(e) => set('loaiHopDong', e.target.value)} />
          <TextInput label="Giá gói thầu (đồng)" inputMode="numeric" value={form.giaGoiThau} onChange={(e) => set('giaGoiThau', e.target.value)} />
          <DateInput label="Ngày phát hành" value={form.ngayPhatHanh} onChange={(e) => set('ngayPhatHanh', e.target.value)} />
          <DateInput label="Hạn nộp — ngày" required value={form.hanNopNgay} onChange={(e) => set('hanNopNgay', e.target.value)} />
          <TextInput label="Hạn nộp — giờ (giờ Việt Nam)" type="time" value={form.hanNopGio} onChange={(e) => set('hanNopGio', e.target.value)} />
          <TextInput label="Hiệu lực hồ sơ dự thầu (ngày)" inputMode="numeric" value={form.hieuLucHoSoNgay} onChange={(e) => set('hieuLucHoSoNgay', e.target.value)} />
          <TextInput label="Bảo đảm dự thầu yêu cầu (đồng)" inputMode="numeric" value={form.baoDamDuThau} onChange={(e) => set('baoDamDuThau', e.target.value)} />
          <TextInput label="Hiệu lực bảo đảm dự thầu (ngày)" inputMode="numeric" value={form.baoDamHieuLucNgay} onChange={(e) => set('baoDamHieuLucNgay', e.target.value)} />
        </div>
      </FormSection>
      <FormSection title="Yêu cầu năng lực (để đối chiếu kho năng lực)">
        <div className="ui-luoi-o">
          <TextInput label="Số hợp đồng tương tự" inputMode="numeric" value={form.hdSoLuong} onChange={(e) => set('hdSoLuong', e.target.value)} />
          <TextInput label="Giá trị tối thiểu (đồng)" inputMode="numeric" value={form.hdGiaTriToiThieu} onChange={(e) => set('hdGiaTriToiThieu', e.target.value)} />
          <SelectInput label="Tính theo" value={form.hdTheoGiaTri} onChange={(e) => set('hdTheoGiaTri', e.target.value as OpportunityForm['hdTheoGiaTri'])}>
            <option value="PHAN_368">Giá trị phần 368</option>
            <option value="HOP_DONG">Giá trị hợp đồng</option>
          </SelectInput>
          <TextInput label="Hoàn thành trong số năm gần nhất" inputMode="numeric" value={form.hdSoNam} onChange={(e) => set('hdSoNam', e.target.value)} />
        </div>
        {cap.config && (
          <>
            <Field label="Loại công trình tương tự">
              <div className="ui-thanh">
                {cap.config.loaiCongTrinh.map((t) => (
                  <CheckInput key={t.ma} checked={form.hdLoaiCongTrinh.includes(t.ma)} onChange={() => toggle('hdLoaiCongTrinh', t.ma)}>
                    {t.ten}
                  </CheckInput>
                ))}
              </div>
            </Field>
            <Field label="Chứng chỉ năng lực yêu cầu">
              <div className="ui-thanh">
                {cap.config.loaiChungChi.map((t) => (
                  <CheckInput key={t.ma} checked={form.chungChi.includes(t.ma)} onChange={() => toggle('chungChi', t.ma)}>
                    {t.ten}
                  </CheckInput>
                ))}
              </div>
            </Field>
          </>
        )}
        <TextArea label="Ghi chú yêu cầu" value={form.ghiChuYeuCau} onChange={(e) => set('ghiChuYeuCau', e.target.value)} />
      </FormSection>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Chi tiết cơ hội

function InfoRows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="ui-thong-tin">
      {rows.map(([k, v]) => (
        <Fragment key={k}>
          <dt>{k}</dt>
          <dd>{v ?? '—'}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

type DialogKind = 'sua' | 'trinh' | 'khong-tham-gia' | 'huy' | 'bao-lanh' | 'lam-ro' | 'nop' | 'ket-qua' | 'chuyen' | null;

export function BidDetailPage({ id, now }: { id: string; now?: Date }) {
  const can = useMe();
  const state = useLoad(() => api.get<BidDetail>(`/dau-thau/co-hoi/${id}`), [id]);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [warnings, setWarnings] = useState<BidDetail['canhBao'] | null>(null);
  const [version, setVersion] = useState(0);
  const reload = () => {
    state.reload();
    setVersion((v) => v + 1);
  };
  const today = vietnamToday(now);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Đấu thầu', href: href('dau-thau') }, { label: state.data?.ma ?? 'Cơ hội' }]} />
      <Status state={state}>
        {(d) => {
          const acts = bidActions(d.trangThai, { sua: can('DAU_THAU_SUA'), chuyen: can('DAU_THAU_CHUYEN_DU_AN'), daChuyen: !!d.chuyenDuAn });
          const info = deadlineInfo(d, today);
          return (
            <>
              <PageHeader
                title={`${d.ma} — ${d.tenGoiThau}`}
                status={<StatusTag status={d.trangThai} />}
                actions={
                  <div className="ui-thanh">
                    <AssignWorkButton projectId={d.chuyenDuAn?.duAnId ?? null} loai="CO_HOI_DU_THAU" ma={d.id} nhan={`${d.ma} — ${d.tenGoiThau}`} />
                    {acts.sua && <Button variant="phu" onClick={() => setDialog('sua')}>Sửa</Button>}
                    {acts.trinh && <Button icon={<Send size={18} />} onClick={() => setDialog('trinh')}>Trình quyết định tham gia</Button>}
                    {acts.khongThamGia && <Button variant="phu" onClick={() => setDialog('khong-tham-gia')}>Không tham gia</Button>}
                    {acts.huy && <Button variant="chu" onClick={() => setDialog('huy')}>Hủy cơ hội</Button>}
                    {acts.chuyen && <Button icon={<Building2 size={18} />} onClick={() => setDialog('chuyen')}>Chuyển thành dự án</Button>}
                  </div>
                }
              />
              {warnings && warnings.length > 0 && (
                <Notice tone="cho" title="Đã trình, kèm cảnh báo (không chặn)" onClose={() => setWarnings(null)}>
                  <ul>
                    {warnings.map((w) => (
                      <li key={w.ma + w.noiDung}>{w.noiDung}</li>
                    ))}
                  </ul>
                </Notice>
              )}
              {d.chuyenDuAn && (
                <Notice tone="dat" title="Đã chuyển thành dự án">
                  Gói trúng đã tạo dự án ngày {formatDate(d.chuyenDuAn.luc)}. <a href={href(`du-an/${d.chuyenDuAn.duAnId}`)}>Mở dự án</a>
                </Notice>
              )}
              {d.trangThai === 'CHO_QUYET_DINH' && <DecisionCard id={d.id} onDone={reload} />}
              <Card title="Thông tin">
                <InfoRows
                  rows={[
                    ['Tên dự án', d.tenDuAn],
                    ['Bên mời thầu', d.benMoiThau?.ten],
                    ['Nguồn tin', d.nguonTin],
                    ['Nguồn vốn', d.nguonVon ? label(d.nguonVon) : null],
                    ['Hình thức lựa chọn', d.hinhThucLuaChon],
                    ['Loại hợp đồng dự kiến', d.loaiHopDong],
                    ['Giá gói thầu', d.giaGoiThau ? `${formatMoney(d.giaGoiThau)} đồng` : null],
                    ['Ngày phát hành', formatDate(d.ngayPhatHanh)],
                    ['Hạn nộp', <>{formatVietnamDateTime(d.hanNop)} {info.tone && <StatusBadge tone={info.tone}>{info.text}</StatusBadge>}</>],
                    ['Mở thầu', formatVietnamDateTime(d.moThauLuc)],
                    ['Hiệu lực hồ sơ', d.hieuLucHoSoNgay ? `${d.hieuLucHoSoNgay} ngày` : null],
                    ['Bảo đảm dự thầu', d.baoDamDuThau ? `${formatMoney(d.baoDamDuThau)} đồng, hiệu lực ${d.baoDamHieuLucNgay ?? 0} ngày (còn hạn tới ít nhất ${formatDate(d.baoLanhPhaiConHanToi)})` : null],
                    ...(d.lyDoDong ? ([['Lý do', d.lyDoDong]] as [string, ReactNode][]) : []),
                  ]}
                />
              </Card>
              <RequirementsCard detail={d} />
              <CapabilityCard id={d.id} version={version} />
              <JvCard detail={d} />
              <GuaranteeCard detail={d} canAdd={acts.baoLanh && (can('DAU_THAU_SUA') || can('BAO_LANH_SUA'))} onAdd={() => setDialog('bao-lanh')} />
              <EstimatesCard id={d.id} canCreate={can('GIA_DU_THAU_SUA') && ['THEO_DOI', 'CHO_QUYET_DINH', 'THAM_GIA'].includes(d.trangThai)} />
              <ClarificationsCard detail={d} canEdit={acts.lamRo} onAdd={() => setDialog('lam-ro')} onChanged={reload} />
              <SubmissionsCard detail={d} canAdd={acts.nop} onAdd={() => setDialog('nop')} />
              <ResultCard detail={d} canAdd={acts.ketQua} onAdd={() => setDialog('ket-qua')} />
              <AnnualPlanCard detail={d} canEdit={can('DAU_THAU_SUA') && !PLAN_CLOSED_STATUSES.includes(d.trangThai)} onSaved={reload} />
              <ApprovalFlow loai="QUYET_DINH_DU_THAU" chungTuId={d.id} title="Luồng duyệt quyết định tham gia" />
              {dialog === 'sua' && <OpportunityDialog detail={d} onClose={() => setDialog(null)} onSaved={reload} />}
              {dialog === 'trinh' && <SubmitDecisionDialog detail={d} onClose={() => setDialog(null)} onDone={(w) => { setWarnings(w); reload(); }} />}
              {(dialog === 'khong-tham-gia' || dialog === 'huy') && <ReasonDialog id={d.id} kind={dialog} onClose={() => setDialog(null)} onDone={reload} />}
              {dialog === 'bao-lanh' && <GuaranteeDialog detail={d} onClose={() => setDialog(null)} onDone={reload} />}
              {dialog === 'lam-ro' && <ClarificationDialog id={d.id} onClose={() => setDialog(null)} onDone={reload} />}
              {dialog === 'nop' && <SubmissionDialog id={d.id} onClose={() => setDialog(null)} onDone={reload} />}
              {dialog === 'ket-qua' && <ResultDialog id={d.id} onClose={() => setDialog(null)} onDone={reload} />}
              {dialog === 'chuyen' && <ConvertDialog detail={d} onClose={() => setDialog(null)} onDone={reload} />}
            </>
          );
        }}
      </Status>
    </section>
  );
}

function DecisionCard({ id, onDone }: { id: string; onDone: () => void }) {
  const [comment, setComment] = useState('');
  const send = (quyetDinh: 'DUYET' | 'TRA_LAI') => api.post(`/dau-thau/co-hoi/${id}/quyet-dinh`, { quyetDinh, yKien: comment.trim() || null });
  return (
    <Card title="Quyết định tham gia" tone="cho">
      <p className="ui-chu-phu">Cơ hội đang chờ duyệt quyết định tham gia theo bảng hạn mức (mặc định ban giám đốc). Người không phải cấp đang chờ sẽ bị máy chủ từ chối.</p>
      <TextArea label="Ý kiến" value={comment} onChange={(e) => setComment(e.target.value)} />
      <FormActions>
        <ActionButton action={() => send('DUYET')} onDone={onDone}>Duyệt tham gia</ActionButton>
        <ActionButton variant="phu" action={() => send('TRA_LAI')} onDone={onDone}>Trả lại</ActionButton>
      </FormActions>
    </Card>
  );
}

function RequirementsCard({ detail: d }: { detail: BidDetail }) {
  const cap = useCapabilityConfig();
  const lines = requirementLines(d.yeuCau, { loaiCongTrinh: cap.loaiCongTrinh, chungChi: cap.chungChi });
  return (
    <Card title="Yêu cầu năng lực">
      {lines.length ? (
        <ul className="ui-ds-gon">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : (
        <p className="ui-chu-phu">Chưa khai yêu cầu năng lực. Khai số hợp đồng tương tự, chứng chỉ yêu cầu để phần mềm đối chiếu kho năng lực.</p>
      )}
    </Card>
  );
}

/** Khung "đối chiếu năng lực": máy chủ chạy lọc kho theo yêu cầu đã khai, hạn tính tại ngày đóng thầu; kèm cảnh báo như lúc trình. */
function CapabilityCard({ id, version }: { id: string; version: number }) {
  const state = useLoad(() => api.get<CapabilityCheck>(`/dau-thau/co-hoi/${id}/doi-chieu-nang-luc`), [id, version]);
  return (
    <Card title="Đối chiếu năng lực">
      {state.error ? (
        <p className="ui-chu-phu">Không xem được đối chiếu năng lực: {state.error}</p>
      ) : (
        <Status state={state}>
          {(c) => (
            <>
              <p className="ui-chu-phu">{c.loc.moTaTieuChi}</p>
              {c.canhBao.length > 0 ? (
                <ul className="ui-canh-bao" aria-label="Cảnh báo đối chiếu năng lực">
                  {c.canhBao.map((w) => (
                    <li key={w.ma + w.noiDung}>
                      <StatusBadge tone="cho">Cảnh báo</StatusBadge> {w.noiDung}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ui-chu-dat">Không có cảnh báo về chứng chỉ, hợp đồng tương tự, bảo lãnh dự thầu, hạn mức ngân hàng.</p>
              )}
              <InfoRows
                rows={[
                  ['Hợp đồng tương tự đạt', `${c.loc.congTrinh.length} công trình${c.loc.congTrinh.length ? `: ${c.loc.congTrinh.map((r) => r.ma).join(', ')}` : ''}`],
                  ['Chứng chỉ còn hạn', `${c.loc.chungChi.conHan.length}`],
                  ['Chứng chỉ hết hạn, cần thay', c.loc.chungChi.canThay.length ? c.loc.chungChi.canThay.map((x) => `${x.so} (hết hạn ${formatDate(x.ngayHetHan)})`).join('; ') : 'không có'],
                  ['Nhân sự chủ chốt còn hạn', `${c.loc.nhanSu.conHan.length}${c.loc.nhanSu.canThay.length ? `, cần thay ${c.loc.nhanSu.canThay.length}` : ''}`],
                  ['Thiết bị của 368 còn kiểm định', `${c.loc.thietBi.conHan.length}${c.loc.thietBi.canThay.length ? `, cần kiểm định lại ${c.loc.thietBi.canThay.length}` : ''}`],
                ]}
              />
            </>
          )}
        </Status>
      )}
    </Card>
  );
}

function JvCard({ detail: d }: { detail: BidDetail }) {
  if (!d.lienDanh.length) return <Card title="Liên danh dự kiến"><p className="ui-chu-phu">368 dự thầu độc lập (chưa khai liên danh).</p></Card>;
  const columns: Column<BidDetail['lienDanh'][number]>[] = [
    { key: 'ten', header: 'Thành viên', wide: true, render: (m) => m.tenDoiTac ?? m.doiTacId },
    { key: 'vt', header: 'Vai trò', render: (m) => (m.vaiTro === 'DUNG_DAU' ? 'Đứng đầu' : 'Thành viên') },
    { key: 'tl', header: 'Tỷ lệ', numeric: true, render: (m) => formatRateBp(m.tyLePhanVan) },
  ];
  return (
    <Card title="Liên danh dự kiến">
      <DataTable columns={columns} rows={d.lienDanh} rowKey={(m) => m.doiTacId} caption="Liên danh dự kiến" />
    </Card>
  );
}

function GuaranteeCard({ detail: d, canAdd, onAdd }: { detail: BidDetail; canAdd: boolean; onAdd: () => void }) {
  const columns: Column<BidDetail['baoLanh'][number]>[] = [
    { key: 'so', header: 'Số thư', render: (g) => g.soThu },
    { key: 'nh', header: 'Ngân hàng', render: (g) => g.nganHang.name },
    { key: 'gt', header: 'Giá trị (đồng)', numeric: true, render: (g) => formatMoney(g.giaTri) },
    { key: 'ph', header: 'Phát hành', render: (g) => formatDate(g.ngayPhatHanh) },
    { key: 'hh', header: 'Hết hạn', render: (g) => <>{formatDate(g.ngayHetHan)} {d.baoLanhPhaiConHanToi && g.ngayHetHan.slice(0, 10) < d.baoLanhPhaiConHanToi.slice(0, 10) && <StatusBadge tone="loi">hết trước hạn yêu cầu</StatusBadge>}</> },
    { key: 'tt', header: 'Trạng thái', render: (g) => (g.conHieuLuc ? <StatusBadge tone="dat">Còn hiệu lực</StatusBadge> : <StatusBadge tone="nhap">{label(g.trangThai)}</StatusBadge>) },
  ];
  return (
    <Card title="Bảo lãnh dự thầu" actions={canAdd ? <Button small variant="phu" icon={<ShieldCheck size={16} />} onClick={onAdd}>Thêm bảo lãnh</Button> : undefined}>
      <p className="ui-chu-phu">Bảo lãnh dự thầu vào sổ bảo lãnh và trừ hạn mức ngân hàng như mọi bảo lãnh còn hiệu lực.</p>
      <DataTable columns={columns} rows={d.baoLanh} rowKey={(g) => g.id} caption="Bảo lãnh dự thầu" empty={{ title: 'Chưa có bảo lãnh dự thầu.' }} />
    </Card>
  );
}

interface EstimateRow {
  id: string;
  phuongAn: string;
  phienBan: number;
  trangThai: string;
  ghiChu: string | null;
  soDong: number;
  tong: { tongGia: string } | null;
}

/**
 * Giá dự thầu của cơ hội: danh sách phương án, phiên bản (bấm để mở trang giá dự thầu — M17-4b); người có GIA_DU_THAU_SUA lập phương án mới
 * (trống hoặc chép toàn bộ từ một bản có sẵn — phương án là bản riêng, đổi giá ở bản này không đổi bản kia).
 */
function EstimatesCard({ id, canCreate }: { id: string; canCreate: boolean }) {
  const state = useLoad(() => api.get<{ ghiChuCachTinh: string; giaDuThau: EstimateRow[] }>(`/dau-thau/co-hoi/${id}/gia-du-thau`), [id]);
  const [creating, setCreating] = useState(false);
  const [from, setFrom] = useState('');
  if (state.error) return null;
  const rows = Array.isArray(state.data?.giaDuThau) ? state.data!.giaDuThau : [];
  const columns: Column<EstimateRow>[] = [
    { key: 'pa', header: 'Phương án', render: (e) => <a href={href(`dau-thau/gia-du-thau/${e.id}`)}>{`Phương án ${e.phuongAn} · phiên bản ${e.phienBan}`}</a> },
    { key: 'tt', header: 'Trạng thái', render: (e) => <StatusBadge tone={e.trangThai === 'DA_DUYET' ? 'dat' : e.trangThai === 'CHO_DUYET' ? 'cho' : 'nhap'}>{e.trangThai === 'DA_DUYET' ? 'Đã duyệt' : e.trangThai === 'CHO_DUYET' ? 'Chờ duyệt' : 'Nháp'}</StatusBadge> },
    { key: 'sd', header: 'Số dòng', numeric: true, render: (e) => e.soDong },
    { key: 'tg', header: 'Tổng giá (đồng)', numeric: true, render: (e) => (e.tong ? formatMoney(e.tong.tongGia) : <span className="ui-chu-phu">không có quyền xem</span>) },
    { key: 'gc', header: 'Giả định', wide: true, render: (e) => e.ghiChu ?? '—' },
  ];
  return (
    <Card title="Giá dự thầu" actions={canCreate && !creating ? <Button small variant="phu" onClick={() => setCreating(true)}>Lập phương án</Button> : undefined}>
      <Status state={state}>
        {(data) => (
          <>
            <p className="ui-chu-phu">{data.ghiChuCachTinh}</p>
            {creating && (
              <div className="ui-thanh">
                <SelectInput label="Lập từ" value={from} onChange={(e) => setFrom(e.target.value)}>
                  <option value="">Phương án trống</option>
                  {rows.map((e) => (
                    <option key={e.id} value={e.id}>Chép phương án {e.phuongAn}, phiên bản {e.phienBan}</option>
                  ))}
                </SelectInput>
                <ActionButton action={() => api.post<{ id: string }>(`/dau-thau/co-hoi/${id}/gia-du-thau`, from ? { tuGiaDuThauId: from } : {})} onDone={(r) => go(`dau-thau/gia-du-thau/${(r as { id: string }).id}`)}>
                  Tạo phương án
                </ActionButton>
                <Button small variant="chu" onClick={() => setCreating(false)}>Thôi</Button>
              </div>
            )}
            <DataTable columns={columns} rows={rows} rowKey={(e) => e.id} caption="Phương án giá dự thầu" empty={{ title: 'Chưa lập giá dự thầu.' }} />
          </>
        )}
      </Status>
    </Card>
  );
}

function ClarificationsCard({ detail: d, canEdit, onAdd, onChanged }: { detail: BidDetail; canEdit: boolean; onAdd: () => void; onChanged: () => void }) {
  const [answering, setAnswering] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  return (
    <Card title="Làm rõ" actions={canEdit ? <Button small variant="phu" onClick={onAdd}>Thêm làm rõ</Button> : undefined}>
      {d.lamRo.length === 0 ? (
        <p className="ui-chu-phu">Chưa có làm rõ.</p>
      ) : (
        <ul className="ui-ds-gon" aria-label="Làm rõ">
          {d.lamRo.map((c) => (
            <li key={c.id}>
              <strong>{formatDate(c.ngay)} · {c.chieu === 'BEN_MOI_HOI' ? 'Bên mời thầu hỏi' : '368 hỏi'}</strong>
              {c.han && <span className="ui-chu-phu"> · hạn {formatDate(c.han)}</span>}
              <div>{c.noiDung}</div>
              {c.traLoi ? (
                <div className="ui-chu-phu">Trả lời ({formatDate(c.traLoiLuc)}): {c.traLoi}</div>
              ) : canEdit && answering !== c.id ? (
                <Button small variant="chu" onClick={() => { setAnswering(c.id); setAnswer(''); }}>Ghi trả lời</Button>
              ) : (
                !canEdit && <div className="ui-chu-phu">Chưa trả lời.</div>
              )}
              {answering === c.id && (
                <div>
                  <TextArea label="Nội dung trả lời" value={answer} onChange={(e) => setAnswer(e.target.value)} />
                  <ActionButton small action={() => api.post(`/dau-thau/lam-ro/${c.id}/tra-loi`, { traLoi: answer })} onDone={() => { setAnswering(null); onChanged(); }}>Lưu trả lời</ActionButton>
                </div>
              )}
              {c.tep.map((f) => (
                <div key={f.id ?? f.sha256}>
                  <Button small variant="chu" icon={<Download size={14} />} onClick={() => downloadFile(`/dau-thau/lam-ro/tep/${f.id}`, f.tenTep)}>{f.tenTep}</Button>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function SubmissionsCard({ detail: d, canAdd, onAdd }: { detail: BidDetail; canAdd: boolean; onAdd: () => void }) {
  const columns: Column<BidDetail['hoSoNop'][number]>[] = [
    { key: 'luc', header: 'Nộp lúc', render: (s) => formatVietnamDateTime(s.nopLuc) },
    { key: 'pa', header: 'Phương án', render: (s) => s.phuongAn ?? '—' },
    { key: 'gia', header: 'Giá dự thầu (đồng)', numeric: true, render: (s) => formatMoney(s.giaDuThau) },
    { key: 'giam', header: 'Giảm giá', numeric: true, render: (s) => formatMoney(s.giamGia) },
    { key: 'sau', header: 'Sau giảm giá', numeric: true, render: (s) => formatMoney(s.giaSauGiam) },
    { key: 'tep', header: 'Bản nộp', render: (s) => <Button small variant="chu" icon={<Download size={14} />} onClick={() => downloadFile(`/dau-thau/ho-so-nop/${s.id}/tep`, s.tep.tenTep)}>{s.tep.tenTep}</Button> },
  ];
  return (
    <Card title="Hồ sơ nộp" actions={canAdd ? <Button small variant="phu" onClick={onAdd}>Lưu bản đã nộp</Button> : undefined}>
      <p className="ui-chu-phu">Bản đã nộp lưu kèm mã băm, không sửa, không xóa. Nộp thầu thực hiện trên hệ thống mạng đấu thầu quốc gia; phần mềm chỉ lưu bản đã nộp.</p>
      <DataTable columns={columns} rows={d.hoSoNop} rowKey={(s) => s.id} caption="Hồ sơ nộp" empty={{ title: 'Chưa lưu hồ sơ nộp.' }} />
    </Card>
  );
}

function ResultCard({ detail: d, canAdd, onAdd }: { detail: BidDetail; canAdd: boolean; onAdd: () => void }) {
  const config = useLoad(() => api.get<BidConfig>('/cau-hinh-dau-thau'), []);
  const reason = (code: string | null) => config.data?.lyDoTruot?.find((r) => r.ma === code)?.ten ?? code;
  const r = d.ketQua;
  return (
    <Card title="Kết quả" actions={canAdd ? <Button small onClick={onAdd}>Ghi kết quả</Button> : undefined}>
      {r ? (
        <InfoRows
          rows={[
            ['Kết quả', <StatusTag key="kq" status={d.trangThai} />],
            ['Ngày quyết định', formatDate(r.ngayQuyetDinh)],
            ...(d.trangThai === 'TRUNG'
              ? ([['Giá trúng', `${formatMoney(r.giaTrung)} đồng`]] as [string, ReactNode][])
              : ([
                  ['Nhóm lý do', reason(r.nhomLyDo)],
                  ['Nhà thầu trúng', r.nhaThauTrung],
                  ['Giá nhà thầu trúng', r.giaNhaThauTrung ? `${formatMoney(r.giaNhaThauTrung)} đồng` : null],
                ] as [string, ReactNode][])),
            ['Ghi chú', r.ghiChu],
          ]}
        />
      ) : (
        <p className="ui-chu-phu">Chưa có kết quả.</p>
      )}
    </Card>
  );
}

/**
 * M32-11 (docs/67 mục 6.11): khối "Kế hoạch năm" (năm, sản lượng, nghiệm thu — đồng, sau thuế) cho gói thầu dự kiến trúng. Hiện khi trạng
 * thái thuộc cấu hình `baoCao.keHoachSxkd.trangThaiCoHoiDuKien` (mặc định "Đã nộp") hoặc đã có kế hoạch; số này vào nhóm II của báo cáo
 * Kế hoạch sản xuất kinh doanh năm.
 */
function AnnualPlanCard({ detail: d, canEdit, onSaved }: { detail: BidDetail; canEdit: boolean; onSaved: () => void }) {
  const config = useLoad(() => api.get<{ keHoachSxkd?: { trangThaiCoHoiDuKien: string[] } }>('/bao-cao/cau-hinh').catch(() => ({ keHoachSxkd: undefined })), []);
  const expected = config.data?.keHoachSxkd?.trangThaiCoHoiDuKien ?? ['DA_NOP'];
  const plan = d.keHoachNam ?? null;
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ nam: '', sanLuong: '', nghiemThu: '' });
  if (!showAnnualPlan(d.trangThai, expected, plan !== null)) return null;
  const open = () => {
    setForm({ nam: plan ? String(plan.nam) : String(new Date().getFullYear()), sanLuong: plan?.sanLuong ? formatMoney(plan.sanLuong) : '', nghiemThu: plan?.nghiemThu ? formatMoney(plan.nghiemThu) : '' });
    setEditing(true);
  };
  const save = async () => {
    await api.put<BidDetail>(`/dau-thau/co-hoi/${d.id}/ke-hoach-nam`, annualPlanPayload(form));
    setEditing(false);
  };
  return (
    <Card title="Kế hoạch năm (gói thầu dự kiến trúng)" actions={canEdit && !editing ? <Button small variant="phu" onClick={open}>{plan ? 'Sửa' : 'Ghi kế hoạch năm'}</Button> : undefined}>
      <p className="ui-chu-phu">Số liệu đưa vào nhóm "Công trình dự kiến thực hiện trong năm" của báo cáo Kế hoạch sản xuất kinh doanh năm. Đơn vị: đồng, giá trị sau thuế.</p>
      {editing ? (
        <>
          <FormSection title="Kế hoạch năm">
            <TextInput label="Năm kế hoạch" inputMode="numeric" value={form.nam} onChange={(e) => setForm({ ...form, nam: e.target.value })} hint="Để trống rồi lưu để xóa kế hoạch năm." />
            <TextInput label="Sản lượng kế hoạch (đồng)" inputMode="numeric" value={form.sanLuong} onChange={(e) => setForm({ ...form, sanLuong: e.target.value })} />
            <TextInput label="Nghiệm thu kế hoạch (đồng)" inputMode="numeric" value={form.nghiemThu} onChange={(e) => setForm({ ...form, nghiemThu: e.target.value })} />
          </FormSection>
          <FormActions>
            <Button variant="phu" onClick={() => setEditing(false)}>Hủy</Button>
            <ActionButton action={save} onDone={onSaved}>Lưu kế hoạch năm</ActionButton>
          </FormActions>
        </>
      ) : plan ? (
        <InfoRows
          rows={[
            ['Năm', String(plan.nam)],
            ['Sản lượng kế hoạch', plan.sanLuong ? `${formatMoney(plan.sanLuong)} đồng` : null],
            ['Nghiệm thu kế hoạch', plan.nghiemThu ? `${formatMoney(plan.nghiemThu)} đồng` : null],
          ]}
        />
      ) : (
        <p className="ui-chu-phu">Chưa ghi kế hoạch năm.</p>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Hộp thoại thao tác

function SubmitDecisionDialog({ detail: d, onClose, onDone }: { detail: BidDetail; onClose: () => void; onDone: (w: BidDetail['canhBao']) => void }) {
  const [note, setNote] = useState('');
  return (
    <Dialog
      open
      title="Trình quyết định tham gia"
      onClose={onClose}
      footer={
        <ActionButton
          action={() => api.post<BidDetail>(`/dau-thau/co-hoi/${d.id}/trinh-quyet-dinh`, { ghiChu: note.trim() || null })}
          onDone={(r) => {
            onDone((r as BidDetail).canhBao ?? []);
            onClose();
          }}
        >
          Trình
        </ActionButton>
      }
    >
      <p className="ui-chu-phu">
        <AlertTriangle size={16} aria-hidden="true" /> Phần mềm kiểm tra chứng chỉ, hợp đồng tương tự, bảo lãnh dự thầu, hạn mức ngân hàng và chỉ cảnh báo — vẫn trình được. Cảnh báo hiện ở khung "Đối chiếu năng lực" và sau khi trình.
      </p>
      <TextArea label="Ghi chú trình" value={note} onChange={(e) => setNote(e.target.value)} />
    </Dialog>
  );
}

function ReasonDialog({ id, kind, onClose, onDone }: { id: string; kind: 'khong-tham-gia' | 'huy'; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open
      title={kind === 'huy' ? 'Hủy cơ hội' : 'Không tham gia'}
      onClose={onClose}
      footer={
        <ActionButton variant={kind === 'huy' ? 'nguy-hiem' : 'chinh'} action={() => api.post(`/dau-thau/co-hoi/${id}/${kind}`, { lyDo: reason })} onDone={() => { onDone(); onClose(); }}>
          Xác nhận
        </ActionButton>
      }
    >
      <TextArea label="Lý do" required value={reason} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  );
}

function GuaranteeDialog({ detail: d, onClose, onDone }: { detail: BidDetail; onClose: () => void; onDone: () => void }) {
  const banks = useLoad(() => api.get<PartnerOption[]>('/doi-tac?vaiTro=NGAN_HANG'), []);
  const [f, setF] = useState({ nganHangId: '', soThu: '', giaTri: d.baoDamDuThau ?? '', ngayPhatHanh: '', ngayHetHan: d.baoLanhPhaiConHanToi?.slice(0, 10) ?? '', ghiChu: '' });
  return (
    <Dialog
      open
      title="Thêm bảo lãnh dự thầu"
      onClose={onClose}
      footer={
        <ActionButton
          action={() => {
            if (!f.nganHangId) throw new Error('Phải chọn ngân hàng phát hành.');
            return api.post(`/dau-thau/co-hoi/${d.id}/bao-lanh`, { nganHangId: f.nganHangId, soThu: f.soThu, giaTri: parseMoneyInput(f.giaTri, 'Giá trị'), ngayPhatHanh: f.ngayPhatHanh, ngayHetHan: f.ngayHetHan, ghiChu: f.ghiChu.trim() || null });
          }}
          onDone={() => { onDone(); onClose(); }}
        >
          Lưu
        </ActionButton>
      }
    >
      <div className="ui-luoi-o">
        <SelectInput label="Ngân hàng phát hành" required value={f.nganHangId} onChange={(e) => setF({ ...f, nganHangId: e.target.value })}>
          <option value="">— Chọn —</option>
          {(Array.isArray(banks.data) ? banks.data : []).map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </SelectInput>
        <TextInput label="Số thư bảo lãnh" required value={f.soThu} onChange={(e) => setF({ ...f, soThu: e.target.value })} />
        <TextInput label="Giá trị (đồng)" required inputMode="numeric" value={f.giaTri} onChange={(e) => setF({ ...f, giaTri: e.target.value })} />
        <DateInput label="Ngày phát hành" required value={f.ngayPhatHanh} onChange={(e) => setF({ ...f, ngayPhatHanh: e.target.value })} />
        <DateInput label="Ngày hết hạn" required value={f.ngayHetHan} onChange={(e) => setF({ ...f, ngayHetHan: e.target.value })} />
      </div>
      <TextArea label="Ghi chú" value={f.ghiChu} onChange={(e) => setF({ ...f, ghiChu: e.target.value })} />
    </Dialog>
  );
}

function ClarificationDialog({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ ngay: vietnamToday(), chieu: 'BEN_MOI_HOI', noiDung: '', han: '' });
  const [file, setFile] = useState<File | null>(null);
  return (
    <Dialog
      open
      title="Thêm làm rõ"
      onClose={onClose}
      footer={
        <ActionButton
          action={async () => {
            const row = await api.post<{ id: string }>(`/dau-thau/co-hoi/${id}/lam-ro`, { ngay: f.ngay, chieu: f.chieu, noiDung: f.noiDung, han: f.han || null });
            if (file) {
              const form = new FormData();
              form.append('tep', file);
              await api.upload(`/dau-thau/lam-ro/${row.id}/tep`, form);
            }
            return row;
          }}
          onDone={() => { onDone(); onClose(); }}
        >
          Lưu
        </ActionButton>
      }
    >
      <div className="ui-luoi-o">
        <DateInput label="Ngày" required value={f.ngay} onChange={(e) => setF({ ...f, ngay: e.target.value })} />
        <SelectInput label="Chiều" value={f.chieu} onChange={(e) => setF({ ...f, chieu: e.target.value })}>
          <option value="BEN_MOI_HOI">Bên mời thầu hỏi</option>
          <option value="368_HOI">368 hỏi</option>
        </SelectInput>
        <DateInput label="Hạn trả lời" value={f.han} onChange={(e) => setF({ ...f, han: e.target.value })} />
      </div>
      <TextArea label="Nội dung" required rows={4} value={f.noiDung} onChange={(e) => setF({ ...f, noiDung: e.target.value })} />
      <Field label="Tệp kèm (nếu có)">
        <input type="file" aria-label="Tệp kèm làm rõ" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
    </Dialog>
  );
}

function SubmissionDialog({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const estimates = useLoad(() => api.get<{ giaDuThau: EstimateRow[] }>(`/dau-thau/co-hoi/${id}/gia-du-thau`), [id]);
  const approved = (Array.isArray(estimates.data?.giaDuThau) ? estimates.data!.giaDuThau : []).filter((e) => e.trangThai === 'DA_DUYET');
  const [f, setF] = useState({ ngay: vietnamToday(), gio: '09:00', giaDuThau: '', giamGia: '', giaDuThauId: '', bienNhan: '' });
  const [file, setFile] = useState<File | null>(null);
  return (
    <Dialog
      open
      title="Lưu bản đã nộp"
      onClose={onClose}
      footer={
        <ActionButton
          confirm="Bản nộp lưu rồi không sửa, không xóa được. Lưu?"
          action={() => {
            if (!file) throw new Error('Chọn tệp bản đã nộp.');
            const form = new FormData();
            form.append('tep', file);
            form.append('nopLuc', vietnamDateTimeToIso(f.ngay, f.gio));
            form.append('giaDuThau', parseMoneyInput(f.giaDuThau, 'Giá dự thầu'));
            if (f.giamGia.trim()) form.append('giamGia', parseMoneyInput(f.giamGia, 'Giảm giá'));
            if (f.giaDuThauId) form.append('giaDuThauId', f.giaDuThauId);
            if (f.bienNhan.trim()) form.append('bienNhan', f.bienNhan.trim());
            return api.upload(`/dau-thau/co-hoi/${id}/ho-so-nop`, form);
          }}
          onDone={() => { onDone(); onClose(); }}
        >
          Lưu
        </ActionButton>
      }
    >
      <div className="ui-luoi-o">
        <DateInput label="Ngày nộp" required value={f.ngay} onChange={(e) => setF({ ...f, ngay: e.target.value })} />
        <TextInput label="Giờ nộp (giờ Việt Nam)" type="time" value={f.gio} onChange={(e) => setF({ ...f, gio: e.target.value })} />
        <SelectInput label="Giá dự thầu đã nộp" value={f.giaDuThauId} onChange={(e) => {
          const chosen = approved.find((x) => x.id === e.target.value);
          setF({ ...f, giaDuThauId: e.target.value, giaDuThau: chosen?.tong?.tongGia ?? f.giaDuThau });
        }}>
          <option value="">— Không gắn phương án —</option>
          {approved.map((e) => (
            <option key={e.id} value={e.id}>Phương án {e.phuongAn}, phiên bản {e.phienBan}</option>
          ))}
        </SelectInput>
        <TextInput label="Giá dự thầu (đồng)" required inputMode="numeric" value={f.giaDuThau} onChange={(e) => setF({ ...f, giaDuThau: e.target.value })} />
        <TextInput label="Giảm giá (đồng)" inputMode="numeric" value={f.giamGia} onChange={(e) => setF({ ...f, giamGia: e.target.value })} />
        <TextInput label="Biên nhận" value={f.bienNhan} onChange={(e) => setF({ ...f, bienNhan: e.target.value })} />
      </div>
      <Field label="Tệp bản đã nộp">
        <input type="file" aria-label="Tệp bản đã nộp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
    </Dialog>
  );
}

function ResultDialog({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const config = useLoad(() => api.get<BidConfig>('/cau-hinh-dau-thau'), []);
  const [f, setF] = useState({ ketQua: 'TRUNG', ngayQuyetDinh: vietnamToday(), giaTrung: '', nhomLyDo: '', ghiChu: '', nhaThauTrung: '', giaNhaThauTrung: '' });
  const won = f.ketQua === 'TRUNG';
  return (
    <Dialog
      open
      title="Ghi kết quả"
      onClose={onClose}
      footer={
        <ActionButton
          action={() =>
            api.post(`/dau-thau/co-hoi/${id}/ket-qua`, {
              ketQua: f.ketQua,
              ngayQuyetDinh: f.ngayQuyetDinh,
              ...(won
                ? { giaTrung: parseMoneyInput(f.giaTrung, 'Giá trúng') }
                : { nhomLyDo: f.nhomLyDo || null, nhaThauTrung: f.nhaThauTrung.trim() || null, giaNhaThauTrung: f.giaNhaThauTrung.trim() ? parseMoneyInput(f.giaNhaThauTrung, 'Giá nhà thầu trúng') : null }),
              ghiChu: f.ghiChu.trim() || null,
            })
          }
          onDone={() => { onDone(); onClose(); }}
        >
          Lưu
        </ActionButton>
      }
    >
      <div className="ui-luoi-o">
        <SelectInput label="Kết quả" value={f.ketQua} onChange={(e) => setF({ ...f, ketQua: e.target.value })}>
          <option value="TRUNG">Trúng thầu</option>
          <option value="TRUOT">Trượt thầu</option>
        </SelectInput>
        <DateInput label="Ngày quyết định" required value={f.ngayQuyetDinh} onChange={(e) => setF({ ...f, ngayQuyetDinh: e.target.value })} />
        {won ? (
          <TextInput label="Giá trúng (đồng)" required inputMode="numeric" value={f.giaTrung} onChange={(e) => setF({ ...f, giaTrung: e.target.value })} />
        ) : (
          <>
            <SelectInput label="Nhóm lý do" required value={f.nhomLyDo} onChange={(e) => setF({ ...f, nhomLyDo: e.target.value })}>
              <option value="">— Chọn —</option>
              {(config.data?.lyDoTruot ?? []).map((r) => (
                <option key={r.ma} value={r.ma}>{r.ten}</option>
              ))}
            </SelectInput>
            <TextInput label="Nhà thầu trúng (nếu công khai)" value={f.nhaThauTrung} onChange={(e) => setF({ ...f, nhaThauTrung: e.target.value })} />
            <TextInput label="Giá nhà thầu trúng (đồng)" inputMode="numeric" value={f.giaNhaThauTrung} onChange={(e) => setF({ ...f, giaNhaThauTrung: e.target.value })} />
          </>
        )}
      </div>
      <TextArea label="Ghi chú" value={f.ghiChu} onChange={(e) => setF({ ...f, ghiChu: e.target.value })} />
    </Dialog>
  );
}

interface ConvertResult {
  daCoTruoc: boolean;
  duAn: { id: string; code: string; name: string } | null;
  hopDong: { id: string; number: string } | null;
}

function ConvertDialog({ detail: d, onClose, onDone }: { detail: BidDetail; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ maDuAn: '', tenDuAn: d.tenDuAn ?? '', soHopDong: '' });
  const [result, setResult] = useState<ConvertResult | null>(null);
  return (
    <Dialog
      open
      title="Chuyển gói trúng thành dự án"
      onClose={() => {
        if (result) onDone();
        onClose();
      }}
      footer={
        result ? (
          result.duAn && <ButtonLink href={href(`du-an/${result.duAn.id}`)}>Mở dự án {result.duAn.code}</ButtonLink>
        ) : (
          <ActionButton
            action={() => api.post<ConvertResult>(`/dau-thau/co-hoi/${d.id}/chuyen-du-an`, { maDuAn: f.maDuAn.trim() || undefined, tenDuAn: f.tenDuAn.trim() || undefined, soHopDong: f.soHopDong.trim() || undefined })}
            onDone={(r) => setResult(r as ConvertResult)}
          >
            Chuyển thành dự án
          </ActionButton>
        )
      }
    >
      {result ? (
        <Notice tone="dat" title={result.daCoTruoc ? 'Gói này đã chuyển thành dự án từ trước' : 'Đã tạo dự án'}>
          Dự án {result.duAn?.code} — {result.duAn?.name}; hợp đồng nhận thầu nháp {result.hopDong?.number}. {result.daCoTruoc ? 'Không tạo thêm dự án.' : 'Kèm gói thầu, BOQ nháp và dự toán nội bộ nháp từ giá dự thầu đã nộp (nếu có).'}
        </Notice>
      ) : (
        <>
          <p className="ui-chu-phu">Một lệnh, chạy một lần: tạo dự án, gói thầu, hợp đồng nhận thầu nháp (giá trúng {formatMoney(d.giaTrung)} đồng, liên danh theo dự kiến), BOQ và dự toán nội bộ nháp từ giá dự thầu đã nộp. Gửi lại không tạo dự án thứ hai. Hồ sơ dự thầu gốc giữ nguyên.</p>
          <div className="ui-luoi-o">
            <TextInput label="Mã dự án (để trống: theo mã cơ hội)" value={f.maDuAn} onChange={(e) => setF({ ...f, maDuAn: e.target.value })} />
            <TextInput label="Tên dự án" value={f.tenDuAn} onChange={(e) => setF({ ...f, tenDuAn: e.target.value })} />
            <TextInput label="Số hợp đồng (để trống: phần mềm đặt)" value={f.soHopDong} onChange={(e) => setF({ ...f, soHopDong: e.target.value })} />
          </div>
        </>
      )}
    </Dialog>
  );
}

