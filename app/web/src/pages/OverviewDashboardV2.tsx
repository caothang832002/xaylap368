// GD-7 (docs/60 mục 15; docs/46 TQ-1; docs/58 mục D): các khối biểu đồ và theo dõi 2.0 của Tổng quan lãnh đạo —
// phễu cơ hội dự thầu → nộp → trúng → ký, đường giá trị thực hiện và tiền thu theo tháng, vành khuyên dự án theo trạng
// thái, cột ngang công nợ theo chủ đầu tư, bảng dự án cập nhật gần đây, danh sách việc sắp đến hạn.
// Chỉ dùng API đọc đã có, không đổi cách tính số, tôn trọng che trường theo quyền.
import { overviewHref, receivablesHref, type OverviewFilters } from '../overview/filter-url';
import { useState } from 'react';
import { ApiError, api } from '../api';
import type { BidSummary } from '../bidding/model';
import { useLoad, usePermission } from '../components/common';
import {
  AreaLineChart,
  Avatar,
  formatCompactMoney,
  ButtonLink,
  Card,
  DataTable,
  DonutChart,
  DueTaskList,
  FunnelChart,
  HorizontalBarChart,
  StatusBadge,
  type Column,
} from '../components/ui';
import { formatDate, formatMoney, formatRateBp } from '../format';
import {
  buildBidFunnelStages,
  buildDueTaskItems,
  buildInvestorDebtBars,
  buildMonthlyTrendChart,
  buildProjectStatusDonut,
  buildProvinceBars,
  buildRecentProjects,
  type CompanyDebtReport,
  type CompanyOutputPlanReport,
  type PhaseCatalogItem,
  type ProjectListItem,
  type RecentProjectRow,
} from '../overview/dashboard-v2';
import type { Overview } from '../overview/model';
import { OverviewInsight } from '../overview/OverviewInsight';
import { ProvinceMap } from '../overview/ProvinceMap';
import type { OverviewSupplement } from '../overview/supplement-view';
import type { Board as ReminderBoard } from '../reminders/model';
import { href } from '../router';

type AuxResult<T> = { kind: 'ok'; data: T } | { kind: 'forbidden' } | { kind: 'unavailable' };

async function loadOptional<T>(path: string): Promise<AuxResult<T>> {
  try {
    return { kind: 'ok', data: await api.get<T>(path) };
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) return { kind: 'forbidden' };
    return { kind: 'unavailable' };
  }
}

const dong = (value: string) => `${formatMoney(value)} đ`;

export interface OverviewDashboardV2Props {
  overview: Overview;
  supplement: OverviewSupplement | null;
  supplementLoading: boolean;
  phases: readonly PhaseCatalogItem[];
  activePhase: string;
  onSelectPhase?: (phaseCode: string) => void;
  /** Bộ lọc đang chọn của Tổng quan (giai đoạn, khu vực, đội) để đường dẫn sang thẻ khác giữ nguyên. */
  filters?: OverviewFilters;
}

export function OverviewDashboardV2({
  overview,
  supplement,
  supplementLoading,
  phases,
  activePhase,
  onSelectPhase,
  filters,
}: OverviewDashboardV2Props) {
  // Issue #52 X16: đường dẫn sang thẻ khác của Tổng quan (đèn đỏ, "Xem thi công") giữ bộ lọc đang chọn.
  const thiCongHref = overviewHref('thi-cong', filters ?? { phase: activePhase ?? '', unit: { khuVucId: '', doiId: '' } });
  // GY-0004: "Xem theo dự án" của khối công nợ mở bảng còn phải thu theo dự án, giữ bộ lọc đang chọn.
  const debtByProjectHref = receivablesHref(filters ?? { phase: activePhase ?? '', unit: { khuVucId: '', doiId: '' } });
  const year = Number(overview.ngay.slice(0, 4)) || new Date().getUTCFullYear();
  const canAsk = usePermission('TRO_LY_HOI', 'BAT_KY');
  const bidsState = useLoad(() => loadOptional<BidSummary[]>('/dau-thau/co-hoi'), []);
  const projectsState = useLoad(() => loadOptional<ProjectListItem[]>('/du-an'), []);
  const debtState = useLoad(() => loadOptional<CompanyDebtReport>('/cong-no'), []);
  const remindersState = useLoad(() => loadOptional<ReminderBoard>('/nhac-han'), []);
  const outputPlanState = useLoad(() => loadOptional<CompanyOutputPlanReport>(`/san-luong/cong-ty?nam=${year}`), [year]);

  // Đánh dấu cục bộ khi lãnh đạo rà soát việc sắp đến hạn trong phiên (chỉ đọc, không gọi API ghi).
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const checkedSet = new Set(checkedIds);
  const toggleTask = (id: string, completed: boolean) => {
    setCheckedIds((prev) => (completed ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((item) => item !== id)));
  };

  // Issue #52 mục 02: công nợ và nhắc hạn luôn lọc theo đúng tập dự án của bảng tổng quan (đã áp Giai đoạn, Khu vực, Đội).
  // Tập rỗng nghĩa là không dự án nào khớp bộ lọc — không hiện gì, không quay về "tất cả".
  const allowedProjectIds: ReadonlySet<string> = new Set(overview.duAn.map((p) => p.duAnId));
  const singleProjectId = overview.duAn.length === 1 ? overview.duAn[0]!.duAnId : null;

  const projectList = projectsState.data?.kind === 'ok' && Array.isArray(projectsState.data.data) ? projectsState.data.data : null;
  const bids = bidsState.data?.kind === 'ok' && Array.isArray(bidsState.data.data) ? bidsState.data.data : [];
  const debt = debtState.data?.kind === 'ok' ? debtState.data.data : null;
  const reminderBoard = remindersState.data?.kind === 'ok' ? remindersState.data.data : null;
  const outputPlan = outputPlanState.data?.kind === 'ok' ? outputPlanState.data.data : null;

  const funnelStages = buildBidFunnelStages(bids);
  const monthlyChart = buildMonthlyTrendChart(supplement, outputPlan, singleProjectId, allowedProjectIds);
  const donut = buildProjectStatusDonut(overview.duAn, projectList, phases, thiCongHref);
  const investorDebtBars = buildInvestorDebtBars(debt, allowedProjectIds, undefined, debtByProjectHref);
  const recentProjects = buildRecentProjects(overview.duAn, projectList, supplement?.nhatKy.duAn, phases);
  const provinceBars = buildProvinceBars(overview.theoTinh);
  const dueTasks = buildDueTaskItems(reminderBoard, overview.duAn, allowedProjectIds, checkedSet);

  const recentColumns: Column<RecentProjectRow>[] = [
    {
      key: 'du-an',
      header: 'Dự án',
      wide: true,
      // GD-9: dòng gọn kiểu bảng điều khiển — vòng chữ viết tắt, mã đậm, tên một dòng (rê chuột xem đủ tên và chủ đầu tư).
      render: (r) => (
        <span className="tq-du-an-dong" title={[`${r.ma} — ${r.ten}`, r.chuDauTu].filter(Boolean).join('\n')}>
          <Avatar name={r.ten} seed={r.ma} size="sm" decorative />
          <span className="tq-du-an-chu">
            <a href={href(`du-an/${r.duAnId}`)}>{r.ma}</a>
            <span className="tq-du-an-ten">{r.ten}</span>
          </span>
        </span>
      ),
    },
    {
      key: 'trang-thai',
      header: 'Trạng thái',
      render: (r) => (
        <>
          <StatusBadge tone={r.giaiDoanTone}>{r.giaiDoanTen}</StatusBadge>
          {r.canChuY && r.giaiDoanMa && (
            <>
              {' '}
              <StatusBadge tone="cho">Cần chú ý</StatusBadge>
            </>
          )}
        </>
      ),
    },
    {
      key: 'gia-tri',
      header: 'Giá trị HĐ 368',
      numeric: true,
      // GD-9: số rút gọn cho vừa thẻ; số đầy đủ trong chú thích rê chuột và nhãn đọc.
      render: (r) => (
        <a href={href(`du-an/${r.duAnId}`)} title={dong(r.giaTriHopDong368)} aria-label={`Giá trị hợp đồng 368: ${dong(r.giaTriHopDong368)}`}>
          {formatCompactMoney(r.giaTriHopDong368)}
        </a>
      ),
    },
    {
      key: 'tien-do',
      header: 'Tiến độ',
      numeric: true,
      render: (r) =>
        r.tienDoThucTePhanVan === null ? (
          <span className="ui-chu-phu">chưa có</span>
        ) : (
          <a href={href(`du-an/${r.duAnId}/tien-do`)}>{formatRateBp(r.tienDoThucTePhanVan)}</a>
        ),
    },
    {
      key: 'nhat-ky',
      header: 'Nhật ký gần nhất',
      render: (r) =>
        r.nhatKyNgay && r.nhatKyNhan ? (
          <a href={href(`du-an/${r.duAnId}/nhat-ky/lich`)}>
            {formatDate(r.nhatKyNgay)}{' '}
            <StatusBadge tone={r.nhatKyTone}>{r.nhatKyNhan}</StatusBadge>
          </a>
        ) : (
          <span className="ui-chu-phu">Chưa có trong kỳ</span>
        ),
    },
  ];

  const todayIso = overview.ngay.slice(0, 10);

  return (
    <div className="ui-tq-20" aria-label="Biểu đồ và theo dõi tổng quan lãnh đạo">
      {/* Hàng 1: Đường giá trị thực hiện & tiền thu theo tháng + Vành khuyên dự án theo trạng thái */}
      <div className="ui-tq-luoi-chinh">
        <Card
          title="Giá trị thực hiện và tiền thu theo tháng"
          actions={
            <ButtonLink href={thiCongHref} variant="chu" small>
              Xem thi công
            </ButtonLink>
          }
        >
          {supplementLoading && !supplement ? (
            <AreaLineChart title="Giá trị thực hiện và tiền thu theo tháng" categories={[]} series={[]} loading />
          ) : supplement && supplement.dongTien === null ? (
            <p className="ui-chu-phu">không được xem</p>
          ) : monthlyChart ? (
            <>
              <div className="ui-tq-tom-tat">
                {monthlyChart.currentMonthOutput !== null && (
                  <span>
                    Sản lượng thực hiện tháng {monthlyChart.currentMonthLabel}: <strong>{dong(monthlyChart.currentMonthOutput)}</strong>
                  </span>
                )}
                {monthlyChart.currentMonthAccepted !== null && (
                  <span>
                    Nghiệm thu tháng {monthlyChart.currentMonthLabel}: <strong>{dong(monthlyChart.currentMonthAccepted)}</strong>
                  </span>
                )}
              </div>
              <AreaLineChart
                title="Giá trị thực hiện và tiền thu theo tháng"
                categories={monthlyChart.categories}
                series={monthlyChart.series}
                valueFormat="money"
                empty={{
                  title: 'Chưa có số liệu dòng tiền theo tháng.',
                  hint: 'Số liệu lấy từ sổ thu chi 12 tháng gần nhất và kế hoạch sản lượng đã duyệt.',
                }}
              />
              <p className="ui-chu-phu ui-chu-nho">
                Tiền thu – chi lấy từ dòng tiền thực tế 12 tháng; kế hoạch sản lượng theo tháng từ tổng hợp kế hoạch sản lượng 368 đã duyệt. Bấm điểm để mở nguồn.
                {monthlyChart.hasOutputPlan && monthlyChart.planScope === 'theo-du-an-dang-xem' && ` Kế hoạch sản lượng cộng theo ${overview.duAn.length} dự án đang xem (cùng bộ lọc vùng, đội, giai đoạn).`}
                {monthlyChart.hasOutputPlan && monthlyChart.planScope === 'toan-cong-ty' && ' Kế hoạch sản lượng là số toàn công ty, chưa lọc theo vùng, đội, giai đoạn.'}
              </p>
            </>
          ) : (
            <AreaLineChart
              title="Giá trị thực hiện và tiền thu theo tháng"
              categories={[]}
              series={[]}
              empty={{
                title: 'Chưa có dữ liệu dòng tiền theo tháng.',
                hint: 'Cần có bút toán thu chi hoặc kế hoạch sản lượng được duyệt.',
              }}
            />
          )}
        </Card>

        <Card
          title="Dự án theo trạng thái"
          actions={
            <ButtonLink href={href('du-an')} variant="chu" small>
              Mở danh sách dự án
            </ButtonLink>
          }
        >
          <DonutChart
            title="Dự án theo trạng thái"
            centerLabel="Tổng dự án"
            unit="dự án"
            segments={donut.segments}
            loading={projectsState.loading && overview.duAn.length === 0}
            onSelect={
              donut.mode === 'giai-doan' && onSelectPhase
                ? (seg) => {
                    if (seg.key !== 'CHUA_PHAN_LOAI') onSelectPhase(seg.key);
                  }
                : undefined
            }
            empty={{
              title: 'Chưa có dự án nào.',
              hint: 'Các dự án bạn được xem sẽ hiện cơ cấu theo giai đoạn hoặc tình trạng ở đây.',
            }}
          />
          <p className="ui-chu-phu ui-chu-nho">
            {donut.mode === 'giai-doan'
              ? 'Phân theo giai đoạn dự án đang cấu hình. Bấm một nhóm để lọc hoặc mở danh sách dự án.'
              : 'Phân theo tình trạng theo dõi của các dự án bạn được xem. Bấm một nhóm để mở danh sách gốc.'}
          </p>
        </Card>
      </div>

      {/* GD-14: Dự án theo tỉnh (máy chủ cộng giá trị hợp đồng 368 theo tỉnh) + Nhận định của trợ lý cạnh biểu đồ */}
      <div className="ui-tq-luoi-chinh">
        <Card
          title="Dự án theo tỉnh"
          actions={
            <ButtonLink href={href('du-an')} variant="chu" small>
              Mở danh sách dự án
            </ButtonLink>
          }
        >
          {/* GD-14b: bản đồ tô màu theo tỉnh (có Hoàng Sa, Trường Sa) cạnh bảng xếp hạng */}
          <div className="tq-tinh-luoi">
            {overview.theoTinh && <ProvinceMap ranking={overview.theoTinh} />}
            <HorizontalBarChart
              title="Giá trị hợp đồng 368 theo tỉnh"
              items={provinceBars}
              valueFormat="money"
              empty={{
                title: 'Chưa có dự án để xếp hạng theo tỉnh.',
                hint: 'Chọn tỉnh, thành phố ở trang dự án, hoặc ghi tỉnh trong ô Địa điểm (ví dụ "…, tỉnh Nghệ An").',
              }}
            />
          </div>
          <p className="ui-chu-phu ui-chu-nho">
            Xếp theo giá trị hợp đồng phần việc của 368 (cùng số với bảng dự án). Tỉnh lấy từ ô Tỉnh, thành phố của dự án; dự án chưa
            chọn thì đọc từ ô Địa điểm
            {overview.theoTinh && overview.theoTinh.soDuAnChuaRoTinh > 0
              ? `; ${overview.theoTinh.soDuAnChuaRoTinh} dự án chưa ghi tỉnh nằm ở nhóm "Chưa rõ tỉnh".`
              : '.'}
          </p>
        </Card>

        <Card title="Nhận định của trợ lý">
          {canAsk ? <OverviewInsight projectId={singleProjectId} /> : <p className="ui-chu-phu">Tài khoản này chưa được mở trợ lý.</p>}
        </Card>
      </div>

      {/* Hàng 2: Phễu cơ hội dự thầu → nộp → trúng → ký + Cột ngang công nợ theo chủ đầu tư */}
      <div className="ui-tq-luoi-2">
        <Card
          title="Phễu cơ hội dự thầu"
          // Rà soát 23/12: người không được xem đấu thầu thì không có nút (trước đây bấm vào gặp trang báo thiếu quyền).
          actions={
            bidsState.data?.kind === 'ok' ? (
              <ButtonLink href={href('dau-thau')} variant="chu" small>
                Mở đấu thầu
              </ButtonLink>
            ) : undefined
          }
        >
          {bidsState.loading && !bidsState.data ? (
            <FunnelChart title="Phễu cơ hội dự thầu" stages={[]} unit="gói" loading />
          ) : bidsState.data?.kind === 'forbidden' ? (
            <p className="ui-chu-phu">không được xem</p>
          ) : (
            <>
              <FunnelChart
                title="Phễu cơ hội dự thầu"
                stages={funnelStages}
                unit="gói"
                empty={{
                  title: 'Chưa có cơ hội dự thầu nào.',
                  hint: 'Các cơ hội từ theo dõi → nộp hồ sơ → trúng thầu → chuyển dự án sẽ hiện ở đây.',
                }}
              />
              <p className="ui-chu-phu ui-chu-nho">
                Tổng hợp tích lũy theo danh sách cơ hội dự thầu (bỏ gói hủy). Bước cuối là gói trúng đã chuyển sang dự án để ký hợp đồng.
              </p>
            </>
          )}
        </Card>

        <Card
          title="Công nợ phải thu theo chủ đầu tư"
          actions={
            <ButtonLink href={debtByProjectHref} variant="chu" small>
              Xem theo dự án
            </ButtonLink>
          }
        >
          {debtState.loading && !debtState.data ? (
            <HorizontalBarChart title="Công nợ phải thu theo chủ đầu tư" items={[]} loading />
          ) : debtState.data?.kind === 'forbidden' ? (
            <p className="ui-chu-phu">không được xem</p>
          ) : (
            <>
              <HorizontalBarChart
                title="Công nợ phải thu theo chủ đầu tư"
                items={investorDebtBars}
                valueFormat="money"
                empty={{
                  title: 'Chưa có công nợ phải thu còn lại.',
                  hint: 'Chỉ tính phần việc của 368 trên các hợp đồng nhận thầu bạn được xem dòng tiền.',
                }}
              />
              <p className="ui-chu-phu ui-chu-nho">
                Phần của 368 theo báo cáo công nợ; thanh đỏ là chủ đầu tư có khoản quá hạn thanh toán. Bấm thanh để mở sổ công nợ.
              </p>
            </>
          )}
        </Card>
      </div>

      {/* Hàng 3: Bảng dự án cập nhật gần đây + Danh sách việc sắp đến hạn */}
      <div className="ui-tq-luoi-chinh">
        <Card
          title="Dự án cập nhật gần đây"
          actions={
            <ButtonLink href={href('du-an')} variant="chu" small>
              Tất cả dự án
            </ButtonLink>
          }
        >
          <DataTable
            caption="Dự án cập nhật gần đây"
            columns={recentColumns}
            rows={recentProjects}
            rowKey={(r) => r.duAnId}
            rowTone={(r) => (r.canChuY ? 'cho' : undefined)}
            empty={{
              title: 'Chưa có dự án nào được giao cho bạn.',
              hint: 'Dự án có nhật ký thi công hoặc cập nhật mới nhất sẽ hiển thị ở đầu bảng.',
            }}
          />
        </Card>

        <Card
          title="Việc sắp đến hạn"
          actions={
            <ButtonLink href={href('nhac-han')} variant="chu" small>
              Trung tâm nhắc hạn
            </ButtonLink>
          }
        >
          <DueTaskList
            items={dueTasks}
            today={todayIso}
            loading={remindersState.loading && !remindersState.data}
            onToggle={toggleTask}
            ariaLabel="Việc sắp đến hạn trên tổng quan"
            empty={{
              title: 'Không có việc nào sắp đến hạn.',
              hint: 'Các hạn bảo lãnh, thanh toán, hóa đơn, nhật ký, nghiệm thu và mốc hợp đồng sẽ tự hiện ở đây.',
            }}
          />
          {dueTasks.length > 0 && (
            <p className="ui-chu-phu ui-chu-nho">
              Ô đánh dấu dùng để rà soát trong phiên làm việc này, không thay đổi trạng thái chứng từ gốc. Bấm tên việc để mở phiếu gốc.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
