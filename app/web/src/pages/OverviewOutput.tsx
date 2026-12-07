// M21-11b (docs/54 mục 6.4; docs/46 TQ-1): phần sản lượng và hiệu quả của tổng quan lãnh đạo — mỗi dự án: sản lượng tháng này, kế hoạch
// tháng, % hoàn thành, lãi gộp lũy kế (che theo HIEU_QUA_XEM); khối "Sản lượng công ty năm" (mục tiêu, kế hoạch, thực hiện) chỉ cho vai
// trò toàn công ty. Số do máy chủ tính; không tải được (ví dụ không có dự án nào) thì không hiện phần này.
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { Factory, Goal, Target, TrendingUp } from 'lucide-react';
import { api } from '../api';
import { Status, useLoad } from '../components/common';
import { Card, DataTable, Kpi, KpiRow, StatusBadge, type Column } from '../components/ui';
import { formatMoney, formatRateBp } from '../format';
import { completionTone, isNegativeMoney, openingNote, type OverviewOutput, type OverviewOutputRow } from '../overview/output';
import { href } from '../router';

const HIDDEN = <span className="ui-chu-phu">không được xem</span>;
const dong = (value: string | null) => (value === null ? '—' : `${formatMoney(value)} đ`);

export function OverviewOutputPanel({ phase }: { phase: string }) {
  const data = useLoad(() => api.get<OverviewOutput>(`/tong-quan/san-luong${phase ? `?giaiDoan=${encodeURIComponent(phase)}` : ''}`).catch(() => null), [phase]);
  return <Status state={data}>{(d) => (d && d.duAn.length > 0 ? <OutputView d={d} /> : null)}</Status>;
}

function OutputView({ d }: { d: OverviewOutput }) {
  const monthText = `${String(d.thang).padStart(2, '0')}/${d.nam}`;
  const columns: Column<OverviewOutputRow>[] = [
    { key: 'du-an', header: 'Dự án', wide: true, render: (p) => <><a href={href(`du-an/${p.duAnId}`)}>{p.ma}</a> — {p.ten}</> },
    { key: 'san-luong', header: `Sản lượng tháng ${monthText}`, numeric: true, render: (p) => (p.sanLuongThang === null ? HIDDEN : <a href={href(`du-an/${p.duAnId}/san-luong`)}>{formatMoney(p.sanLuongThang)}</a>) },
    { key: 'ke-hoach', header: 'Kế hoạch tháng', numeric: true, render: (p) => (p.keHoachThang === null ? HIDDEN : formatMoney(p.keHoachThang)) },
    {
      key: 'hoan-thanh', header: 'Hoàn thành', numeric: true, render: (p) => (p.hoanThanhThangPhanVan === null ? <span className="ui-chu-phu">chưa có kế hoạch</span> : (
        <StatusBadge tone={completionTone(p.hoanThanhThangPhanVan)}>{formatRateBp(p.hoanThanhThangPhanVan)}</StatusBadge>
      )),
    },
    {
      key: 'lai-gop', header: 'Lãi gộp lũy kế', numeric: true, render: (p) => (p.laiGopLuyKe === null ? HIDDEN : (
        <a href={href(`du-an/${p.duAnId}/hieu-qua`)}>{isNegativeMoney(p.laiGopLuyKe) ? <strong>{formatMoney(p.laiGopLuyKe)}</strong> : formatMoney(p.laiGopLuyKe)}</a>
      )),
    },
    { key: 'ty-suat', header: 'Tỷ suất lãi gộp', numeric: true, render: (p) => (p.laiGopLuyKe === null ? '—' : formatRateBp(p.tySuatLaiGopLuyKePhanVan)) },
  ];
  const c = d.congTyNam;
  return (
    <>
      {c && (
        <Card title={`Sản lượng công ty năm ${d.nam}`}>
          <KpiRow>
            <Kpi label="Mục tiêu năm" value={dong(c.mucTieu)} tone="tin" note={c.mucTieu === null ? 'ban giám đốc chưa duyệt mục tiêu năm' : 'do ban giám đốc duyệt'} icon={<Goal />} />
            <Kpi label="Kế hoạch năm" value={dong(c.keHoach)} tone="nhap" note={`tổng kế hoạch đã duyệt của ${c.soDuAn} dự án, phần 368`} icon={<Target />} />
            <Kpi label="Thực hiện từ đầu năm" value={dong(c.thucHien)} tone="dat" note={openingNote(d.nhanThuocDo, c.soDauKy)} icon={<Factory />} />
            <Kpi label="Hoàn thành kế hoạch năm" value={c.hoanThanhPhanVan === null ? '—' : formatRateBp(c.hoanThanhPhanVan)} tone={completionTone(c.hoanThanhPhanVan) ?? 'nhap'} note="thực hiện ÷ kế hoạch cả năm" icon={<TrendingUp />} />
          </KpiRow>
        </Card>
      )}
      <Card title="Sản lượng và lãi gộp theo từng dự án (đồng)">
        <DataTable
          caption="Sản lượng và lãi gộp theo từng dự án"
          columns={columns}
          rows={d.duAn}
          rowKey={(p) => p.duAnId}
          rowTone={(p) => (isNegativeMoney(p.laiGopLuyKe) ? 'loi' : undefined)}
        />
        <ul className="ui-chu-phu ui-chu-nho">
          {d.ghiChu.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </Card>
    </>
  );
}
