// TQ-5 (docs/58 mục D.5): phần bổ sung của Tổng quan — ô số mới, chuỗi giá trị, biểu đồ dòng tiền,
// lưới nhật ký, tiến độ, dự án cần chú ý, và thẻ vật tư. Mọi số lấy từ máy chủ, không tính lại.
import { AlertTriangle, ClipboardCheck, Clock, FilePlus2, Percent, TrendingUp, Wallet } from 'lucide-react';
import { type CSSProperties, type ReactNode } from 'react';
import { api } from '../api';
import { Status, useLoad, usePermission } from '../components/common';
import { Card, DataTable, Kpi, KpiRow, Notice, SelectInput, StatusBadge, type Column } from '../components/ui';
import { formatDate, formatMoney, formatRateBp } from '../format';
import { href } from '../router';
import type { OverviewProject } from '../overview/model';
import {
  cashBars, chainMax, chainWidthPercent, diaryStatusLabel, diaryStatusTone, hiddenProjectNote, monthLabel, parseDiaryWindow,
  partnerDebtPath, progressBarPercent, type AttentionRow, type CashBarView, type DiaryProjectRow,
  type DiaryWindow, type MaterialOverview, type OverviewSupplement, type PartnerChain, type RankRow,
} from '../overview/supplement-view';

const HIDDEN = <span className="ui-chu-phu">không được xem</span>;
const dong = (value: string) => `${formatMoney(value)} đ`;

function MoneyText({ value }: { value: string | null }) {
  if (value === null) return HIDDEN;
  return <>{dong(value)}</>;
}

function barStyle(percent: string): CSSProperties {
  return { '--ty-le': percent } as CSSProperties;
}

export function MoneySupplement({ data }: { data: OverviewSupplement }) {
  const canOpenProfit = usePermission('HIEU_QUA_XEM', 'BAT_KY');
  const o = data.oSo;
  const ratio = o.tyLeDeNghiTrenSanLuong;
  const profit = data.duLieuChiPhi.tong;
  return (
    <>
      <Card title="Số liệu bổ sung">
        <KpiRow>
          <Kpi label="Phát sinh" value={dong(o.phatSinh)} note="đã chấp thuận và đang chờ, hợp đồng nhận thầu" icon={<FilePlus2 />} href={href('du-an')} />
          <Kpi label="Sản lượng thực hiện tháng" value={dong(o.sanLuongThucHienThang)} note="nhật ký đã xác nhận trong tháng" icon={<TrendingUp />} href={href('tong-quan/thi-cong')} />
          <Kpi label="Sản lượng nghiệm thu tháng" value={<MoneyText value={o.sanLuongNghiemThuThang} />} note="phần 368, trong tháng đang xem" icon={<ClipboardCheck />} href={href('du-an')} />
          <Kpi
            label="Tỷ lệ đề nghị / sản lượng"
            value={ratio.nhan ?? (ratio.tyLePhanVan === null ? '—' : formatRateBp(ratio.tyLePhanVan))}
            tone={ratio.nhan ? 'nhap' : undefined}
            note={data.tyLeDeNghi.yNghia}
            icon={<Percent />}
          />
          <Kpi label="Dự án chậm tiến độ" value={o.soDuAnChamTienDo} tone={o.soDuAnChamTienDo > 0 ? 'loi' : 'dat'} note="có việc chậm mức đỏ trên bản tiến độ đang dùng" icon={<Clock />} href={href('tong-quan/thi-cong')} />
          <Kpi label="Dự án có rủi ro" value={o.soDuAnRuiRo} tone={o.soDuAnRuiRo > 0 ? 'cho' : 'dat'} note="điểm chú ý lớn hơn 0" icon={<AlertTriangle />} href={href('tong-quan/thi-cong')} />
        </KpiRow>
        <p className="ui-chu-phu ui-chu-nho">Thước đo sản lượng: {data.tyLeDeNghi.thuocDo}. {data.tyLeDeNghi.yNghia}</p>
      </Card>

      <Card title={`Lãi gộp tháng ${monthLabel(data.thang)}`}>
        <KpiRow>
          <Kpi
            label="Lãi gộp các dự án đủ dữ liệu"
            value={profit.laiGop === null ? (profit.chuaGom > 0 ? <span className="ui-chu-phu">chưa đủ dữ liệu chi phí</span> : HIDDEN) : dong(profit.laiGop)}
            tone={profit.laiGop === null ? 'nhap' : profit.laiGop.startsWith('-') ? 'loi' : 'dat'}
            note={profit.ghiChu ?? 'chỉ cộng dự án đủ dữ liệu chi phí'}
            icon={<Wallet />}
            href={canOpenProfit ? href('hieu-qua') : undefined}
          />
        </KpiRow>
        <DataTable
          caption="Đủ dữ liệu chi phí theo dự án"
          columns={costColumns}
          rows={data.duLieuChiPhi.duAn}
          rowKey={(row) => row.duAnId}
          rowTone={(row) => (row.nhan ? 'cho' : undefined)}
          empty={{ title: 'Chưa có dự án để xét dữ liệu chi phí.' }}
        />
      </Card>

      <Card title="Xếp hạng">
        <Rank title="Giá trị hợp đồng phần 368 lớn nhất" rows={data.xepHang.giaTriHopDong} />
        <Rank title="Phát sinh lớn nhất" rows={data.xepHang.phatSinh} />
        <Rank title="Phải thu lớn nhất" rows={data.xepHang.phaiThu} />
      </Card>

      <ValueChain data={data} />
      <CashChart data={data} />
    </>
  );
}

const costColumns: Column<OverviewSupplement['duLieuChiPhi']['duAn'][number]>[] = [
  { key: 'du-an', header: 'Dự án', wide: true, render: (row) => <a href={href(`du-an/${row.duAnId}`)}>{row.ma}</a> },
  {
    key: 'lai', header: 'Lãi gộp', numeric: true, render: (row) => {
      if (row.du === null) return HIDDEN;
      if (row.nhan || row.lai === null) return <span className="ui-chu-phu">{row.nhan ?? 'chưa đủ dữ liệu chi phí'}</span>;
      return dong(row.lai);
    },
  },
  {
    key: 'thieu', header: 'Khoản mục còn thiếu', render: (row) => (row.khoanMucThieu.length ? row.khoanMucThieu.map((item) => item.ten || item.ma).join(', ') : '—'),
  },
];

function Rank({ title, rows }: { title: string; rows: RankRow[] }) {
  return (
    <DataTable
      caption={title}
      columns={[
        { key: 'du-an', header: title, wide: true, render: (row) => (<><a href={href(`du-an/${row.duAnId}`)}>{row.ma}</a> — {row.ten}</>) },
        { key: 'tien', header: 'Số tiền', numeric: true, render: (row) => dong(row.soTien) },
      ]}
      rows={rows}
      rowKey={(row) => row.duAnId}
      empty={{ title: 'Không có dự án trong danh sách này.', hint: 'Dự án bạn không được xem số tiền thì không được xếp theo tiền.' }}
    />
  );
}

function ValueChain({ data }: { data: OverviewSupplement }) {
  const chain = data.chuoiGiaTri;
  const amounts = [
    ...chain.thu.map((step) => step.soTien),
    chain.tamUngChuaThuHoi,
    ...(chain.chi.thauPhu ?? []).flatMap((row) => [row.giaTri, row.daThucHien, row.daTra]),
    ...(chain.chi.nhaCungCap ?? []).flatMap((row) => [row.giaTri, row.daThucHien, row.daTra]),
  ];
  const max = chainMax(amounts);
  return (
    <Card title="Chuỗi giá trị">
      <div className="ui-chuoi">
        {chain.thu.map((step) => <ChainRow key={step.ma} label={step.ten} amount={step.soTien} max={max} />)}
        <ChainRow label="Tạm ứng đã nhận chưa thu hồi" amount={chain.tamUngChuaThuHoi} max={max} />
      </div>
      <h3 className="ui-chu-phu">Phải thu</h3>
      <DebtSplit split={chain.phaiThu} />
      <h3 className="ui-chu-phu">Phải trả</h3>
      <DebtSplit split={chain.phaiTra} />
      <PartnerGroup title="Thầu phụ" kind="thau-phu" rows={chain.chi.thauPhu} max={max} />
      <PartnerGroup title="Nhà cung cấp" kind="nha-cung-cap" rows={chain.chi.nhaCungCap} max={max} />
    </Card>
  );
}

function ChainRow({ label, amount, max }: { label: string; amount: string | null; max: string }) {
  return (
    <div className="ui-chuoi-dong">
      <span>{label}</span>
      <span className="ui-tien-trinh" style={barStyle(chainWidthPercent(amount, max))}><span /></span>
      <strong className="ui-chuoi-so"><MoneyText value={amount} /></strong>
    </div>
  );
}

function DebtSplit({ split }: { split: { quaHan: string; trongHan: string } | null }) {
  if (!split) return <p className="ui-chu-phu">không được xem</p>;
  return (
    <p>
      Quá hạn <strong>{dong(split.quaHan)}</strong>
      {' · '}
      Trong hạn <strong>{dong(split.trongHan)}</strong>
    </p>
  );
}

function PartnerGroup({ title, kind, rows, max }: { title: string; kind: 'thau-phu' | 'nha-cung-cap'; rows: PartnerChain[] | null; max: string }) {
  return (
    <>
      <h3 className="ui-chu-phu">{title}</h3>
      {rows === null ? <p className="ui-chu-phu">không được xem</p> : (
        <DataTable
          caption={title}
          columns={partnerColumns(kind, max)}
          rows={rows}
          rowKey={(row) => row.doiTacId}
          empty={{ title: `Chưa có ${title.toLowerCase()}.` }}
        />
      )}
    </>
  );
}

function partnerColumns(kind: 'thau-phu' | 'nha-cung-cap', max: string): Column<PartnerChain>[] {
  const name = (row: PartnerChain): ReactNode => {
    const path = partnerDebtPath(kind, row.duAnIds);
    return path ? <a href={href(path)}>{row.ten || 'Đối tác'}</a> : (row.ten || 'Đối tác');
  };
  const bar = (amount: string | null) => <span className="ui-tien-trinh" style={barStyle(chainWidthPercent(amount, max))}><span /></span>;
  return [
    { key: 'ten', header: 'Đối tác', wide: true, render: name },
    { key: 'gia-tri', header: 'Giá trị', numeric: true, render: (row) => <>{bar(row.giaTri)} <MoneyText value={row.giaTri} /></> },
    { key: 'thuc-hien', header: 'Đã thực hiện', numeric: true, render: (row) => <>{bar(row.daThucHien)} <MoneyText value={row.daThucHien} /></> },
    { key: 'da-tra', header: 'Đã trả', numeric: true, render: (row) => <>{bar(row.daTra)} <MoneyText value={row.daTra} /></> },
  ];
}

function CashChart({ data }: { data: OverviewSupplement }) {
  if (!data.dongTien) {
    return <Card title="Dòng tiền 12 tháng"><p className="ui-chu-phu">không được xem</p></Card>;
  }
  const bars = cashBars(data.dongTien.thucTe, data.dongTien.duBao);
  const width = Math.max(bars.length * 48 + 16, 64);
  const plot = 120;
  const base = 8 + plot;
  const height = base + 28;
  return (
    <Card title="Dòng tiền 12 tháng">
      <div className="ui-dong-tien-khung">
        <svg className="ui-dong-tien-ve" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Biểu đồ cột dòng tiền ${data.dongTien.thucTe.length} tháng thực tế và ${data.dongTien.duBao.length} tháng dự báo`}>
          <line className="ui-dong-tien-truc" x1={0} y1={base} x2={width} y2={base} />
          {bars.map((bar, index) => <CashColumn key={`${bar.duBao ? 'db' : 'tt'}-${bar.thang}`} bar={bar} index={index} base={base} />)}
        </svg>
      </div>
      <ul className="ui-dp-chu-giai">
        <li><span className="ui-dp-o-mau ui-dong-tien-mau-thu" /> Thu</li>
        <li><span className="ui-dp-o-mau ui-dong-tien-mau-chi" /> Chi</li>
        <li>Cột mờ là tháng dự báo</li>
      </ul>
      <DataTable
        caption="Dòng tiền theo tháng"
        columns={[
          { key: 'thang', header: 'Tháng', render: (row) => monthLabel(row.thang) },
          { key: 'loai', header: 'Loại', render: (row) => (row.duBao ? 'Dự báo' : 'Thực tế') },
          { key: 'thu', header: 'Thu', numeric: true, render: (row) => dong(row.thu) },
          { key: 'chi', header: 'Chi', numeric: true, render: (row) => dong(row.chi) },
          { key: 'thuan', header: 'Thuần', numeric: true, render: (row) => dong(row.thuan) },
          { key: 'luy-ke', header: 'Lũy kế', numeric: true, render: (row) => dong(row.luyKe) },
        ]}
        rows={bars}
        rowKey={(row) => `${row.duBao ? 'db' : 'tt'}-${row.thang}`}
      />
    </Card>
  );
}

function CashColumn({ bar, index, base }: { bar: CashBarView; index: number; base: number }) {
  const x = 8 + index * 48;
  return (
    <g className={bar.duBao ? 'ui-dong-tien-du-bao' : undefined}>
      <rect className="ui-dong-tien-thu" x={x} y={base - bar.thuCao} width={16} height={bar.thuCao} />
      <rect className="ui-dong-tien-chi" x={x + 18} y={base - bar.chiCao} width={16} height={bar.chiCao} />
      <text className="ui-dong-tien-chu" x={x + 16} y={base + 16} textAnchor="middle">{monthLabel(bar.thang)}</text>
    </g>
  );
}

export function ConstructionSupplement({
  projects, data, days, onDays,
}: {
  projects: readonly OverviewProject[];
  data: OverviewSupplement;
  days: DiaryWindow;
  onDays: (days: DiaryWindow) => void;
}) {
  const diaryColumns = diaryGridColumns(data.nhatKy.duAn);
  return (
    <>
      <Card
        title="Lưới nộp nhật ký"
        actions={(
          <SelectInput label="Số ngày" value={String(days)} onChange={(event) => { const next = parseDiaryWindow(event.target.value); if (next) onDays(next); }}>
            <option value="7">7 ngày</option>
            <option value="14">14 ngày</option>
            <option value="30">30 ngày</option>
          </SelectInput>
        )}
      >
        <p className="ui-chu-phu">
          Từ {formatDate(data.nhatKy.tuNgay)} đến {formatDate(data.nhatKy.denNgay)}. Nhắc khi thiếu từ {data.cauHinh.nguongThieuNhatKy} ngày làm việc liền.
        </p>
        <DataTable
          caption="Lưới nộp nhật ký"
          columns={diaryColumns}
          rows={data.nhatKy.duAn}
          rowKey={(row) => row.duAnId}
          rowTone={(row) => (row.canhBao ? 'loi' : undefined)}
          empty={{ title: 'Chưa có dự án trên lưới nhật ký.', hint: 'Lưới chỉ gồm dự án bạn được xem.' }}
        />
      </Card>

      <Card title="Tiến độ từng dự án">
        {projects.length === 0 ? <p className="ui-chu-phu">Chưa có dự án.</p> : (
          <ul className="ui-tien-do-ds">
            {projects.map((project) => {
              const behind = project.tienDoChenhLechPhanVan != null && project.tienDoChenhLechPhanVan < 0;
              return (
                <li key={project.duAnId} className={behind ? 'ui-tien-do-loi' : undefined}>
                  <a href={href(`du-an/${project.duAnId}/tien-do`)}>{project.ma}</a>
                  {' — '}
                  {project.ten}
                  <ProgressLine label="Thực tế" basisPoints={project.tienDoThucTePhanVan} />
                  <ProgressLine label="Kế hoạch" basisPoints={project.tienDoKeHoachPhanVan} />
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title="Dự án cần chú ý">
        <Notice passive>
          Cờ đang dùng: {data.cauHinh.coDangDung.length ? data.cauHinh.coDangDung.map((flag) => flag.ten).join(', ') : 'chưa có'}.
        </Notice>
        <DataTable
          caption="Năm dự án cần chú ý"
          columns={attentionColumns}
          rows={data.chuY}
          rowKey={(row) => row.duAnId}
          rowTone={() => 'cho'}
          empty={{ title: 'Không có dự án cần chú ý.', hint: 'Điểm chú ý bằng 0 với các cờ đang dùng.' }}
        />
      </Card>
    </>
  );
}

function diaryGridColumns(rows: readonly DiaryProjectRow[]): Column<DiaryProjectRow>[] {
  const days = rows[0]?.o.map((cell) => cell.ngay) ?? [];
  const dayColumns: Column<DiaryProjectRow>[] = days.map((day, index) => ({
    key: day,
    header: formatDate(day).slice(0, 5),
    render: (row) => {
      const cell = row.o[index];
      if (!cell) return '—';
      const label = diaryStatusLabel(cell.trangThai);
      return (
        <a href={href(`du-an/${row.duAnId}/nhat-ky/lich`)} aria-label={`${row.ma} ${formatDate(cell.ngay)} ${label}`}>
          <StatusBadge tone={diaryStatusTone(cell.trangThai)}>{label}</StatusBadge>
        </a>
      );
    },
  }));
  return [
    { key: 'du-an', header: 'Dự án', wide: true, render: (row) => (<><a href={href(`du-an/${row.duAnId}`)}>{row.ma}</a> — {row.ten}</>) },
    { key: 'thieu', header: 'Thiếu liên tiếp', numeric: true, render: (row) => row.soNgayThieuLienTiep },
    ...dayColumns,
  ];
}

function ProgressLine({ label, basisPoints }: { label: string; basisPoints: number | null | undefined }) {
  if (basisPoints === null || basisPoints === undefined) return <p className="ui-chu-phu">{label}: chưa có tiến độ</p>;
  return (
    <p>
      {label} {formatRateBp(basisPoints)}
      <span className="ui-tien-trinh" style={barStyle(progressBarPercent(basisPoints))}><span /></span>
    </p>
  );
}

const attentionColumns: Column<AttentionRow>[] = [
  { key: 'du-an', header: 'Dự án', wide: true, render: (row) => (<><a href={href(`du-an/${row.duAnId}`)}>{row.ma}</a> — {row.ten}</>) },
  { key: 'diem', header: 'Điểm', numeric: true, render: (row) => row.diem },
  { key: 'ly-do', header: 'Lý do', render: (row) => row.co.map((flag) => flag.ten).join(', ') || '—' },
];

export function MaterialsPanel({ phase = '' }: { phase?: string }) {
  const query = phase ? `?giaiDoan=${encodeURIComponent(phase)}` : '';
  const state = useLoad(() => api.get<MaterialOverview>(`/tong-quan/vat-tu${query}`), [phase]);
  return (
    <Status state={state}>{(data) => <MaterialsView data={data} />}</Status>
  );
}

function MaterialsView({ data }: { data: MaterialOverview }) {
  const budget = data.nganSach;
  const remainderTone = budget.conLai?.startsWith('-') ? 'loi' : undefined;
  return (
    <>
      <p className="ui-chu-phu">Số liệu tại ngày {formatDate(data.ngay)}. Tiền tính bằng đồng.</p>
      {!data.coKhoanMuc && <Notice passive tone="cho">Chưa có khoản mục VL trong danh mục chi phí.</Notice>}
      <Card title="Ngân sách vật tư">
        <KpiRow>
          <Kpi label="Ngân sách VL" value={<MoneyText value={budget.duToan} />} note={hiddenProjectNote(budget.soDuAnKhongXemDuToan) ?? 'dự toán khoản mục VL đang áp dụng'} />
          <Kpi label="Đã mua" value={<MoneyText value={budget.daMua} />} note={hiddenProjectNote(budget.soDuAnKhongXemMua) ?? 'đơn mua đã duyệt hoặc đã đóng, gồm thuế'} />
          <Kpi label="Còn lại" value={<MoneyText value={budget.conLai} />} tone={remainderTone} note={hiddenProjectNote(budget.soDuAnKhongTinhConLai) ?? 'ngân sách trừ đã mua'} />
        </KpiRow>
        <DataTable
          caption="Vật tư theo dự án"
          columns={materialProjectColumns}
          rows={data.duAn}
          rowKey={(row) => row.duAnId}
          empty={{ title: 'Bạn chưa được giao dự án nào.' }}
        />
      </Card>
      <Card title="10 vật tư giá trị mua lớn nhất">
        {data.vatTuLonNhat === null ? <p className="ui-chu-phu">không được xem</p> : (
          <DataTable
            caption="10 vật tư giá trị mua lớn nhất"
            columns={[
              { key: 'ma', header: 'Mã', render: (row) => row.ma },
              { key: 'ten', header: 'Vật tư', wide: true, render: (row) => row.ten },
              { key: 'dvt', header: 'Đơn vị', render: (row) => row.donVi },
              { key: 'tien', header: 'Giá trị mua', numeric: true, render: (row) => dong(row.soTien) },
            ]}
            rows={data.vatTuLonNhat}
            rowKey={(row) => row.vatTuId}
            empty={{ title: 'Chưa có đơn mua đã duyệt.' }}
          />
        )}
      </Card>
      <Card title="Giá trị mua theo nhà cung cấp">
        {data.nhaCungCap === null ? <p className="ui-chu-phu">không được xem</p> : (
          <DataTable
            caption="Giá trị mua theo nhà cung cấp"
            columns={[
              {
                key: 'ten', header: 'Nhà cung cấp', wide: true, render: (row) => {
                  const path = partnerDebtPath('nha-cung-cap', row.duAnIds);
                  return path ? <a href={href(path)}>{row.ten || 'Nhà cung cấp'}</a> : (row.ten || 'Nhà cung cấp');
                },
              },
              { key: 'tien', header: 'Giá trị mua', numeric: true, render: (row) => dong(row.soTien) },
            ]}
            rows={data.nhaCungCap}
            rowKey={(row) => row.doiTacId}
            empty={{ title: 'Chưa có đơn mua đã duyệt.' }}
          />
        )}
      </Card>
      <Notice passive>
        <ul className="ui-ds-gon">
          {data.ghiChu.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </Notice>
    </>
  );
}

const materialProjectColumns: Column<MaterialOverview['duAn'][number]>[] = [
  { key: 'du-an', header: 'Dự án', wide: true, render: (row) => (<><a href={href(`du-an/${row.duAnId}`)}>{row.ma}</a> — {row.ten}</>) },
  { key: 'du-toan', header: 'Ngân sách VL', numeric: true, render: (row) => <MoneyText value={row.duToan} /> },
  { key: 'da-mua', header: 'Đã mua', numeric: true, render: (row) => <MoneyText value={row.daMua} /> },
  { key: 'con-lai', header: 'Còn lại', numeric: true, render: (row) => <MoneyText value={row.conLai} /> },
];
