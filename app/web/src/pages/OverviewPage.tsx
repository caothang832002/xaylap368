// TQ-1 (docs/46, mục "Tổng quan lãnh đạo"): một màn hình cho ban giám đốc — giá trị hợp đồng phần 368, đã nghiệm thu, đã xuất hóa
// đơn, đã thu, công nợ quá hạn, tạm ứng chưa thu hồi, bảo lãnh sắp hết hạn, cảnh báo vượt định mức, nhật ký chưa xác nhận; theo
// toàn công ty và từng dự án. Bấm vào số nào của một dự án thì ra danh sách gốc của số đó.
// M11-7 (docs/47 mục 10; TC-PL-018, PL-27): thêm phát sinh chờ chấp thuận, gia hạn chờ chấp thuận, mốc hợp đồng quá hạn. Phát sinh chờ
// chấp thuận là số ĐỀ NGHỊ, chưa được thanh toán; phần mềm không dự đoán kết quả, không tính phạt chậm tiến độ.
// M12-7d (docs/48 mục 10): bảng "Tiến độ và chi phí theo từng dự án" — % tiến độ thực tế, kế hoạch, chênh lệch (bản tiến độ đang dùng) và %
// thực hiện chi phí (chỉ người được xem chi phí); không có dòng toàn công ty vì tỷ lệ của các dự án không cộng được.
// Giao diện KHÔNG tự tính: mọi số, kể cả số toàn công ty, là số máy chủ trả về. Số người xem không được xem hiện "không được xem".
// M21-11b (docs/54 mục 6.4): phần sản lượng tháng / kế hoạch, lãi gộp lũy kế và khối sản lượng công ty năm (OverviewOutput.tsx).
// M18-2b (docs/51 mục M18.6): ô "Chỉ tiêu kỳ này" theo dự án (tổng điểm bộ chỉ tiêu có kỳ chứa hôm nay; chỉ người có quyền chỉ tiêu thấy).
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { Banknote, BookOpenCheck, CalendarClock, ClipboardCheck, FilePlus2, FileText, Flag, HandCoins, ReceiptText, Scale, ShieldAlert, TriangleAlert, Wallet } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { Status, useLoad } from '../components/common';
import { Card, Collapsible, DataTable, HealthStrip, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, toBigIntValue, type Column } from '../components/ui';
import { formatDate, formatMoney, formatRateBp } from '../format';
import { hiddenNote, needsAttention, openingProjectCount, scopedTotals, sourcePath, totalScope, type Overview, type OverviewKey, type OverviewProject } from '../overview/model';
import { type DiaryWindow, type OverviewSupplement } from '../overview/supplement-view';
import { completedMonthCashTrend, OverviewHeadline } from '../overview/OverviewHeadline';
import { OVERVIEW_TABS, type OverviewTab } from '../overview/tabs';
import { href } from '../router';
import { EMPTY_UNIT_FILTER, unitFilterParams, type UnitFilter } from '../org/model';
import { overdueReceivablesHref, overviewFilterQuery, overviewHref, readOverviewFilters, readOverviewTable, syncOverviewFilters, type OverviewTable } from '../overview/filter-url';
import { RegionFilter } from '../org/RegionFilter';
import { FieldPhotoBrowser } from './FieldPhotoPage';
import { KpiCurrentPanel } from './KpiEditors';
import { OverviewDashboardV2 } from './OverviewDashboardV2';
import { OverviewOutputPanel } from './OverviewOutput';
import { ConstructionSupplement, MaterialsPanel, MoneySupplement } from './OverviewSupplement';

const HIDDEN = <span className="ui-chu-phu">không được xem</span>;
const dong = (value: string) => `${formatMoney(value)} đ`;

/** Một số của một dự án: là đường dẫn tới danh sách gốc; số bị che thì không có đường dẫn. */
function Cell({ p, k, strong }: { p: OverviewProject; k: OverviewKey; strong?: boolean }) {
  const value = p[k];
  if (value === null) return HIDDEN;
  const text = typeof value === 'number' ? String(value) : formatMoney(value);
  if (value === 0 || value === '0') return <>{text}</>;
  return <a href={href(sourcePath(k, p.duAnId))}>{strong ? <strong>{text}</strong> : text}</a>;
}

export function OverviewPage({ tab = 'tien' }: { tab?: OverviewTab }) {
  const [days, setDays] = useState<DiaryWindow>(7);
  // Issue #52 X16: bộ lọc đọc từ địa chỉ trang khi mở, ghi lại lên địa chỉ khi đổi (overview/filter-url.ts).
  const [phase, setPhase] = useState(() => readOverviewFilters(typeof window === 'undefined' ? '' : window.location.hash).phase);
  const catalog = useLoad(
    () => api.get<{ danhMuc?: { giaiDoan?: { ma: string; ten: string }[] } } | null>('/cau-hinh-khoi-tao-du-an').catch(() => null),
    [],
  );
  // M32-4 (docs/67 mục 6.6): bộ lọc Khu vực, Đội cho bảng tổng quan (máy chủ chỉ thu hẹp trong phạm vi người xem).
  const [unitFilter, setUnitFilter] = useState<UnitFilter>(() => (typeof window === 'undefined' ? EMPTY_UNIT_FILTER : readOverviewFilters(window.location.hash).unit));
  // GD-25c: bảng mở sẵn theo địa chỉ (`?bang=phai-thu-qua-han`), theo Quay lại / Tiến tới.
  const [table, setTable] = useState<OverviewTable | null>(() => (typeof window === 'undefined' ? null : readOverviewTable(window.location.hash)));
  useEffect(() => syncOverviewFilters({ phase, unit: unitFilter }), [phase, unitFilter, tab]);
  useEffect(() => {
    // Quay lại / Tiến tới tới một địa chỉ có bộ lọc khác: theo bộ lọc của địa chỉ đó.
    const onHash = () => {
      setTable(readOverviewTable(window.location.hash));
      if (!window.location.hash.includes('?')) return;
      const f = readOverviewFilters(window.location.hash);
      setPhase(f.phase);
      setUnitFilter((cur) => (cur.khuVucId === f.unit.khuVucId && cur.doiId === f.unit.doiId ? cur : f.unit));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const overviewQuery = new URLSearchParams([...(phase ? [['giaiDoan', phase]] : []), ...unitFilterParams(unitFilter)]).toString();
  const overview = useLoad(() => api.get<Overview>(`/tong-quan${overviewQuery ? `?${overviewQuery}` : ''}`), [overviewQuery]);
  const needsSupplement = tab === 'tien' || tab === 'thi-cong';
  // Issue #52 mục 02: số bổ sung dùng cùng Giai đoạn, Khu vực, Đội với bảng tổng quan (khóa tải gồm cả bộ lọc).
  const supplementQuery = new URLSearchParams([['soNgay', String(days)], ...(phase ? [['giaiDoan', phase]] : []), ...unitFilterParams(unitFilter)]).toString();
  const supplement = useLoad(
    () => (needsSupplement ? api.get<OverviewSupplement>(`/tong-quan/bo-sung?${supplementQuery}`) : Promise.resolve(null)),
    [needsSupplement, supplementQuery],
  );
  const phases = catalog.data?.danhMuc?.giaiDoan ?? [];
  return (
    <section>
      <PageHeader title="Tổng quan" />
      {phases.length > 0 && (
        <SelectInput label="Giai đoạn" value={phase} onChange={(e) => setPhase(e.target.value)}>
          <option value="">Tất cả</option>
          {phases.map((item) => <option key={item.ma} value={item.ma}>{item.ten}</option>)}
        </SelectInput>
      )}
      <RegionFilter row value={unitFilter} onChange={setUnitFilter} />
      <Tabs label="Các phần của tổng quan" active={tab} items={OVERVIEW_TABS.map(([id, label]) => ({ id, label, href: overviewHref(id, { phase, unit: unitFilter }) }))} />
      {tab === 'anh' && <FieldPhotoBrowser />}
      {tab === 'vat-tu' && <MaterialsPanel phase={phase} />}
      {tab === 'tien' && (
        <Status state={overview}>{(o) => (
          <>
            {/* GD-15 (docs/60 mục 15.9): dải đèn sức khỏe — số dự án đỏ, vàng, xanh do máy chủ đếm; bấm ra danh sách dự án đã lọc.
                Issue #52 X16: đường dẫn mang theo Giai đoạn, Khu vực, Đội đang chọn để danh sách khớp số trên đèn. */}
            {table && <ReceivablesByProject o={o} table={table} resetHref={overviewHref('tien', { phase, unit: unitFilter })} />}
            <HealthStrip counts={o.demDen} linkOf={(mau) => href(`du-an/den/${mau}${overviewFilterQuery({ phase, unit: unitFilter })}`)} />
            {/* GD-9 (docs/60 mục 15.6): đầu trang là bốn chỉ số chính và các biểu đồ; bảng số đầy đủ gập lại bên dưới. */}
            <OverviewHeadline
              totals={o.tong}
              projectCount={o.duAn.length}
              today={o.ngay}
              cash={supplement.data?.dongTien?.thucTe}
              singleProjectLink={o.duAn.length === 1 ? (key) => sourcePath(key, o.duAn[0]!.duAnId) : undefined}
              openingProjects={openingProjectCount(o.duAn)}
              overdueHref={overdueReceivablesHref({ phase, unit: unitFilter })}
            />
            <OverviewDashboardV2
              overview={o}
              supplement={supplement.data}
              supplementLoading={supplement.loading}
              phases={phases}
              activePhase={phase}
              onSelectPhase={setPhase}
              filters={{ phase, unit: unitFilter }}
            />
            <Collapsible title="Toàn bộ chỉ số và bảng số liệu theo từng dự án">
              <OverviewView o={o} supplement={supplement.data} overdueHref={overdueReceivablesHref({ phase, unit: unitFilter })} />
              <OverviewOutputPanel phase={phase} />
              <Status state={supplement}>{(extra) => (extra ? <MoneySupplement data={extra} /> : null)}</Status>
            </Collapsible>
          </>
        )}</Status>
      )}
      {tab === 'thi-cong' && (
        <Status state={overview}>{(o) => (
          <Status state={supplement}>{(extra) => (extra ? <ConstructionSupplement projects={o.duAn} data={extra} days={days} onDays={setDays} /> : null)}</Status>
        )}</Status>
      )}
    </section>
  );
}

/**
 * Bảng công nợ phải thu theo dự án mở sẵn ở đầu Tổng quan (góp ý GY-0004). Hai loại:
 * - `phai-thu-qua-han` (GD-25c, 18/12/2026): đích của ô "Phải thu đã quá hạn" toàn công ty;
 * - `phai-thu` (mở lại 19/12/2026): đích của "Xem theo dự án" ở khối "Công nợ phải thu theo chủ đầu tư" (trước đây ra danh sách dự án).
 * Chỉ các dự án máy chủ trả số của loại đó lớn hơn 0, số lớn xếp trước; số lấy nguyên từ máy chủ (không cộng, không tính lại); bấm số
 * ra sổ công nợ của dự án. Dự án người xem không được xem số này thì không có dòng, ghi số dự án bị thiếu.
 * Bảng nằm trên các khối khác nên mở ra thì cuộn tới bảng: bấm ô ở giữa hoặc cuối trang mà không cuộn thì trông như không có gì xảy ra.
 */
const RECEIVABLE_TABLES: Record<OverviewTable, { by: 'phaiThuQuaHan368' | 'conPhaiThu368'; title: string; lead: string; caption: string; empty: string }> = {
  'phai-thu-qua-han': {
    by: 'phaiThuQuaHan368',
    title: 'Công nợ phải thu quá hạn theo dự án (đồng)',
    lead: 'Theo hạn thanh toán của từng kỳ, phần của 368. Bấm tên dự án hoặc số tiền để mở sổ công nợ của dự án.',
    caption: 'Phải thu quá hạn theo dự án',
    empty: 'Không có dự án nào có phải thu quá hạn.',
  },
  'phai-thu': {
    by: 'conPhaiThu368',
    title: 'Công nợ phải thu theo dự án (đồng)',
    lead: 'Phần của 368. Bấm tên dự án hoặc số tiền để mở sổ công nợ của dự án.',
    caption: 'Còn phải thu theo dự án',
    empty: 'Không có dự án nào còn phải thu.',
  },
};

function ReceivablesByProject({ o, table, resetHref }: { o: Overview; table: OverviewTable; resetHref: string }) {
  const { by, title, lead, caption, empty } = RECEIVABLE_TABLES[table];
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const show = () => box.current?.scrollIntoView?.({ block: 'start' });
    show();
    // Bảng đang mở mà bấm lại đúng ô đó thì địa chỉ không đổi (không có hashchange): vẫn cuộn về bảng.
    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest('a') : null;
      if (link && link.getAttribute('href') === window.location.hash) show();
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [table]);
  const rows = o.duAn
    .filter((p) => p[by] !== null && toBigIntValue(p[by]) > 0n)
    .sort((a, b) => {
      const x = toBigIntValue(a[by]);
      const y = toBigIntValue(b[by]);
      return x === y ? a.ma.localeCompare(b.ma, 'vi') : x > y ? -1 : 1;
    });
  const hidden = o.duAn.filter((p) => p[by] === null).length;
  const columns: Column<OverviewProject>[] = [
    // GY-0004: từ bảng công nợ, bấm tên dự án cũng ra sổ công nợ (không ra trang thông tin chung của dự án).
    { key: 'du-an', header: 'Dự án', wide: true, render: (p) => <ProjectName p={p} to={sourcePath(by, p.duAnId)} /> },
    { key: 'con-thu', header: 'Còn phải thu', numeric: true, render: (p) => <Cell p={p} k="conPhaiThu368" strong={by === 'conPhaiThu368'} /> },
    { key: 'qua-han', header: 'Phải thu quá hạn', numeric: true, render: (p) => <Cell p={p} k="phaiThuQuaHan368" strong={by === 'phaiThuQuaHan368'} /> },
  ];
  return (
    <div ref={box} className="tq-bang-mo-san">
      <Card title={title} actions={<a href={resetHref}>Xem toàn bộ Tổng quan</a>}>
        <p className="ui-chu-phu">{lead}</p>
        {hidden > 0 && <p className="ui-chu-phu">Chưa gồm {hidden} dự án bạn không được xem số này.</p>}
        <DataTable
          caption={caption}
          columns={columns}
          rows={rows}
          rowKey={(p) => p.duAnId}
          empty={{ title: empty, hint: 'Bảng chỉ gồm các dự án bạn được xem số công nợ.' }}
        />
      </Card>
    </div>
  );
}

function OverviewView({ o, supplement, overdueHref }: { o: Overview; supplement?: OverviewSupplement | null; overdueHref?: string }) {
  const t = o.tong;
  // Issue #52 ca X01: số bị ẩn ở MỌI dự án (người xem không có quyền ở dự án nào) hiện "không được xem", không hiện 0 đ;
  // thiếu quyền ở một phần dự án thì giữ ghi chú "chưa gồm N dự án bạn không được xem số này".
  const v = scopedTotals(t, o.duAn.length);
  const allHidden = (key: OverviewKey) => totalScope(t, key, o.duAn.length).kind === 'AN_HET';
  const moneyKpi = (key: OverviewKey): ReactNode => {
    const value = v[key];
    return value === null ? HIDDEN : dong(String(value));
  };
  const note = (key: OverviewKey, fallback?: ReactNode) => (allHidden(key) ? undefined : (hiddenNote(t, key) ?? fallback));
  const singleProject = o.duAn.length === 1 ? o.duAn[0]!.duAnId : null;
  // Issue #52 mục 05: cùng kỳ với thẻ đầu trang — so hai tháng đã trọn, bỏ tháng đang chạy dở.
  const cashInTrend = completedMonthCashTrend(supplement?.dongTien?.thucTe, o.ngay);
  const money: Column<OverviewProject>[] = [
    { key: 'du-an', header: 'Dự án', wide: true, render: (p) => <ProjectName p={p} /> },
    { key: 'gia-tri', header: 'Giá trị hợp đồng phần 368', numeric: true, render: (p) => <Cell p={p} k="giaTriHopDong368" /> },
    { key: 'nghiem-thu', header: 'Đã nghiệm thu', numeric: true, render: (p) => <Cell p={p} k="daNghiemThu368" /> },
    { key: 'hoa-don', header: 'Đã xuất hóa đơn', numeric: true, render: (p) => <Cell p={p} k="daXuatHoaDon368" /> },
    { key: 'da-thu', header: 'Đã thu', numeric: true, render: (p) => <Cell p={p} k="daThu368" /> },
    { key: 'con-thu', header: 'Còn phải thu', numeric: true, render: (p) => <Cell p={p} k="conPhaiThu368" /> },
    { key: 'qua-han', header: 'Phải thu quá hạn', numeric: true, render: (p) => <Cell p={p} k="phaiThuQuaHan368" strong /> },
    { key: 'tra-qua-han', header: 'Phải trả thầu phụ quá hạn', numeric: true, render: (p) => <Cell p={p} k="phaiTraQuaHan" strong /> },
    { key: 'tam-ung-nhan', header: 'Tạm ứng đã nhận chưa thu hồi', numeric: true, render: (p) => <Cell p={p} k="tamUngNhanChuaThuHoi368" /> },
    { key: 'tam-ung-giao', header: 'Tạm ứng cho thầu phụ chưa thu hồi', numeric: true, render: (p) => <Cell p={p} k="tamUngGiaoChuaThuHoi" /> },
  ];
  const watch: Column<OverviewProject>[] = [
    { key: 'du-an', header: 'Dự án', wide: true, render: (p) => <ProjectName p={p} /> },
    { key: 'bl-sap', header: 'Bảo lãnh sắp hết hạn', numeric: true, render: (p) => <Cell p={p} k="baoLanhSapHetHan" /> },
    { key: 'bl-qua', header: 'Bảo lãnh đã quá hạn', numeric: true, render: (p) => <Cell p={p} k="baoLanhQuaHan" strong /> },
    { key: 'dm-canh-bao', header: 'Vượt định mức — cảnh báo', numeric: true, render: (p) => <Cell p={p} k="vuotDinhMucCanhBao" /> },
    { key: 'dm-can-duyet', header: 'Vượt định mức — cần duyệt', numeric: true, render: (p) => <Cell p={p} k="vuotDinhMucCanDuyet" strong /> },
    { key: 'nk-cho', header: 'Nhật ký chờ xác nhận', numeric: true, render: (p) => <Cell p={p} k="nhatKyChoXacNhan" /> },
    { key: 'nk-qua', header: 'Nhật ký quá hạn xác nhận', numeric: true, render: (p) => <Cell p={p} k="nhatKyQuaHanXacNhan" strong /> },
    { key: 'ps-cho', header: 'Phát sinh chờ chấp thuận (đồng)', numeric: true, render: (p) => <Cell p={p} k="phatSinhChoChapThuan" /> },
    { key: 'gh-cho', header: 'Gia hạn chờ chấp thuận', numeric: true, render: (p) => <Cell p={p} k="giaHanChoChapThuan" /> },
    { key: 'moc-qua', header: 'Mốc hợp đồng quá hạn', numeric: true, render: (p) => <Cell p={p} k="mocQuaHan" strong /> },
  ];
  const progress: Column<OverviewProject>[] = [
    { key: 'du-an', header: 'Dự án', wide: true, render: (p) => <ProjectName p={p} /> },
    { key: 'td-thuc-te', header: 'Tiến độ thực tế', numeric: true, render: (p) => (p.tienDoThucTePhanVan == null ? <span className="ui-chu-phu">chưa có tiến độ</span> : <a href={href(`du-an/${p.duAnId}/tien-do`)}>{formatRateBp(p.tienDoThucTePhanVan)}</a>) },
    { key: 'td-ke-hoach', header: 'Tiến độ kế hoạch', numeric: true, render: (p) => formatRateBp(p.tienDoKeHoachPhanVan) },
    { key: 'td-chenh', header: 'Chênh lệch', numeric: true, render: (p) => (p.tienDoChenhLechPhanVan == null ? '—' : p.tienDoChenhLechPhanVan < 0 ? <strong>−{formatRateBp(-p.tienDoChenhLechPhanVan)}</strong> : `+${formatRateBp(p.tienDoChenhLechPhanVan)}`) },
    { key: 'td-cham', header: 'Việc chậm', numeric: true, render: (p) => (p.tienDoSoViecCham == null ? '—' : p.tienDoSoViecCham) },
    {
      key: 'chi-phi', header: 'Chi phí thực hiện so với dự toán', numeric: true, render: (p) => (p.chiPhiThucHienPhanVan == null ? <span className="ui-chu-phu">không có số</span> : (
        <>
          <a href={href(`du-an/${p.duAnId}/chi-phi`)}>{formatRateBp(p.chiPhiThucHienPhanVan)}</a>
          {p.chiPhiMuc && <> <StatusBadge tone={p.chiPhiMuc === 'DO' ? 'loi' : 'cho'}>{p.chiPhiMuc === 'DO' ? 'Vượt' : 'Sắp vượt'}</StatusBadge></>}
        </>
      )),
    },
  ];
  return (
    <>
      <p className="ui-chu-phu">
        Số liệu tại ngày {formatDate(o.ngay)}, gồm {o.duAn.length} dự án bạn được xem. Tiền tính bằng đồng.
      </p>
      <Card title="Toàn công ty">
        <KpiRow>
          <Kpi label="Giá trị hợp đồng phần 368" value={moneyKpi('giaTriHopDong368')} tone="tin" note="hợp đồng nhận thầu, theo phiên bản đang hiệu lực" icon={<FileText />} href={href(singleProject ? sourcePath('giaTriHopDong368', singleProject) : 'du-an')} />
          <Kpi label="Đã nghiệm thu" value={moneyKpi('daNghiemThu368')} note={note('daNghiemThu368', 'biên bản đã ký')} icon={<ClipboardCheck />} href={href(singleProject ? sourcePath('daNghiemThu368', singleProject) : 'du-an')} />
          <Kpi label="Đã xuất hóa đơn" value={moneyKpi('daXuatHoaDon368')} note={note('daXuatHoaDon368', 'hóa đơn còn hiệu lực, gồm thuế')} icon={<ReceiptText />} href={href(singleProject ? sourcePath('daXuatHoaDon368', singleProject) : 'du-an')} />
          <Kpi label="Đã thu" value={moneyKpi('daThu368')} tone="dat" trend={cashInTrend} note={note('daThu368', allHidden('conPhaiThu368') ? undefined : `còn phải thu ${dong(t.conPhaiThu368)}`)} icon={<Banknote />} href={href(singleProject ? sourcePath('daThu368', singleProject) : 'du-an')} />
          <Kpi label="Phải thu đã quá hạn" value={moneyKpi('phaiThuQuaHan368')} tone={v.phaiThuQuaHan368 === null ? 'nhap' : v.phaiThuQuaHan368 === '0' ? 'dat' : 'loi'} note={note('phaiThuQuaHan368', 'theo hạn thanh toán của từng kỳ')} icon={<TriangleAlert />} href={singleProject ? href(sourcePath('phaiThuQuaHan368', singleProject)) : (overdueHref ?? overdueReceivablesHref())} />
          <Kpi label="Phải trả thầu phụ đã quá hạn" value={moneyKpi('phaiTraQuaHan')} tone={v.phaiTraQuaHan === null ? 'nhap' : v.phaiTraQuaHan === '0' ? 'dat' : 'cho'} note={note('phaiTraQuaHan', allHidden('conPhaiTra') ? undefined : `còn phải trả ${dong(t.conPhaiTra)}`)} icon={<HandCoins />} href={href(singleProject ? sourcePath('phaiTraQuaHan', singleProject) : 'nhac-han')} />
          <Kpi label="Tạm ứng đã nhận chưa thu hồi" value={moneyKpi('tamUngNhanChuaThuHoi368')} tone="nhap" note="chủ đầu tư còn trừ dần vào các kỳ thanh toán" icon={<Wallet />} href={href(singleProject ? sourcePath('tamUngNhanChuaThuHoi368', singleProject) : 'du-an')} />
          <Kpi label="Tạm ứng cho thầu phụ chưa thu hồi" value={moneyKpi('tamUngGiaoChuaThuHoi')} tone="nhap" note={note('tamUngGiaoChuaThuHoi')} icon={<Wallet />} href={href(singleProject ? sourcePath('tamUngGiaoChuaThuHoi', singleProject) : 'du-an')} />
          <Kpi
            label="Bảo lãnh sắp hết hạn"
            value={t.baoLanhSapHetHan}
            tone={t.baoLanhQuaHan > 0 ? 'loi' : t.baoLanhSapHetHan > 0 ? 'cho' : 'dat'}
            note={
              <>
                trong {Math.max(...o.mocNhacBaoLanhNgay, 0)} ngày tới · đã quá hạn: {t.baoLanhQuaHan} · <a href={href('bao-lanh')}>mở sổ bảo lãnh</a>
              </>
            }
            icon={<ShieldAlert />}
          />
          <Kpi label="Xuất vật tư vượt định mức" value={allHidden('vuotDinhMucCanDuyet') ? HIDDEN : t.vuotDinhMucCanhBao + t.vuotDinhMucCanDuyet} tone={allHidden('vuotDinhMucCanDuyet') ? 'nhap' : t.vuotDinhMucCanDuyet > 0 ? 'loi' : t.vuotDinhMucCanhBao > 0 ? 'cho' : 'dat'} note={note('vuotDinhMucCanDuyet', `trong đó ${t.vuotDinhMucCanDuyet} vượt ngưỡng cần duyệt`)} icon={<Scale />} href={href(singleProject ? sourcePath('vuotDinhMucCanDuyet', singleProject) : 'tong-quan/vat-tu')} />
          <Kpi label="Phát sinh chờ chấp thuận" value={moneyKpi('phatSinhChoChapThuan')} tone={t.soPhatSinhChoChapThuan > 0 ? 'cho' : 'dat'} note={`${t.soPhatSinhChoChapThuan} thay đổi đã trình, chưa có quyết định · giá trị đề nghị, chưa được thanh toán`} icon={<FilePlus2 />} href={href(singleProject ? sourcePath('phatSinhChoChapThuan', singleProject) : 'du-an')} />
          <Kpi label="Gia hạn chờ chấp thuận" value={t.giaHanChoChapThuan} tone={t.giaHanChoChapThuan > 0 ? 'cho' : 'dat'} note={`tổng ${t.soNgayGiaHanChoChapThuan} ngày đề nghị · chưa chấp thuận thì ngày mốc chưa đổi`} icon={<CalendarClock />} href={href(singleProject ? sourcePath('giaHanChoChapThuan', singleProject) : 'du-an')} />
          <Kpi
            label="Mốc hợp đồng quá hạn"
            value={t.mocQuaHan}
            tone={t.mocQuaHan > 0 ? 'loi' : 'dat'}
            note={
              <>
                chưa đạt, đã qua ngày hiện hành · <a href={href('nhac-han')}>mở trung tâm nhắc hạn</a>
              </>
            }
            icon={<Flag />}
          />
          <Kpi label="Nhật ký chưa xác nhận" value={t.nhatKyChoXacNhan} tone={t.nhatKyQuaHanXacNhan > 0 ? 'cho' : 'dat'} note={`trong đó ${t.nhatKyQuaHanXacNhan} đã gửi quá ${o.nhatKyChoXacNhanNgay} ngày`} icon={<BookOpenCheck />} href={href(singleProject ? sourcePath('nhatKyChoXacNhan', singleProject) : 'tong-quan/thi-cong')} />
        </KpiRow>
      </Card>

      <Card title="Tiền theo từng dự án (đồng)">
        <DataTable caption="Tiền theo từng dự án" columns={money} rows={o.duAn} rowKey={(p) => p.duAnId} rowTone={(p) => (needsAttention(p) ? 'cho' : undefined)} empty={{ title: 'Bạn chưa được giao dự án nào.', hint: 'Tổng quan chỉ gồm các dự án bạn được xem.' }} />
        <p className="ui-chu-phu ui-chu-nho">Bấm vào một số để mở danh sách gốc của số đó trong dự án. Dòng tô màu là dự án có việc cần chú ý.</p>
      </Card>

      {o.duAn.length > 0 && (
        <Card title="Việc cần theo dõi theo từng dự án">
          <DataTable caption="Việc cần theo dõi theo từng dự án" columns={watch} rows={o.duAn} rowKey={(p) => p.duAnId} rowTone={(p) => (needsAttention(p) ? 'cho' : undefined)} />
        </Card>
      )}

      {o.duAn.length > 0 && (
        <Card title="Tiến độ và chi phí theo từng dự án">
          <DataTable caption="Tiến độ và chi phí theo từng dự án" columns={progress} rows={o.duAn} rowKey={(p) => p.duAnId} rowTone={(p) => (p.chiPhiMuc === 'DO' ? 'loi' : p.chiPhiMuc === 'VANG' ? 'cho' : undefined)} />
          <p className="ui-chu-phu ui-chu-nho">Tiến độ theo bản tiến độ đang dùng của dự án. Chi phí thực hiện = chi phí thực tế ÷ dự toán nội bộ đã duyệt; "không có số" là dự án chưa có dự toán áp dụng hoặc bạn không được xem chi phí. Chỉ để so, không kết luận.</p>
        </Card>
      )}

      <KpiCurrentPanel />

      <Notice passive>
        <ul className="ui-ds-gon">
          {o.ghiChu.map((line) => (
            <li key={line}>{line}</li>
          ))}
          {o.duAn.some((p) => p.coLienDanh) && <li>Dự án có hợp đồng liên danh: đã nghiệm thu, đã xuất hóa đơn, đã thu và tạm ứng đã nhận của hợp đồng liên danh được chia cho 368 theo tỷ trọng giá trị của các thành viên; công nợ tính theo phần việc của từng kỳ.</li>}
          {o.duAn.some((p) => p.soHopDongGiaoThauBiChe > 0) && <li>Có dự án còn hợp đồng giao thầu bạn không được xem đơn giá: các số về thầu phụ của dự án đó không hiện.</li>}
        </ul>
      </Notice>
    </>
  );
}

function ProjectName({ p, to }: { p: OverviewProject; to?: string }) {
  return (
    <>
      <a href={href(to ?? `du-an/${p.duAnId}`)}>{p.ma}</a> — {p.ten}
      {p.coLienDanh && (
        <>
          {' '}
          <StatusBadge tone="tin">Có liên danh</StatusBadge>
        </>
      )}
    </>
  );
}
