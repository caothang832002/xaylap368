// VC-5 (docs/74): màn hình Bảng điều hành hồ sơ kỹ thuật — tồn tại hiện trường, hỏi đáp kỹ thuật (RFI),
// đề trình hồ sơ theo trạng thái, đơn vị chịu trách nhiệm, hạng mục hoặc lý trình, quá hạn và xu hướng theo tuần.
// Toàn bộ số liệu do máy chủ tính (`GET /bang-dieu-hanh-ky-thuat`); giao diện chỉ lọc và hiển thị theo chuẩn docs/60.
import { AlertTriangle, CheckCircle2, ClipboardList, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Status, useLoad } from '../components/common';
import {
  AreaLineChart,
  Breadcrumb,
  ButtonLink,
  Card,
  Collapsible,
  DataTable,
  DonutChart,
  HeadlineRow,
  HeadlineStat,
  HorizontalBarChart,
  PageHeader,
  SelectInput,
  StatusBadge,
  type Column,
} from '../components/ui';
import { ISSUE_SEVERITY_LABELS, ISSUE_SEVERITY_TONE } from '../fieldwork/model';
import {
  ITEM_TYPE_TONE,
  LOCATION_KIND_LABELS,
  locationBarItems,
  statusSegments,
  technicalDashboardPath,
  TREND_WEEK_OPTIONS,
  unitBarItems,
  weeklyTrendSeries,
  type LocationRow,
  type OverdueItemRow,
  type ProjectBreakdownRow,
  type ResponsibleRow,
  type TechnicalDashboardData,
} from '../fieldwork/technical-dashboard';
import { formatDate } from '../format';
import { href } from '../router';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

export function TechnicalDashboardPage({ initialProjectId = null }: { initialProjectId?: string | null }) {
  const [projectId, setProjectId] = useState(initialProjectId ?? '');
  const [weeks, setWeeks] = useState('8');

  useEffect(() => {
    setProjectId(initialProjectId ?? '');
  }, [initialProjectId]);

  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an').catch(() => [] as ProjectOption[]), []);
  const board = useLoad(() => api.get<TechnicalDashboardData>(technicalDashboardPath(projectId, weeks)), [projectId, weeks]);

  const selectedProject = (projects.data ?? []).find((p) => p.id === projectId) ?? null;

  const overdueColumns: Column<OverdueItemRow>[] = [
    {
      key: 'so',
      header: 'Phiếu',
      render: (r) => (
        <>
          <a href={href(r.duongDan)}>{r.so}</a>{' '}
          <StatusBadge tone={ITEM_TYPE_TONE[r.loai]}>{r.loaiNhan}</StatusBadge>
        </>
      ),
    },
    {
      key: 'tieuDe',
      header: 'Nội dung',
      wide: true,
      render: (r) => (
        <>
          <div>{r.tieuDe}</div>
          {!projectId && r.duAnMa && (
            <div className="ui-chu-phu ui-chu-nho">
              {r.duAnMa}
              {r.duAnTen ? ` — ${r.duAnTen}` : ''}
            </div>
          )}
        </>
      ),
    },
    { key: 'donVi', header: 'Đơn vị chịu trách nhiệm', render: (r) => r.donViChiuTrachNhiem },
    { key: 'viTri', header: 'Hạng mục / Lý trình', render: (r) => r.hangMucLyTrinh },
    {
      key: 'trangThai',
      header: 'Trạng thái',
      render: (r) => (
        <>
          <StatusBadge tone="cho">{r.trangThaiNhan}</StatusBadge>
          {r.mucDo && (
            <>
              {' '}
              <StatusBadge tone={ISSUE_SEVERITY_TONE[r.mucDo] ?? 'nhap'}>
                {ISSUE_SEVERITY_LABELS[r.mucDo] ?? r.mucDo}
              </StatusBadge>
            </>
          )}
        </>
      ),
    },
    { key: 'han', header: 'Hạn', render: (r) => formatDate(r.han) },
    {
      key: 'quaHan',
      header: 'Quá hạn',
      render: (r) => <StatusBadge tone="loi">Quá hạn {r.soNgayQuaHan} ngày</StatusBadge>,
    },
  ];

  const unitColumns: Column<ResponsibleRow>[] = [
    { key: 'ten', header: 'Đơn vị / người chịu trách nhiệm', wide: true, render: (r) => r.ten },
    { key: 'tonTaiMo', header: 'Tồn tại mở', numeric: true, render: (r) => r.tonTaiMo },
    { key: 'hoiDapMo', header: 'RFI mở', numeric: true, render: (r) => r.hoiDapMo },
    { key: 'deTrinhMo', header: 'Đề trình mở', numeric: true, render: (r) => r.deTrinhMo },
    { key: 'dangMo', header: 'Tổng đang mở', numeric: true, render: (r) => <strong>{r.dangMo}</strong> },
    {
      key: 'quaHan',
      header: 'Quá hạn',
      numeric: true,
      render: (r) =>
        r.quaHan > 0 ? (
          <StatusBadge tone="loi">
            {r.quaHan} (tối đa {r.quaHanMaxNgay} ngày)
          </StatusBadge>
        ) : (
          '0'
        ),
    },
    { key: 'daXong', header: 'Đã xong', numeric: true, render: (r) => r.daXong },
    { key: 'tong', header: 'Tổng', numeric: true, render: (r) => r.tong },
  ];

  const locationColumns: Column<LocationRow>[] = [
    {
      key: 'ten',
      header: 'Hạng mục / Lý trình',
      wide: true,
      render: (r) => (
        <>
          <div>{r.ten}</div>
          {!projectId && r.duAnMa && <div className="ui-chu-phu ui-chu-nho">{r.duAnMa}</div>}
        </>
      ),
    },
    { key: 'lyTrinh', header: 'Lý trình', render: (r) => r.lyTrinh ?? '—' },
    { key: 'nhom', header: 'Phân loại', render: (r) => <StatusBadge tone="nhap">{LOCATION_KIND_LABELS[r.loaiNhom]}</StatusBadge> },
    { key: 'tonTaiMo', header: 'Tồn tại mở', numeric: true, render: (r) => r.tonTaiMo },
    { key: 'hoiDapMo', header: 'RFI mở', numeric: true, render: (r) => r.hoiDapMo },
    { key: 'deTrinhMo', header: 'Đề trình mở', numeric: true, render: (r) => r.deTrinhMo },
    { key: 'dangMo', header: 'Đang mở', numeric: true, render: (r) => <strong>{r.dangMo}</strong> },
    {
      key: 'quaHan',
      header: 'Quá hạn',
      numeric: true,
      render: (r) => (r.quaHan > 0 ? <StatusBadge tone="loi">{r.quaHan}</StatusBadge> : '0'),
    },
    { key: 'tong', header: 'Tổng', numeric: true, render: (r) => r.tong },
  ];

  const projectColumns: Column<ProjectBreakdownRow>[] = [
    {
      key: 'duAn',
      header: 'Dự án',
      wide: true,
      render: (r) => (
        <a href={href(`bang-dieu-hanh-ky-thuat/${r.duAnId}`)}>
          {r.ma} — {r.ten}
        </a>
      ),
    },
    { key: 'tonTaiMo', header: 'Tồn tại mở', numeric: true, render: (r) => r.tonTaiMo },
    { key: 'hoiDapMo', header: 'RFI mở', numeric: true, render: (r) => r.hoiDapMo },
    { key: 'deTrinhMo', header: 'Đề trình mở', numeric: true, render: (r) => r.deTrinhMo },
    { key: 'dangMo', header: 'Đang mở', numeric: true, render: (r) => <strong>{r.dangMo}</strong> },
    {
      key: 'quaHan',
      header: 'Quá hạn',
      numeric: true,
      render: (r) => (r.quaHan > 0 ? <StatusBadge tone="loi">{r.quaHan}</StatusBadge> : '0'),
    },
    { key: 'daXong', header: 'Đã xong', numeric: true, render: (r) => r.daXong },
    { key: 'tong', header: 'Tổng', numeric: true, render: (r) => r.tong },
  ];

  return (
    <section>
      <Breadcrumb
        items={
          selectedProject
            ? [
                { label: 'Dự án', href: href('du-an') },
                { label: selectedProject.code, href: href(`du-an/${selectedProject.id}`) },
                { label: 'Bảng điều hành hồ sơ kỹ thuật' },
              ]
            : [{ label: 'Tổng quan', href: href('tong-quan') }, { label: 'Bảng điều hành hồ sơ kỹ thuật' }]
        }
      />
      <PageHeader
        title={`Bảng điều hành hồ sơ kỹ thuật${selectedProject ? ` — ${selectedProject.name}` : ''}`}
        actions={
          projectId ? (
            <ButtonLink variant="phu" href={href(`du-an/${projectId}/hien-truong`)}>
              Mở Đề trình, tồn tại
            </ButtonLink>
          ) : undefined
        }
      />
      <p className="ui-chu-phu">
        Theo dõi chỗ tắc của tồn tại hiện trường, hỏi đáp kỹ thuật (RFI) và đề trình hồ sơ theo trạng thái, đơn vị, hạng mục hoặc lý trình và xu hướng tuần.
      </p>

      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Dự án" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">Tất cả dự án trong phạm vi</option>
          {(projects.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} — {p.name}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Khoảng xu hướng" value={weeks} onChange={(e) => setWeeks(e.target.value)}>
          {TREND_WEEK_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </SelectInput>
        {board.data && (
          <p className="ui-chu-phu ui-chu-nho">
            Tính đến ngày {formatDate(board.data.ngayTinh)} · Tổng {board.data.tongHop.tongTatCa} hồ sơ (không gồm {board.data.tongHop.tongDaHuy} phiếu đã hủy trong bảng tắc nghẽn).
          </p>
        )}
      </div>

      <Status state={board}>
        {(data) => {
          const trend = weeklyTrendSeries(data.xuHuongTuan);
          const unitBars = unitBarItems(data.theoDonVi);
          const locationBars = locationBarItems(data.theoHangMucLyTrinh);
          return (
            <>
              <HeadlineRow label="Chỉ số chính hồ sơ kỹ thuật">
                <HeadlineStat
                  label="Đang mở"
                  value={data.tongHop.tongDangMo}
                  accent="lam"
                  icon={<ClipboardList aria-hidden="true" />}
                  note={`${data.tongHop.tonTai.dangMo} tồn tại · ${data.tongHop.hoiDap.dangMo} RFI · ${data.tongHop.deTrinh.dangMo} đề trình`}
                />
                <HeadlineStat
                  label="Quá hạn"
                  value={data.tongHop.tongQuaHan}
                  accent={data.tongHop.tongQuaHan > 0 ? 'do' : 'luc'}
                  icon={<AlertTriangle aria-hidden="true" />}
                  note={`${data.tongHop.tonTai.quaHan} tồn tại · ${data.tongHop.hoiDap.quaHan} RFI · ${data.tongHop.deTrinh.quaHan} đề trình`}
                />
                <HeadlineStat
                  label="Tồn tại nghiêm trọng đang mở"
                  value={data.tongHop.tonTai.nghiemTrongDangMo}
                  accent={data.tongHop.tonTai.nghiemTrongDangMo > 0 ? 'cam' : 'luc'}
                  icon={<ShieldAlert aria-hidden="true" />}
                  note={`RFI ảnh hưởng chi phí: ${data.tongHop.hoiDap.coAnhHuongChiPhi} · tiến độ: ${data.tongHop.hoiDap.coAnhHuongTienDo}`}
                />
                <HeadlineStat
                  label="Đã hoàn tất"
                  value={data.tongHop.tongDaXong}
                  accent="luc"
                  icon={<CheckCircle2 aria-hidden="true" />}
                  note={`Đề trình cần trình lại: ${data.tongHop.deTrinh.canTrinhLai}`}
                />
              </HeadlineRow>

              <Card title={`Danh sách phiếu quá hạn (${data.tongHop.tongQuaHan})`}>
                <DataTable
                  caption="Danh sách phiếu quá hạn"
                  columns={overdueColumns}
                  rows={data.quaHan}
                  rowKey={(r) => `${r.loai}-${r.id}`}
                  rowTone={() => 'loi'}
                  empty={{
                    title: 'Không có hồ sơ kỹ thuật quá hạn.',
                    hint: 'Mọi tồn tại, hỏi đáp kỹ thuật và đề trình đang chờ đều còn trong hạn.',
                  }}
                />
              </Card>

              <Card title={`Xu hướng theo tuần (${data.soTuan} tuần gần nhất)`}>
                <AreaLineChart
                  title="Xu hướng mở mới, đã đóng và tồn đọng theo tuần"
                  categories={trend.categories}
                  series={trend.series}
                  valueFormat="count"
                  unit="phiếu"
                  empty={{
                    title: 'Chưa có số liệu xu hướng theo tuần.',
                    hint: 'Khi có tồn tại, RFI hoặc đề trình trong phạm vi xem, đường xu hướng sẽ hiện ở đây.',
                  }}
                />
              </Card>

              <div className="ui-tq-luoi-3">
                <Card
                  title="Tồn tại theo trạng thái"
                  actions={
                    projectId ? (
                      <ButtonLink variant="chu" small href={href(`du-an/${projectId}/hien-truong/ton-tai`)}>
                        Mở tồn tại
                      </ButtonLink>
                    ) : undefined
                  }
                >
                  <DonutChart
                    title="Tồn tại hiện trường theo trạng thái"
                    centerLabel="Tổng tồn tại"
                    centerValue={data.tongHop.tonTai.tong}
                    unit="phiếu"
                    segments={statusSegments(data.theoTrangThai.tonTai)}
                    empty={{ title: 'Chưa có tồn tại nào.' }}
                  />
                </Card>

                <Card
                  title="RFI theo trạng thái"
                  actions={
                    projectId ? (
                      <ButtonLink variant="chu" small href={href(`du-an/${projectId}/hien-truong/hoi-dap`)}>
                        Mở hỏi đáp
                      </ButtonLink>
                    ) : undefined
                  }
                >
                  <DonutChart
                    title="Hỏi đáp kỹ thuật theo trạng thái"
                    centerLabel="Tổng RFI"
                    centerValue={data.tongHop.hoiDap.tong}
                    unit="phiếu"
                    segments={statusSegments(data.theoTrangThai.hoiDap)}
                    empty={{ title: 'Chưa có phiếu hỏi đáp nào.' }}
                  />
                </Card>

                <Card
                  title="Đề trình theo trạng thái"
                  actions={
                    projectId ? (
                      <ButtonLink variant="chu" small href={href(`du-an/${projectId}/hien-truong/de-trinh`)}>
                        Mở đề trình
                      </ButtonLink>
                    ) : undefined
                  }
                >
                  <DonutChart
                    title="Đề trình hồ sơ theo trạng thái"
                    centerLabel="Tổng đề trình"
                    centerValue={data.tongHop.deTrinh.tong}
                    unit="phiếu"
                    segments={statusSegments(data.theoTrangThai.deTrinh)}
                    empty={{ title: 'Chưa có đề trình nào.' }}
                  />
                </Card>
              </div>

              <Card title="Theo đơn vị chịu trách nhiệm">
                {unitBars.length > 0 && (
                  <HorizontalBarChart
                    title="Đơn vị đang giữ nhiều hồ sơ kỹ thuật nhất"
                    items={unitBars}
                    valueFormat="count"
                    unit="phiếu đang mở"
                    barColor="chinh"
                  />
                )}
                <DataTable
                  caption="Bảng hồ sơ kỹ thuật theo đơn vị chịu trách nhiệm"
                  columns={unitColumns}
                  rows={data.theoDonVi}
                  rowKey={(r) => r.khoa}
                  rowTone={(r) => (r.quaHan > 0 ? 'loi' : undefined)}
                  empty={{
                    title: 'Chưa có dữ liệu theo đơn vị chịu trách nhiệm.',
                    hint: 'Các tồn tại, RFI và đề trình không bị hủy sẽ được tổng hợp theo đơn vị tại đây.',
                  }}
                />
              </Card>

              <Card title="Theo hạng mục hoặc lý trình">
                {locationBars.length > 0 && (
                  <HorizontalBarChart
                    title="Hạng mục, lý trình có nhiều hồ sơ đang mở nhất"
                    items={locationBars}
                    valueFormat="count"
                    unit="phiếu đang mở"
                    barColor="cho"
                  />
                )}
                <DataTable
                  caption="Bảng hồ sơ kỹ thuật theo hạng mục hoặc lý trình"
                  columns={locationColumns}
                  rows={data.theoHangMucLyTrinh}
                  rowKey={(r) => r.khoa}
                  rowTone={(r) => (r.quaHan > 0 ? 'loi' : undefined)}
                  empty={{
                    title: 'Chưa có dữ liệu theo hạng mục hoặc lý trình.',
                    hint: 'Gắn hạng mục hoặc ghi lý trình (Km1+250) trên tồn tại, RFI, đề trình để theo dõi điểm tắc trên tuyến.',
                  }}
                />
              </Card>

              {!projectId && data.theoDuAn.length > 0 && (
                <Collapsible title={`Tổng hợp theo từng dự án (${data.theoDuAn.length})`} defaultOpen>
                  <DataTable
                    caption="Bảng hồ sơ kỹ thuật theo dự án"
                    columns={projectColumns}
                    rows={data.theoDuAn}
                    rowKey={(r) => r.duAnId}
                    rowTone={(r) => (r.quaHan > 0 ? 'loi' : undefined)}
                  />
                </Collapsible>
              )}
            </>
          );
        }}
      </Status>
    </section>
  );
}
