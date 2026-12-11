// M8-7 (docs/46 mục M8, ghi chú M8-2, M8-4, M8-6): các trang RÚT GỌN cho tài khoản ngoài (tư vấn giám sát, chủ đầu tư, thầu phụ).
// - Trang dự án: hợp đồng mình được thấy; thầu phụ thêm tồn tại hiện trường giao cho mình; bên giám sát có lối sang nhật ký,
//   nghiệm thu, đề trình.
// - Trang hợp đồng: thông tin và BOQ; thầu phụ thêm kỳ thanh toán (đã duyệt trở đi) và vật tư cấp hộ.
// - Trang tài khoản (cho MỌI người dùng): tự đổi mật khẩu.
// Chỉ gọi các đường dẫn máy chủ đã mở cho tài khoản ngoài. Phần nào dự án chưa mở (máy chủ trả 403) thì hiện lời báo của máy
// chủ, không coi là lỗi. Tiền, đơn giá: máy chủ che thế nào hiện thế ấy; giao diện không tự tính.
// GD-2 (docs/60): dùng bộ thành phần chung.
// M8-11 (docs/58 mục G.3): thầu phụ có nút "Báo đã sửa" ở tồn tại giao cho đơn vị mình; bên giám sát, thầu phụ có nút "Hồ sơ dự án"
// khi dự án mở hồ sơ cho tài khoản ngoài.
// M12-12 (docs/58 mục A.4.4, A.6 số 4): bên giám sát có nút "Tiến độ" khi dự án bật cờ chia sẻ — bảng cây chỉ xem, không cột tiền.
import { TwoFactorAccountCard } from '../auth/TwoFactor';
import { useState, type ReactNode } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, Status, canDo, useLoad, type Me } from '../components/common';
import { Button, ButtonLink, Card, DataTable, Dialog, FormActions, Notice, PageHeader, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import { EvidencePhotos } from '../evidence/EvidencePhotos';
import {
  contractTabsFor, DEDUCTION_LABELS, delayLabel, EXTERNAL_CONTRACT_TAB_LABELS, externalRolesOf, indentedName, ISSUE_STATUS_LABELS, loadGated, passwordProblem,
  type BoqView, type ContractRow, type ExternalContractTab, type Gated, type IssueRow, type SharedSchedule, type SharedScheduleTask, type SharedSchedules, type SubPeriodDetail, type SubPeriodRow, type SuppliedView,
} from '../external/model';
import { formatDate, formatMoney, formatQuantity, formatRateBp, label } from '../format';
import { href } from '../router';
import { ChatNotifications } from './ChatNotifications';
import { MorningBriefToggle } from '../command/MorningBrief';
import { CalendarFeedCard } from './CalendarSettings';
import { SubcontractorNcrFixDialog } from './QualityNcr';

const HIDDEN = 'Không hiển thị';
const money = (value: string | null | undefined) => (value === null || value === undefined ? HIDDEN : formatMoney(value));

/** Một phần của trang: có dữ liệu thì vẽ; dự án chưa mở thì hiện lời báo của máy chủ dạng ghi chú (không phải lỗi). */
function GatedSection<T>({ path, children }: { path: string; children: (data: T) => ReactNode }) {
  const state = useLoad(() => loadGated<T>(path), [path]);
  return (
    <Status state={state}>
      {(result: Gated<T>) =>
        result.closed !== undefined ? (
          <Notice tone="tin" passive>
            {result.closed}
          </Notice>
        ) : (
          <>{children(result.data)}</>
        )
      }
    </Status>
  );
}

function PriceNote({ hidden }: { hidden?: boolean }) {
  if (!hidden) return null;
  return <p className="ui-chu-phu">Đơn giá và số tiền chưa được mở cho tài khoản của bạn ở dự án này nên không hiển thị.</p>;
}

// ------------------------------------------------------------ M12-12: tiến độ chỉ đọc

const SHARED_TASK_COLUMNS: Column<SharedScheduleTask>[] = [
  { key: 'ma', header: 'Mã', render: (t) => t.ma },
  { key: 'ten', header: 'Công việc', wide: true, render: (t) => (t.loai === 'TOM_TAT' ? <strong>{indentedName(t)}</strong> : indentedName(t)) },
  { key: 'batDau', header: 'Bắt đầu', render: (t) => formatDate(t.batDau) },
  { key: 'ketThuc', header: 'Kết thúc', render: (t) => formatDate(t.ketThuc) },
  { key: 'baseline', header: 'Kết thúc theo baseline', render: (t) => (t.baselineKetThuc ? formatDate(t.baselineKetThuc) : '—') },
  { key: 'lech', header: 'Lệch (ngày)', numeric: true, render: (t) => (t.lechKetThucNgay === null ? '—' : String(t.lechKetThucNgay)) },
  { key: 'keHoach', header: '% kế hoạch', numeric: true, render: (t) => formatRateBp(t.tyLeKeHoachPhanVan) },
  { key: 'thucTe', header: '% thực tế', numeric: true, render: (t) => formatRateBp(t.tyLeThucTePhanVan) },
  { key: 'chenhLech', header: 'Chênh lệch', numeric: true, render: (t) => formatRateBp(t.chenhLechPhanVan) },
  { key: 'mucCham', header: 'Tình trạng', render: (t) => { const text = delayLabel(t); return text ? <StatusBadge tone={t.mucCham === 'DO' ? 'loi' : 'cho'}>{text}</StatusBadge> : ''; } },
];

function SharedScheduleCard({ schedule }: { schedule: SharedSchedule }) {
  return (
    <Card title={`${schedule.ten}${schedule.soHopDong ? ` – hợp đồng ${schedule.soHopDong}` : ''}`}>
      <p className="ui-chu-phu">
        Chỉ xem, tại ngày {formatDate(schedule.ngay)}. {schedule.moTaKieuSo}
        {schedule.baseline ? ` (chụp ngày ${formatDate(schedule.baseline.ngayChup)})` : ''}. Thực tế {formatRateBp(schedule.tongHop.tyLeThucTePhanVan)}, kế hoạch{' '}
        {formatRateBp(schedule.tongHop.tyLeKeHoachPhanVan)}.
      </p>
      <DataTable caption="Tiến độ chỉ xem" columns={SHARED_TASK_COLUMNS} rows={schedule.congViec} rowKey={(t) => t.id} rowTone={(t) => (t.mucCham ? 'cho' : undefined)} empty={{ title: 'Bản tiến độ chưa có công việc.' }} />
      {schedule.moc.length > 0 && (
        <p className="ui-chu-phu">
          Mốc: {schedule.moc.map((m) => `${m.ten} (${formatDate(m.ngay)}${m.daDat ? ', đã đạt' : ''})`).join('; ')}.
        </p>
      )}
      <p className="ui-chu-phu">{schedule.ghiChu}</p>
    </Card>
  );
}

/** Nút "Tiến độ" chỉ hiện khi dự án đã mở tiến độ cho tài khoản này (máy chủ trả 403 thì không hiện gì). */
function SharedScheduleSection({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const state = useLoad(() => loadGated<SharedSchedules>(`/du-an/${projectId}/tien-do/chia-se`), [projectId]);
  const result = state.data;
  if (!result || result.closed !== undefined) return null;
  return (
    <>
      <div className="ui-nut-cuoi">
        <Button variant="phu" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Ẩn tiến độ' : 'Tiến độ'}
        </Button>
      </div>
      {open &&
        (result.data.banTienDo.length ? (
          result.data.banTienDo.map((s) => <SharedScheduleCard key={s.id} schedule={s} />)
        ) : (
          <Notice tone="tin" passive>
            Dự án chưa có bản tiến độ đang dùng của hợp đồng nhận thầu.
          </Notice>
        ))}
    </>
  );
}

// ------------------------------------------------------------ M8-11: hồ sơ dự án, báo đã sửa

/** Nút "Hồ sơ dự án" chỉ hiện khi dự án đã mở hồ sơ cho tài khoản ngoài (cờ `externalFolders`; máy chủ trả 403 thì không hiện). */
function DossierLink({ projectId }: { projectId: string }) {
  const state = useLoad(() => loadGated<unknown[]>(`/du-an/${projectId}/ho-so/thu-muc`), [projectId]);
  const result = state.data;
  if (!result || result.closed !== undefined) return null;
  return (
    <Card title="Hồ sơ dự án">
      <p className="ui-chu-phu">Các thư mục hồ sơ dự án mở cho vai trò của bạn. Thư mục khác không hiện.</p>
      <div className="ui-nut-cuoi">
        <ButtonLink variant="phu" href={href(`du-an/${projectId}/kho-ho-so`)}>
          Hồ sơ dự án
        </ButtonLink>
      </div>
    </Card>
  );
}

function ReportFixedDialog({ issue, onClose, onDone }: { issue: IssueRow; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  return (
    <Dialog open title={`Báo đã sửa ${issue.so}`} onClose={onClose}>
      <p>
        <strong>{issue.tieuDe}</strong> — {issue.viTri}
      </p>
      <EvidencePhotos title="Ảnh sau sửa" doiTuong="SiteIssueFix" doiTuongId={issue.id} canAdd canManage={false} emptyText="Chưa có ảnh sau sửa. Hãy chụp hoặc chọn ít nhất một ảnh." />
      <TextArea label="Ghi chú (không bắt buộc)" value={note} onChange={(e) => setNote(e.target.value)} />
      <FormActions>
        <ActionButton action={() => api.post(`/thau-phu/ton-tai/${issue.id}/bao-da-sua`, { ghiChu: note.trim() || null })} onDone={onDone}>
          Gửi báo đã sửa
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}

// ------------------------------------------------------------ Trang dự án

const ISSUE_COLUMNS: Column<IssueRow>[] = [
  { key: 'so', header: 'Số', render: (i) => i.so },
  { key: 'tieuDe', header: 'Tồn tại', wide: true, render: (i) => i.tieuDe },
  { key: 'viTri', header: 'Vị trí', wide: true, render: (i) => i.viTri },
  { key: 'mucDo', header: 'Mức độ', render: (i) => label(i.mucDo) },
  { key: 'hanSua', header: 'Hạn sửa', render: (i) => formatDate(i.hanSua) },
  { key: 'trangThai', header: 'Trạng thái', render: (i) => <StatusBadge tone={i.trangThai === 'MO' ? 'cho' : i.trangThai === 'DONG' ? 'dat' : 'nhap'}>{ISSUE_STATUS_LABELS[i.trangThai] ?? i.trangThai}</StatusBadge> },
];

export function ExternalProjectPage({ projectId, me }: { projectId: string; me: Me | null }) {
  const projects = useLoad(() => api.get<{ id: string; code: string; name: string }[]>('/du-an'), []);
  const project = (Array.isArray(projects.data) ? projects.data : []).find((p) => p.id === projectId);
  const roles = externalRolesOf(me, projectId);
  const isSub = roles.includes('THAU_PHU');
  const supervises = roles.includes('TU_VAN_GIAM_SAT') || roles.includes('CHU_DAU_TU');
  // M8-11 (docs/58 mục G.3): thầu phụ tự báo "đã sửa" tồn tại giao cho đơn vị mình (máy chủ kiểm đối tác, cờ, ảnh sau sửa).
  const [fixing, setFixing] = useState<IssueRow | null>(null);
  const [round, setRound] = useState(0);
  const issueColumns: Column<IssueRow>[] = [
    ...ISSUE_COLUMNS,
    {
      key: 'baoDaSua',
      header: 'Thao tác',
      render: (i) =>
        i.trangThai !== 'MO' ? (
          ''
        ) : i.ncr ? (
          <Button variant="phu" small onClick={() => setFixing(i)} aria-label={`Báo đã sửa NCR ${i.ncr.so}`}>
            Báo đã sửa NCR
          </Button>
        ) : (
          <Button variant="phu" small onClick={() => setFixing(i)} aria-label={`Báo đã sửa ${i.so}`}>
            Báo đã sửa
          </Button>
        ),
    },
  ];
  const contractColumns: Column<ContractRow>[] = [
    { key: 'so', header: 'Số hợp đồng', render: (c) => <a href={href(`hop-dong/${c.id}`)}>{c.number}</a> },
    { key: 'loai', header: 'Loại', render: (c) => label(c.direction) },
    { key: 'ngayKy', header: 'Ngày ký', render: (c) => formatDate(c.signedDate) },
    { key: 'benGiao', header: 'Bên giao thầu', wide: true, render: (c) => c.partyA?.name ?? '—' },
    { key: 'benNhan', header: 'Bên nhận thầu', wide: true, render: (c) => c.partyB?.name ?? '—' },
  ];
  return (
    <section>
      <PageHeader title={project ? `${project.code} – ${project.name}` : 'Dự án'}>
        <p className="ui-chu-phu">Bạn đang dùng tài khoản ngoài: chỉ thấy đúng phần việc được mời ở dự án này.</p>
      </PageHeader>
      {supervises && (
        <Card title="Phần việc của bên giám sát">
          <div className="ui-nut-cuoi">
            <ButtonLink variant="phu" href={href(`du-an/${projectId}/nhat-ky`)}>
              Nhật ký thi công
            </ButtonLink>
            <ButtonLink variant="phu" href={href(`du-an/${projectId}/nghiem-thu`)}>
              Nghiệm thu
            </ButtonLink>
            <ButtonLink variant="phu" href={href(`du-an/${projectId}/hien-truong`)}>
              Đề trình, hỏi đáp, tồn tại
            </ButtonLink>
          </div>
          <SharedScheduleSection projectId={projectId} />
        </Card>
      )}
      {(supervises || isSub) && <DossierLink projectId={projectId} />}
      <Card title="Hợp đồng">
        <GatedSection<ContractRow[]> path={`/du-an/${projectId}/hop-dong`}>
          {(rows) => <DataTable caption="Hợp đồng được xem" columns={contractColumns} rows={rows} rowKey={(c) => c.id} empty={{ title: 'Chưa có hợp đồng nào mở cho tài khoản của bạn.', hint: 'Hợp đồng hiện ở đây sau khi có hiệu lực.' }} />}
        </GatedSection>
      </Card>
      {isSub && (
        <Card title="Tồn tại hiện trường giao cho đơn vị tôi">
          <GatedSection<IssueRow[]> key={round} path={`/du-an/${projectId}/ton-tai`}>
            {(rows) => (
              <>
                <p className="ui-chu-phu">Sửa xong, bấm "Báo đã sửa" và gửi kèm ảnh sau sửa. Người của công ty sẽ kiểm tra rồi đóng hoặc trả lại; đơn vị bạn không tự đóng được tồn tại.</p>
                <DataTable caption="Tồn tại giao cho đơn vị tôi" columns={issueColumns} rows={rows} rowKey={(i) => i.id} rowTone={(i) => (i.trangThai === 'MO' ? 'cho' : undefined)} empty={{ title: 'Không có tồn tại nào đang giao cho đơn vị của bạn.' }} />
              </>
            )}
          </GatedSection>
        </Card>
      )}
      {fixing && (fixing.ncr ? (
        <SubcontractorNcrFixDialog key={`${fixing.id}-${round}`} issue={{ ...fixing, ncr: fixing.ncr }} onClose={() => setFixing(null)} onDone={() => { setFixing(null); setRound(round + 1); }} />
      ) : (
        <ReportFixedDialog key={`${fixing.id}-${round}`} issue={fixing} onClose={() => setFixing(null)} onDone={() => { setFixing(null); setRound(round + 1); }} />
      ))}
    </section>
  );
}

// ------------------------------------------------------------ Trang hợp đồng

function BoqCard({ contractId }: { contractId: string }) {
  const columns: Column<BoqView['dong'][number]>[] = [
    { key: 'ma', header: 'Mã hiệu', render: (l) => l.code ?? '' },
    { key: 'noiDung', header: 'Nội dung công việc', wide: true, render: (l) => l.description },
    { key: 'donVi', header: 'Đơn vị', render: (l) => l.unit ?? '' },
    { key: 'khoiLuong', header: 'Khối lượng', numeric: true, render: (l) => formatQuantity(l.quantity) },
    { key: 'donGia', header: 'Đơn giá', numeric: true, render: (l) => money(l.unitPrice) },
    { key: 'thanhTien', header: 'Thành tiền', numeric: true, render: (l) => money(l.amount) },
  ];
  return (
    <Card title="Bảng khối lượng (BOQ) đang hiệu lực">
      <GatedSection<BoqView> path={`/hop-dong/${contractId}/boq`}>
        {(boq) => (
          <>
            <PriceNote hidden={boq.dong.some((l) => l.daCheDonGia)} />
            <DataTable caption="Bảng khối lượng hợp đồng" columns={columns} rows={boq.dong} rowKey={(l) => l.id} empty={{ title: 'Hợp đồng chưa có bảng khối lượng đang hiệu lực.' }} />
            {boq.tong !== null && boq.dong.length > 0 && (
              <p>
                Tổng thành tiền: <strong>{formatMoney(boq.tong)}</strong>
              </p>
            )}
          </>
        )}
      </GatedSection>
    </Card>
  );
}

function PeriodDetail({ id }: { id: string }) {
  const lineColumns: Column<SubPeriodDetail['dong'][number]>[] = [
    { key: 'ma', header: 'Mã hiệu', render: (l) => l.maHieu ?? '' },
    { key: 'noiDung', header: 'Nội dung công việc', wide: true, render: (l) => l.noiDung ?? '—' },
    { key: 'donVi', header: 'Đơn vị', render: (l) => l.donVi ?? '' },
    { key: 'khoiLuong', header: 'Khối lượng kỳ này', numeric: true, render: (l) => (l.cachTinh === 'TY_LE' ? `Lũy kế ${formatRateBp(l.tyLeLuyKe)}` : formatQuantity(l.khoiLuongKyNay)) },
    { key: 'donGia', header: 'Đơn giá', numeric: true, render: (l) => money(l.unitPrice) },
    { key: 'thanhTien', header: 'Thành tiền kỳ này', numeric: true, render: (l) => money(l.amount) },
  ];
  const deductionColumns: Column<SubPeriodDetail['khauTru'][number]>[] = [
    { key: 'loai', header: 'Loại', render: (d) => DEDUCTION_LABELS[d.loai] ?? d.loai },
    { key: 'dienGiai', header: 'Diễn giải', wide: true, render: (d) => d.dienGiai },
    { key: 'soTien', header: 'Số tiền', numeric: true, render: (d) => money(d.soTien) },
  ];
  return (
    <GatedSection<SubPeriodDetail> path={`/thau-phu/thanh-toan/${id}`}>
      {(p) => (
        <Card title={`Kỳ ${p.ky}: ${formatDate(p.tuNgay)} – ${formatDate(p.denNgay)}`}>
          <p>
            Trạng thái: <StatusBadge tone={p.trangThai === 'DA_CHOT' ? 'dat' : 'tin'}>{label(p.trangThai)}</StatusBadge>
          </p>
          <PriceNote hidden={p.daCheDonGia} />
          <DataTable caption={`Khối lượng kỳ ${p.ky}`} columns={lineColumns} rows={p.dong} rowKey={(l) => l.dongBoqKey} empty={{ title: 'Kỳ này không có dòng khối lượng.' }} />
          {p.khauTru.length > 0 && (
            <>
              <h3>Khấu trừ</h3>
              <DataTable caption={`Khấu trừ kỳ ${p.ky}`} columns={deductionColumns} rows={p.khauTru} rowKey={(_, i) => String(i)} />
            </>
          )}
          {p.tongHop && <h3>Tổng hợp kỳ</h3>}
          {p.tongHop && (
            <dl className="ui-thong-tin">
              <dt>Giá trị kỳ này</dt>
              <dd>{money(p.tongHop.giaTriKy)}</dd>
              <dt>Thuế giá trị gia tăng</dt>
              <dd>{money(p.tongHop.thue)}</dd>
              <dt>Thu hồi tạm ứng</dt>
              <dd>{money(p.tongHop.thuHoiTamUng)}</dd>
              <dt>Giữ lại</dt>
              <dd>{money(p.tongHop.giuLai)}</dd>
              <dt>Khấu trừ khác</dt>
              <dd>{money(p.tongHop.khauTruKhac)}</dd>
              <dt>Giá trị đề nghị thanh toán</dt>
              <dd>
                <strong>{money(p.tongHop.deNghi)}</strong>
              </dd>
              {p.tongHop.duocChapNhan !== null && (
                <>
                  <dt>Giá trị được chấp nhận</dt>
                  <dd>{money(p.tongHop.duocChapNhan)}</dd>
                </>
              )}
            </dl>
          )}
        </Card>
      )}
    </GatedSection>
  );
}

function PaymentsTab({ contractId }: { contractId: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const columns: Column<SubPeriodRow>[] = [
    { key: 'ky', header: 'Kỳ', render: (p) => `Kỳ ${p.ky}` },
    { key: 'thoiGian', header: 'Thời gian', render: (p) => `${formatDate(p.tuNgay)} – ${formatDate(p.denNgay)}` },
    { key: 'trangThai', header: 'Trạng thái', render: (p) => <StatusBadge tone={p.trangThai === 'DA_CHOT' ? 'dat' : 'tin'}>{label(p.trangThai)}</StatusBadge> },
    { key: 'giaTri', header: 'Giá trị kỳ này', numeric: true, render: (p) => money(p.giaTriKyNay) },
    { key: 'deNghi', header: 'Đề nghị thanh toán', numeric: true, render: (p) => money(p.giaTriDeNghi) },
    {
      key: 'xem',
      header: 'Xem',
      render: (p) => (
        <Button variant="chu" small onClick={() => setOpenId(p.id)} aria-label={`Xem kỳ ${p.ky}`}>
          Xem
        </Button>
      ),
    },
  ];
  return (
    <>
      <Card title="Kỳ thanh toán của hợp đồng">
        <GatedSection<SubPeriodRow[]> path={`/hop-dong/${contractId}/thau-phu/thanh-toan`}>
          {(rows) => (
            <>
              <p className="ui-chu-phu">Chỉ hiện các kỳ đã được duyệt. Kỳ đang lập, đang chờ duyệt chưa hiện ở đây.</p>
              <PriceNote hidden={rows.some((p) => p.daCheDonGia)} />
              <DataTable caption="Kỳ thanh toán của hợp đồng" columns={columns} rows={rows} rowKey={(p) => p.id} empty={{ title: 'Chưa có kỳ thanh toán nào được duyệt.' }} />
            </>
          )}
        </GatedSection>
      </Card>
      {openId && <PeriodDetail key={openId} id={openId} />}
    </>
  );
}

function SuppliedTab({ contractId }: { contractId: string }) {
  const columns: Column<SuppliedView['phieu'][number]>[] = [
    { key: 'so', header: 'Số phiếu xuất', render: (v) => v.soPhieu },
    { key: 'ngay', header: 'Ngày', render: (v) => formatDate(v.ngay) },
    { key: 'vatTu', header: 'Vật tư', wide: true, render: (v) => v.vatTu.map((m) => `${m.ten ?? m.ma ?? 'Vật tư'}: ${formatQuantity(m.soLuong)} ${m.donVi ?? ''}`.trim()).join('; ') },
    { key: 'hoan', header: 'Hoàn lại', render: (v) => (v.coHoanLai ? 'Có hoàn lại kho' : '—') },
    { key: 'giaTri', header: 'Giá trị khấu trừ', numeric: true, render: (v) => money(v.giaTriCapHo) },
    { key: 'ky', header: 'Khấu trừ ở kỳ', render: (v) => (v.kyKhauTru ? `Kỳ ${v.kyKhauTru.ky} (${label(v.kyKhauTru.trangThai)})` : 'Chưa có kỳ đã duyệt') },
  ];
  return (
    <Card title="Vật tư cấp hộ cho hợp đồng">
      <GatedSection<SuppliedView> path={`/hop-dong/${contractId}/thau-phu/cap-ho`}>
        {(view) => (
          <>
            <p className="ui-chu-phu">Vật tư bên giao thầu xuất kho cấp cho hợp đồng này; giá trị được khấu trừ vào kỳ thanh toán.</p>
            <PriceNote hidden={view.daCheDonGia} />
            <DataTable caption="Vật tư cấp hộ" columns={columns} rows={view.phieu} rowKey={(v) => v.soPhieu} empty={{ title: 'Chưa có vật tư cấp hộ nào cho hợp đồng này.' }} />
            {view.tong && (
              <p>
                Tổng giá trị cấp hộ: <strong>{formatMoney(view.tong.giaTriCapHo)}</strong> · Đã khấu trừ ở các kỳ đã duyệt: <strong>{formatMoney(view.tong.daKhauTru)}</strong>
              </p>
            )}
          </>
        )}
      </GatedSection>
    </Card>
  );
}

export function ExternalContractPage({ id, tab, me }: { id: string; tab: string; me: Me | null }) {
  return (
    <GatedSection<ContractRow> path={`/hop-dong/${id}`}>
      {(c) => {
        const tabs = contractTabsFor(externalRolesOf(me, c.projectId));
        const active: ExternalContractTab = tabs.find((t) => t === tab) ?? 'thong-tin';
        return (
          <section>
            <PageHeader title={`Hợp đồng ${c.number}`} status={<StatusBadge tone="tin">{label(c.direction)}</StatusBadge>}>
              <p className="ui-chu-phu">
                <a href={href(`du-an/${c.projectId}`)}>← Về trang dự án</a>
              </p>
            </PageHeader>
            {tabs.length > 1 && <Tabs label="Các phần của hợp đồng" active={active} items={tabs.map((t) => ({ id: t, label: EXTERNAL_CONTRACT_TAB_LABELS[t], href: href(`hop-dong/${c.id}/${t}`) }))} />}
            {active === 'thong-tin' && (
              <>
                <Card title="Thông tin hợp đồng">
                  <dl className="ui-thong-tin">
                    <dt>Số hợp đồng</dt>
                    <dd>{c.number}</dd>
                    {c.title && (
                      <>
                        <dt>Tên hợp đồng</dt>
                        <dd>{c.title}</dd>
                      </>
                    )}
                    <dt>Ngày ký</dt>
                    <dd>{formatDate(c.signedDate)}</dd>
                    <dt>Bên giao thầu</dt>
                    <dd>{c.partyA?.name ?? '—'}</dd>
                    <dt>Bên nhận thầu</dt>
                    <dd>{c.partyB?.name ?? '—'}</dd>
                  </dl>
                </Card>
                <BoqCard contractId={c.id} />
                <ContractFiles contractId={c.id} roles={externalRolesOf(me, c.projectId)} />
              </>
            )}
            {active === 'thanh-toan' && <PaymentsTab contractId={c.id} />}
            {active === 'cap-ho' && <SuppliedTab contractId={c.id} />}
          </section>
        );
      }}
    </GatedSection>
  );
}

// M8-8 (ghi chú M8-4): tệp của hợp đồng — máy chủ mở cho chủ đầu tư (hợp đồng nhận thầu) và thầu phụ (hợp đồng của chính mình);
// tư vấn giám sát không được lấy tệp hợp đồng nên không gọi, không hiện khối này. Chỉ tải về, không đính kèm.
const CONTRACT_FILE_ROLES = ['CHU_DAU_TU', 'THAU_PHU'];

function ContractFiles({ contractId, roles }: { contractId: string; roles: string[] }) {
  if (!roles.some((r) => CONTRACT_FILE_ROLES.includes(r))) return null;
  return (
    <Card title="Tệp của hợp đồng">
      <GatedSection<{ id: string; fileName: string; createdAt: string }[]> path={`/tep?doiTuong=Contract&doiTuongId=${contractId}`}>
        {(files) =>
          files.length === 0 ? (
            <p className="ui-chu-phu">Chưa có tệp nào.</p>
          ) : (
            <ul className="ui-ds-gon" aria-label="Tệp của hợp đồng">
              {files.map((f) => (
                <li key={f.id}>
                  <DownloadButton id={f.id} fileName={f.fileName} /> <span className="ui-chu-phu ui-chu-nho">{formatDate(f.createdAt)}</span>
                </li>
              ))}
            </ul>
          )
        }
      </GatedSection>
    </Card>
  );
}

function DownloadButton({ id, fileName }: { id: string; fileName: string }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button variant="chu" small onClick={() => void downloadFile(`/tep/${id}`, fileName).then(() => setError(null)).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được tệp.'))}>
        {fileName}
      </Button>
      {error && (
        <span className="ui-chu-loi" role="alert">
          {' '}
          {error}
        </span>
      )}
    </>
  );
}

// ------------------------------------------------------------ Trang tài khoản: tự đổi mật khẩu (mọi người dùng)

export function AccountPage({ me }: { me: (Me & { hoTen?: string; tenDangNhap?: string }) | null }) {
  const empty = { matKhauCu: '', matKhauMoi: '', nhapLai: '' };
  const [form, setForm] = useState(empty);
  const [done, setDone] = useState(false);
  const set = (patch: Partial<typeof empty>) => {
    setDone(false);
    setForm({ ...form, ...patch });
  };
  return (
    <section>
      <PageHeader title="Tài khoản của tôi" />
      <Card title="Thông tin">
        <dl className="ui-thong-tin">
          <dt>Họ tên</dt>
          <dd>{me?.hoTen ?? '—'}</dd>
          <dt>Tên đăng nhập</dt>
          <dd>{me?.tenDangNhap ?? '—'}</dd>
        </dl>
      </Card>
      {/* M22-3 (docs/55 mục 6.6): bật/tắt nhận bản tin sáng — chỉ người trong công ty được nhận. */}
      {me && !me.taiKhoanNgoai && <MorningBriefToggle />}
      {/* M30-12 (docs/63 mục 6.7): đường dẫn lịch ra Google/Outlook — chỉ người trong công ty. */}
      {me && !me.taiKhoanNgoai && <CalendarFeedCard />}
      <Card title="Đổi mật khẩu">
        <form onSubmit={(e) => e.preventDefault()}>
          <div className="ui-luoi-o">
            <TextInput label="Mật khẩu đang dùng" type="password" required autoComplete="current-password" value={form.matKhauCu} onChange={(e) => set({ matKhauCu: e.target.value })} />
            <TextInput label="Mật khẩu mới" type="password" required autoComplete="new-password" value={form.matKhauMoi} onChange={(e) => set({ matKhauMoi: e.target.value })} hint="Tối thiểu 8 ký tự." />
            <TextInput label="Nhập lại mật khẩu mới" type="password" required autoComplete="new-password" value={form.nhapLai} onChange={(e) => set({ nhapLai: e.target.value })} />
          </div>
          <FormActions>
            <ActionButton
              action={async () => {
                const problem = passwordProblem(form);
                if (problem) throw new Error(problem);
                await api.post('/toi/doi-mat-khau', { matKhauCu: form.matKhauCu, matKhauMoi: form.matKhauMoi });
              }}
              onDone={() => {
                setForm(empty);
                setDone(true);
              }}
            >
              Đổi mật khẩu
            </ActionButton>
          </FormActions>
        </form>
        {done && <Notice tone="dat">Đã đổi mật khẩu. Lần đăng nhập sau hãy dùng mật khẩu mới.</Notice>}
        <p className="ui-chu-phu">Phiên đang mở ở máy khác vẫn dùng được đến khi hết hạn. Nếu nghi lộ mật khẩu, hãy báo quản trị khóa tài khoản.</p>
      </Card>
      {/* VC-4b (docs/74): bảo mật tài khoản — cài, tắt xác thực hai lớp, tạo lại mã khôi phục (mọi người dùng, kể cả tài khoản ngoài). */}
      <TwoFactorAccountCard />
      {me && canDo(me, 'LIEN_LAC_DUNG', 'BAT_KY') ? <ChatNotifications /> : null}
    </section>
  );
}
