// M12-9 (docs/58 mục A.6 số 2; dữ liệu M12-8 mục A.4.1): các thẻ Dự trù, Thống kê theo ngày, Chi phí, Nhật ký và dải nút "Lập nhanh"
// của trang chi tiết công việc. Mọi số lấy từ API `GET /cong-viec-tien-do/:id/trung-tam-chi-phi`; nguồn chưa có hiện "chưa có", không hiện 0.
// Điện thoại (dưới 900px): bảng ngày thành thẻ gọn, các khối xếp dọc, không tràn ở 390px.
import {
  AreaLineChart,
  ButtonLink,
  Card,
  DataTable,
  EmptyState,
  Kpi,
  KpiRow,
  Notice,
  StatusBadge,
  type Column,
} from "../components/ui";
import {
  formatDate,
  formatMoney,
  formatQuantity,
  formatRateBp,
} from "../format";
import { href } from "../router";
import {
  FLAG_LABELS,
  LEVEL_LABELS,
  levelTone,
  type DailyFlag,
} from "../output/model";
import {
  dailyChartSeries,
  dayOverrun,
  DIARY_STATUS_LABELS,
  NOT_AVAILABLE,
  quickActionPath,
  saveTaskPrefill,
  type CostBlock,
  type CostCenter,
  type CostCenterDay,
  type CostCenterLine,
} from "../schedule/cost-center-model";
import { useNarrow } from "../schedule/useNarrow";

const na = <span className="ui-chu-phu">{NOT_AVAILABLE}</span>;
const qty = (v: string | null) => (v === null ? na : formatQuantity(v));
const money = (v: string | null) => (v === null ? na : `${formatMoney(v)} đ`);
const machines = (list: { loaiMay: string; gio: string }[] | null) =>
  list === null
    ? na
    : list.map((m) => `${m.loaiMay}: ${formatQuantity(m.gio)} giờ`).join("; ");
const materials = (
  list: { ten: string | null; donVi: string | null; soLuong: string }[] | null,
) =>
  list === null
    ? na
    : list
        .map(
          (m) =>
            `${m.ten ?? "Vật tư"} ${formatQuantity(m.soLuong)}${m.donVi ? ` ${m.donVi}` : ""}`,
        )
        .join("; ");

/** Dải nút lập nhanh: chỉ các nút máy chủ cho (đúng quyền lập ở phân hệ gốc); bấm thì ghi phần điền sẵn rồi mở form. */
export function QuickActions({
  projectId,
  view,
}: {
  projectId: string;
  view: CostCenter;
}) {
  if (!view.lapNhanh.length) return null;
  return (
    <div
      className="ui-luoi-lam-nhanh"
      role="group"
      aria-label="Lập nhanh từ công việc"
    >
      {view.lapNhanh.map((a) => (
        <ButtonLink
          key={a.ma}
          variant="phu"
          href={href(quickActionPath(a.ma, projectId))}
          onClick={() => saveTaskPrefill(a.ma, a.dienSan)}
        >
          {a.nhan}
        </ButtonLink>
      ))}
    </div>
  );
}

const ESTIMATE_COLUMNS = (showMoney: boolean): Column<CostCenterLine>[] => [
  {
    key: "ma",
    header: "Mã dòng BOQ",
    render: (l) => (
      <span className="ui-khong-xuong-dong">{l.dongBoq.ma ?? "—"}</span>
    ),
  },
  {
    key: "noi-dung",
    header: "Nội dung",
    wide: true,
    render: (l) =>
      `${l.dongBoq.noiDung ?? "—"}${l.dongBoq.donVi ? ` (${l.dongBoq.donVi})` : ""}`,
  },
  {
    key: "khoi-luong",
    header: "Khối lượng kế hoạch",
    numeric: true,
    render: (l) => formatQuantity(l.khoiLuongKeHoach),
  },
  ...(showMoney
    ? [
        {
          key: "don-gia",
          header: "Đơn giá",
          numeric: true,
          render: (l: CostCenterLine) => money(l.donGia),
        },
        {
          key: "thanh-tien",
          header: "Thành tiền",
          numeric: true,
          render: (l: CostCenterLine) => money(l.thanhTien),
        },
      ]
    : []),
  {
    key: "vat-tu",
    header: "Vật tư (định mức × khối lượng)",
    render: (l) =>
      l.vatTu ? (
        materials(l.vatTu)
      ) : (
        <span className="ui-chu-phu">{l.ghiChuVatTu ?? NOT_AVAILABLE}</span>
      ),
  },
  {
    key: "cong",
    header: "Công",
    numeric: true,
    render: (l) =>
      l.cong !== null ? (
        formatQuantity(l.cong)
      ) : (
        <span className="ui-chu-phu">{l.ghiChuCongMay ?? NOT_AVAILABLE}</span>
      ),
  },
  {
    key: "may",
    header: "Giờ máy",
    render: (l) => (l.gioMay ? machines(l.gioMay) : na),
  },
];

export function EstimateTab({ view }: { view: CostCenter }) {
  if (!view.duTru)
    return (
      <EmptyState title="Chưa có dự trù" hint={view.ghiChu ?? undefined} />
    );
  // Thành tiền bị che (null ở mọi dòng) thì không hiện hai cột tiền.
  const showMoney = view.duTru.dong.some((l) => l.thanhTien !== null);
  return (
    <Card
      title="Dự trù theo dòng khối lượng"
      actions={
        <span className="ui-chu-phu">
          Đơn giá, định mức hiệu lực ngày {formatDate(view.ngayXem)}
        </span>
      }
    >
      {showMoney && view.duTru.tongThanhTien !== null && (
        <KpiRow>
          <Kpi
            label="Tổng thành tiền dự trù"
            value={`${formatMoney(view.duTru.tongThanhTien)} đ`}
            tone="tin"
            note="khối lượng kế hoạch × đơn giá hợp đồng"
          />
        </KpiRow>
      )}
      <DataTable
        columns={ESTIMATE_COLUMNS(showMoney)}
        rows={view.duTru.dong}
        rowKey={(l) => l.dongBoq.lineKey}
        caption="Dự trù của công việc"
      />
      <p className="ui-chu-phu ui-chu-nho">
        Vật tư theo định mức vật tư của kho; công, giờ máy theo định mức hao phí
        nội bộ. Dòng chưa có định mức ghi "chưa có".
      </p>
    </Card>
  );
}

function OverrunBadge({ day }: { day: CostCenterDay }) {
  const o = dayOverrun(day);
  if (o.lechPhanVan === null) return na;
  const tone = levelTone(o.muc);
  return tone ? (
    <StatusBadge
      tone={tone}
    >{`${o.lechPhanVan > 0 ? "+" : ""}${formatRateBp(o.lechPhanVan)}`}</StatusBadge>
  ) : (
    <>{formatRateBp(o.lechPhanVan)}</>
  );
}

function flags(day: CostCenterDay) {
  return day.co.map((c) => FLAG_LABELS[c as DailyFlag] ?? c).join("; ");
}

export function DailyTab({ view }: { view: CostCenter }) {
  const narrow = useNarrow();
  const stats = view.thongKeNgay;
  if (!stats)
    return (
      <EmptyState title="Chưa có thống kê" hint={view.ghiChu ?? undefined} />
    );
  const lineName = new Map(
    (view.duTru?.dong ?? []).map((l) => [
      l.dongBoq.lineKey,
      l.dongBoq.ma ?? l.dongBoq.noiDung ?? "—",
    ]),
  );
  const days = [...stats.ngay].sort(
    (a, b) =>
      b.ngay.localeCompare(a.ngay) || a.dongBoqKey.localeCompare(b.dongBoqKey),
  );
  const chart = dailyChartSeries(stats.ngay);
  const columns: Column<CostCenterDay>[] = [
    {
      key: "ngay",
      header: "Ngày",
      render: (d) => (
        <span className="ui-khong-xuong-dong">{formatDate(d.ngay)}</span>
      ),
    },
    {
      key: "dong",
      header: "Dòng BOQ",
      render: (d) => lineName.get(d.dongBoqKey) ?? "—",
    },
    {
      key: "khoi-luong",
      header: "Khối lượng",
      numeric: true,
      render: (d) => qty(d.khoiLuong),
    },
    { key: "vat-tu", header: "Vật tư xuất", render: (d) => materials(d.vatTu) },
    { key: "cong", header: "Công", numeric: true, render: (d) => qty(d.cong) },
    {
      key: "gio-cong",
      header: "Giờ công",
      numeric: true,
      render: (d) => qty(d.gioCong),
    },
    { key: "may", header: "Giờ máy", render: (d) => machines(d.gioMay) },
    {
      key: "vuot",
      header: "% vượt định mức",
      numeric: true,
      render: (d) => <OverrunBadge day={d} />,
    },
    { key: "co", header: "Ghi chú", render: (d) => flags(d) || "—" },
  ];
  return (
    <Card
      title="Thống kê theo ngày"
      actions={
        stats.tuNgay && stats.denNgay ? (
          <span className="ui-chu-phu">{`${formatDate(stats.tuNgay)} – ${formatDate(stats.denNgay)}`}</span>
        ) : undefined
      }
    >
      {stats.catBot && (
        <Notice tone="tin" passive>
          Chỉ hiện 366 ngày gần nhất.
        </Notice>
      )}
      {stats.ghiChu && <p className="ui-chu-phu">{stats.ghiChu}</p>}
      {chart.categories.length > 1 && (
        <AreaLineChart
          title="Khối lượng nhật ký đã xác nhận theo ngày"
          categories={chart.categories.map((c) => formatDate(c))}
          series={[
            {
              key: "khoi-luong",
              label: "Khối lượng",
              color: "tin",
              points: chart.quantity,
            },
          ]}
          valueFormat="count"
          height={180}
        />
      )}
      {days.length > 0 &&
        (narrow ? (
          <ul className="ui-ds-gon" aria-label="Thống kê theo ngày">
            {days.map((d) => (
              <li
                key={`${d.ngay}:${d.dongBoqKey}`}
                className="ui-the ui-the-gon"
              >
                <div className="ui-the-gon-dau">
                  <strong>{formatDate(d.ngay)}</strong>
                  <OverrunBadge day={d} />
                </div>
                <span>{lineName.get(d.dongBoqKey) ?? "—"}</span>
                <span>
                  Khối lượng: {qty(d.khoiLuong)} · Công: {qty(d.cong)}
                </span>
                <span>Máy: {machines(d.gioMay)}</span>
                <span>Vật tư: {materials(d.vatTu)}</span>
                {d.co.length > 0 && (
                  <span className="ui-chu-phu">{flags(d)}</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <DataTable
            columns={columns}
            rows={days}
            rowKey={(d) => `${d.ngay}:${d.dongBoqKey}`}
            caption="Thống kê theo ngày"
            rowTone={(d) =>
              d.mucHaoPhi === "DO"
                ? "loi"
                : d.mucHaoPhi === "VANG"
                  ? "cho"
                  : undefined
            }
          />
        ))}
      <p className="ui-chu-phu ui-chu-nho">
        Chỉ nhật ký đã xác nhận, phiếu kho đã ghi sổ, thẻ chấm công đã duyệt.
        Màu: {LEVEL_LABELS.XANH.toLowerCase()},{" "}
        {LEVEL_LABELS.VANG.toLowerCase()}, {LEVEL_LABELS.DO.toLowerCase()}.{" "}
        {stats.chuaCo}
      </p>
    </Card>
  );
}

function CostBlockCard({ title, block }: { title: string; block: CostBlock }) {
  const columns: Column<CostBlock["butToan"][number]>[] = [
    { key: "ngay", header: "Ngày", render: (e) => formatDate(e.ngay) },
    { key: "khoan-muc", header: "Khoản mục", render: (e) => e.khoanMuc ?? "—" },
    {
      key: "dien-giai",
      header: "Diễn giải",
      wide: true,
      render: (e) => e.dienGiai ?? "—",
    },
    {
      key: "so-tien",
      header: "Số tiền",
      numeric: true,
      render: (e) => `${formatMoney(e.soTien)} đ`,
    },
  ];
  return (
    <Card title={title}>
      {block.ghiChu && (
        <Notice tone="cho" passive>
          {block.ghiChu}
        </Notice>
      )}
      <KpiRow>
        <Kpi
          label="Tổng chi phí"
          value={`${formatMoney(block.tong)} đ`}
          tone="tin"
          note={`${block.soButToan} bút toán`}
        />
        {block.theoKhoanMuc.slice(0, 3).map((k) => (
          <Kpi
            key={k.khoanMucId}
            label={k.ten ?? k.ma ?? "Khoản mục"}
            value={`${formatMoney(k.soTien)} đ`}
            tone="nhap"
          />
        ))}
      </KpiRow>
      <DataTable
        columns={columns}
        rows={block.butToan}
        rowKey={(e) => e.id}
        caption={title}
        empty={{ title: "Chưa có bút toán" }}
      />
    </Card>
  );
}

export function CostTab({ view }: { view: CostCenter }) {
  if (!view.chiPhi)
    return (
      <Notice tone="cho" passive>
        Bạn không có quyền xem chi phí.
      </Notice>
    );
  if (!view.chiPhi.theoDongBoq && !view.chiPhi.theoHangMuc)
    return (
      <EmptyState
        title="Chưa có chi phí"
        hint={view.ghiChu ?? "Công việc chưa gắn dòng BOQ, chưa gắn hạng mục."}
      />
    );
  return (
    <>
      {view.chiPhi.theoDongBoq && (
        <CostBlockCard
          title="Chi phí theo dòng BOQ của công việc"
          block={view.chiPhi.theoDongBoq}
        />
      )}
      {view.chiPhi.theoHangMuc && (
        <CostBlockCard
          title="Chi phí chỉ ghi hạng mục"
          block={view.chiPhi.theoHangMuc}
        />
      )}
    </>
  );
}

export function DiaryTab({
  projectId,
  view,
}: {
  projectId: string;
  view: CostCenter;
}) {
  type Row = CostCenter["nhatKy"]["dong"][number];
  const columns: Column<Row>[] = [
    {
      key: "ngay",
      header: "Ngày",
      render: (d) => <a href={href(`nhat-ky/${d.id}`)}>{formatDate(d.ngay)}</a>,
    },
    { key: "ca", header: "Ca", render: (d) => d.ca ?? "—" },
    {
      key: "trang-thai",
      header: "Trạng thái",
      render: (d) => (
        <StatusBadge status={d.trangThai}>
          {DIARY_STATUS_LABELS[d.trangThai] ?? d.trangThai}
        </StatusBadge>
      ),
    },
    {
      key: "dinh-chinh",
      header: "Đính chính",
      render: (d) => (d.dinhChinh ? "Có" : "—"),
    },
  ];
  return (
    <Card
      title={`Nhật ký có dòng gắn công việc (${view.nhatKy.tong})`}
      actions={
        <a href={href(`du-an/${projectId}/nhat-ky`)}>
          Mở nhật ký thi công của dự án
        </a>
      }
    >
      <DataTable
        columns={columns}
        rows={view.nhatKy.dong}
        rowKey={(d) => d.id}
        caption="Nhật ký liên quan"
        empty={{
          title: "Chưa có nhật ký",
          hint:
            view.ghiChu ??
            "Chưa có nhật ký nào ghi khối lượng vào dòng BOQ của công việc.",
        }}
      />
      {view.nhatKy.tong > view.nhatKy.dong.length && (
        <p className="ui-chu-phu ui-chu-nho">
          Hiện {view.nhatKy.dong.length} nhật ký gần nhất.
        </p>
      )}
    </Card>
  );
}
