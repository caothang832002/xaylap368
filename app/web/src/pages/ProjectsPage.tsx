// Màn hình 6.1: danh sách dự án → chi tiết dự án (gói thầu, hợp đồng, nhân sự chủ chốt).
// GD-13 (docs/60 mục 15.8): trang chi tiết có thanh bước vòng đời, bố cục hai cột và thẻ tab.
// GD-2 (docs/60 mục 3): trang danh sách và trang chi tiết dùng bộ thành phần chung (đầu trang, ô số liệu, thẻ, bảng, ô trống).
import { useEffect, useState } from 'react';
import { ClipboardCheck, FileText, Landmark, NotebookPen, Users, Wallet } from 'lucide-react';
import { api } from '../api';
import { ApprovalInboxTile } from '../approvals/ApprovalInboxTile';
import { Badge, Status, canDo, useLoad, Warnings, type CheckView, type Me } from '../components/common';
import { Avatar, Breadcrumb, Button, ButtonLink, Card, DataTable, EmptyState, HEALTH_TEXT, HealthDot, HealthPanel, Kpi, KpiRow, LifecycleSteps, Notice, PageHeader, TabButtons, tabPanelProps, type Column, type HealthColor, type LifecycleData } from '../components/ui';
import { filterByHealth, useProjectHealthMap, type ProjectHealthList } from '../projects/health-model';
import { PhaseBadge, usePhaseNames } from '../projects/PhaseBadge';
import { SaveProjectAsTemplate } from './ProjectTemplatePage';
import { formatDate, formatMoney, label } from '../format';
import { UpcomingMovesCard } from './DispatchPage';
import { href } from '../router';
import { ContractCreateForm, goTo, PersonnelCreateForm, ProjectCreateForm } from './CreateForms';
import { ProjectMeetingsCard } from './MeetingBlocks';
import { ProjectSetupCard } from './ProjectSetupCard';
import { SiteLocationCard } from '../evidence/SiteLocationCard';
import { ProjectSafetyKpis } from './SafetyPage';
import { EMPTY_UNIT_FILTER, unitFilterParams, type UnitFilter } from '../org/model';
import { ProjectRegionCard, RegionFilter } from '../org/RegionFilter';
import { readOverviewFilters, syncOverviewFilters } from '../overview/filter-url';

interface Project {
  id: string;
  code: string;
  name: string;
  location: string | null;
  fundingSource: string | null;
  workGrade: string | null;
  investor?: { name: string } | null;
  /** M26-3: mã giai đoạn trong cấu hình khởi tạo dự án (có thể không có). */
  phaseCode?: string | null;
  /** M32-3: khu vực, đội thi công của dự án. */
  regionUnitId?: string | null;
  teamUnitId?: string | null;
  /** PL-48: mã định danh trên hệ thống quốc gia, nếu đã nhập. */
  stateIdCode?: string | null;
}

// GD-15 (docs/60 mục 15.9): chấm đèn sức khỏe cạnh tên dự án (máy chủ tính); `den` lọc danh sách theo màu đèn tổng (từ dải đèn Tổng quan).
export function ProjectsPage({ den = null }: { den?: HealthColor | null } = {}) {
  const lights = useProjectHealthMap();
  const phaseNames = usePhaseNames();
  // M32-4 (docs/67 mục 6.6): bộ lọc Khu vực, Đội — máy chủ chỉ thu hẹp trong phạm vi người xem.
  // Issue #52 X16: mở từ dải đèn của Tổng quan thì đọc Giai đoạn, Khu vực, Đội từ địa chỉ trang (?giaiDoan=…&khuVucId=…&doiId=…),
  // để danh sách khớp số dự án trên đèn; đổi bộ lọc ở đây thì ghi lại lên địa chỉ (tải lại, gửi đường dẫn vẫn giữ).
  const [initial] = useState(() => readOverviewFilters(typeof window === 'undefined' ? '' : window.location.hash));
  const [unitFilter, setUnitFilter] = useState<UnitFilter>(initial.unit ?? EMPTY_UNIT_FILTER);
  const [phase, setPhase] = useState(initial.phase);
  useEffect(() => syncOverviewFilters({ phase, unit: unitFilter }), [phase, unitFilter]);
  const query = new URLSearchParams(unitFilterParams(unitFilter)).toString();
  const state = useLoad(() => api.get<Project[]>(`/du-an${query ? `?${query}` : ''}`), [query]);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canOpenTemplates = Boolean(me.data && (canDo(me.data, 'DU_AN_MAU_SUA', 'BAT_KY') || canDo(me.data, 'DU_AN_SUA', 'BAT_KY')));
  const canImportOpening = Boolean(me.data && canDo(me.data, 'SO_DAU_KY_NHAP', 'BAT_KY'));
  const dotOf = (projectId: string) => {
    const h = lights.get(projectId);
    return h ? (
      <>
        {' '}
        <HealthDot mau={h.tong.mau} title={`Sức khỏe dự án: ${HEALTH_TEXT[h.tong.mau]} — ${h.tong.lyDo.join(' ')}`} />
      </>
    ) : null;
  };
  const columns: Column<Project>[] = [
    { key: 'ma', header: 'Mã', render: (p) => <a href={href(`du-an/${p.id}`)}>{p.code}</a> },
    // GD-8: vòng chữ viết tắt màu ổn định theo dự án; nhãn viên thuốc cho giai đoạn khi có.
    { key: 'ten', header: 'Tên dự án', wide: true, render: (p) => (
        <>
          <Avatar name={p.name} seed={p.id} size="sm" decorative /> {p.name}
          {dotOf(p.id)}
        </>
      ),
    },
    { key: 'gd', header: 'Giai đoạn', render: (p) => (p.phaseCode ? <PhaseBadge code={p.phaseCode} names={phaseNames} /> : '—') },
    { key: 'cdt', header: 'Chủ đầu tư', render: (p) => p.investor?.name ?? '—' },
    { key: 'von', header: 'Nguồn vốn', render: (p) => label(p.fundingSource) },
    // GL-7: mã danh mục hiện nhãn tiếng Việt (DAC_BIET → "Đặc biệt").
    { key: 'cap', header: 'Cấp công trình', render: (p) => label(p.workGrade) },
  ];
  return (
    <section>
      <PageHeader
        title="Dự án"
        actions={canOpenTemplates || canImportOpening ? (
          <>
            {canOpenTemplates && <ButtonLink href={href('du-an-mau')} variant="phu">Tạo từ mẫu</ButtonLink>}
            {/* M32-16d: nhập số liệu đầu kỳ nhiều dự án từ tệp Excel — kế toán, kế toán trưởng. */}
            {canImportOpening && <ButtonLink href={href('so-dau-ky/nhap-excel')} variant="phu">Nhập số đầu kỳ từ Excel</ButtonLink>}
          </>
        ) : undefined}
      />
      {/* M14-3b: ô "Chờ tôi duyệt" trên trang chủ điện thoại. */}
      <ApprovalInboxTile />
      <ProjectCreateForm onCreated={(p) => goTo(`du-an/${p.id}`)} />
      <RegionFilter row value={unitFilter} onChange={setUnitFilter} />
      <Status state={state}>
        {(all) => {
          const inPhase = phase ? all.filter((p) => p.phaseCode === phase) : all;
          const projects = filterByHealth(inPhase, lights, den);
          return (
          <>
            {den && (
              <Notice tone="tin">
                Đang lọc các dự án có đèn sức khỏe "{HEALTH_TEXT[den]}" ({projects.length}/{all.length} dự án
                {unitFilter.khuVucId || unitFilter.doiId ? ' trong khu vực, đội đang chọn' : ''}). <a href={href('du-an')}>Xem tất cả dự án</a>
              </Notice>
            )}
            {phase && (
              <Notice tone="tin">
                Chỉ hiện dự án ở giai đoạn <PhaseBadge code={phase} names={phaseNames} /> (lọc từ Tổng quan). <Button variant="chu" small onClick={() => setPhase('')}>Bỏ lọc giai đoạn</Button>
              </Notice>
            )}
            <KpiRow>
              <Kpi label="Tổng số dự án" value={projects.length} tone="tin" icon={<Landmark />} />
              <Kpi label="Chủ đầu tư" value={new Set(projects.map((p) => p.investor?.name).filter(Boolean)).size} tone="dat" icon={<Users />} note="Số chủ đầu tư khác nhau" />
            </KpiRow>
          {/* GD-19: cột giai đoạn chỉ hiện khi có dự án đã được phân giai đoạn (không để cả cột "—"). */}
          <DataTable caption="Danh sách dự án" columns={projects.some((p) => p.phaseCode) ? columns : columns.filter((c) => c.key !== 'gd')} rows={projects} rowKey={(p) => p.id} empty={den ? { title: 'Không có dự án nào mang đèn này.', hint: 'Đèn được tính lại mỗi lần mở trang.' } : { title: 'Bạn chưa được giao dự án nào.', hint: 'Dự án hiện ở đây khi quản trị giao cho bạn, hoặc khi bạn lập dự án mới.' }} />
          </>
          );
        }}
      </Status>
    </section>
  );
}

interface ProjectDetail extends Project {
  investmentDecisionDate: string | null;
  pmu: { name: string } | null;
  supervisor: { name: string } | null;
  bidPackages: { id: string; code: string; name: string; hsmtIssuedDate: string | null; bidClosingDate: string | null }[];
  /** M22-6: tâm và bán kính công trường để kiểm vị trí ảnh hiện trường. */
  siteLatitude?: string | null;
  siteLongitude?: string | null;
  siteRadiusM?: number | null;
  /** GD-13: các bước vòng đời do máy chủ tính từ giai đoạn dự án và cấu hình `vongDoiDuAn`. */
  vongDoi?: LifecycleData | null;
}

interface ContractRow {
  id: string;
  number: string;
  direction: string;
  signedDate: string;
  value: string;
  regimeStatus: string;
  partyA: { name: string };
  partyB: { name: string };
}

interface Person {
  id: string;
  personName: string;
  role: string;
  certGrade: string | null;
  certExpiry: string | null;
  requiredGrade: string | null;
  assessment: string;
  canhBao: CheckView[];
}

type DetailTab = 'tong-quan' | 'hop-dong' | 'nhan-su' | 'thong-tin';

const DETAIL_TABS: { id: DetailTab; label: string }[] = [
  { id: 'tong-quan', label: 'Tổng quan' },
  { id: 'hop-dong', label: 'Hợp đồng và gói thầu' },
  { id: 'nhan-su', label: 'Nhân sự chủ chốt' },
  { id: 'thong-tin', label: 'Thông tin dự án' },
];

// GD-13 (docs/60 mục 15.8): thanh bước vòng đời ở đầu trang (máy chủ trả `vongDoi`); bố cục hai cột —
// trái là thẻ tóm tắt và nút làm nhanh theo quyền, phải là các thẻ tab; dưới 900px xếp chồng.
export function ProjectDetailPage({ id, tab: routeTab }: { id: string; tab?: DetailTab }) {
  const project = useLoad(() => api.get<ProjectDetail>(`/du-an/${id}`), [id]);
  const phaseNames = usePhaseNames();
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const [saveOpen, setSaveOpen] = useState(false);
  const [tab, setTab] = useState<DetailTab>(routeTab ?? 'tong-quan');
  // KT-VT-2 (issue #53): địa chỉ `du-an/<mã>/hop-dong` (mục menu Hợp đồng) mở sẵn thẻ Hợp đồng; đổi địa chỉ thì đổi thẻ theo.
  useEffect(() => setTab(routeTab ?? 'tong-quan'), [id, routeTab]);
  const canSaveTemplate = Boolean(me.data && canDo(me.data, 'DU_AN_MAU_SUA', id));
  const contracts = useLoad(() => api.get<ContractRow[]>(`/du-an/${id}/hop-dong`), [id]);
  const people = useLoad(() => api.get<Person[]>(`/du-an/${id}/nhan-su`), [id]);
  const report = useLoad(() => api.get<{ tongGiaTri368: string }>(`/du-an/${id}/bao-cao/gia-tri`), [id]);
  // GD-15: đèn tổng và 4 đèn thành phần của dự án (đèn không được xem trả null). Lỗi thì không hiện khối đèn.
  const health = useLoad(() => api.get<ProjectHealthList>(`/tong-quan/den-suc-khoe?duAnId=${encodeURIComponent(id)}`).catch(() => null), [id]);

  const contractColumns: Column<ContractRow>[] = [
    { key: 'so', header: 'Số hợp đồng', render: (c) => <a href={href(`hop-dong/${c.id}`)}>{c.number}</a> },
    { key: 'chieu', header: 'Chiều', render: (c) => label(c.direction) },
    { key: 'a', header: 'Bên giao', wide: true, render: (c) => c.partyA.name },
    { key: 'b', header: 'Bên nhận', wide: true, render: (c) => c.partyB.name },
    { key: 'ngay', header: 'Ngày ký', render: (c) => formatDate(c.signedDate) },
    { key: 'gia', header: 'Giá trị (đồng)', numeric: true, render: (c) => formatMoney(c.value) },
    { key: 'qd', header: 'Quy định áp dụng', render: (c) => <Badge code={c.regimeStatus} /> },
  ];

  return (
    <section>
      <Status state={project}>
        {(p) => (
          <>
            <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: p.code }]} />
            <PageHeader title={p.name} />
            <LifecycleSteps data={p.vongDoi} />
            <HealthPanel health={health.data?.duAn?.find((r) => r.duAnId === id)?.den} />
            {saveOpen && <SaveProjectAsTemplate projectId={id} projectCode={p.code} projectName={p.name} onClose={() => setSaveOpen(false)} />}
            <div className="ui-du-an-hai-cot">
              <aside className="ui-du-an-trai" aria-label="Tóm tắt dự án">
                <Card title="Tóm tắt">
                  <dl className="ui-thong-tin">
                    <dt>Mã dự án</dt>
                    <dd>{p.code}</dd>
                    <dt>Giai đoạn</dt>
                    <dd>{p.phaseCode ? <PhaseBadge code={p.phaseCode} names={phaseNames} /> : '—'}</dd>
                    <dt>Chủ đầu tư</dt>
                    <dd>{p.investor?.name ?? '—'}</dd>
                    <dt>Địa điểm</dt>
                    <dd>{p.location ?? '—'}</dd>
                    <dt>Mã định danh quốc gia</dt>
                    <dd>{p.stateIdCode ?? '—'}</dd>
                  </dl>
                </Card>
                <Card title="Làm nhanh">
                  <div className="ui-lam-nhanh">
                    <ButtonLink href={href(`du-an/${id}/nhat-ky`)} icon={<NotebookPen />}>
                      Nhật ký thi công
                    </ButtonLink>
                    <ButtonLink href={href(`du-an/${id}/nghiem-thu`)} variant="phu" icon={<ClipboardCheck />}>
                      Nghiệm thu
                    </ButtonLink>
                    {/* M32-16b: số liệu đầu kỳ khi chuyển sang phần mềm — kế toán, kế toán trưởng, người xem dòng tiền. */}
                    {me.data && ['SO_DAU_KY_NHAP', 'SO_DAU_KY_DUYET', 'DONG_TIEN_XEM'].some((q) => canDo(me.data!, q, id)) && (
                      <ButtonLink href={href(`du-an/${id}/so-dau-ky`)} variant="phu">Số liệu đầu kỳ</ButtonLink>
                    )}
                    {canSaveTemplate && <Button variant="phu" onClick={() => setSaveOpen(true)}>Lưu dự án này thành mẫu</Button>}
                  </div>
                </Card>
              </aside>
              <div className="ui-du-an-phai">
                <TabButtons items={DETAIL_TABS} active={tab} onChange={setTab} label="Nội dung dự án" idPrefix="du-an" />
                <div {...tabPanelProps('du-an', tab)}>
                  {tab === 'tong-quan' && (
                    <>
                      <ProjectSetupCard projectId={id} />
                      <KpiRow>
                        <Kpi label="Giá trị của 368" value={report.data ? `${formatMoney(report.data.tongGiaTri368)} đ` : '…'} note="chỉ tính phần việc của 368" icon={<Wallet />} />
                        <Kpi label="Hợp đồng" value={contracts.data ? contracts.data.length : '…'} tone="tin" icon={<FileText />} />
                        <Kpi label="Gói thầu" value={p.bidPackages.length} tone="nhap" icon={<Landmark />} />
                        <Kpi label="Nhân sự chủ chốt" value={people.data ? people.data.length : '…'} tone={people.data?.some((m) => m.canhBao.length > 0) ? 'cho' : 'dat'} note={people.data?.some((m) => m.canhBao.length > 0) ? 'có cảnh báo cần xem' : undefined} icon={<Users />} />
                        {/* M23-10 (docs/56 mục 6.4): ô số ngày không tai nạn, tồn tại an toàn quá hạn — người xem an toàn của dự án. */}
                        {me.data && canDo(me.data, 'AN_TOAN_XEM', id) && <ProjectSafetyKpis projectId={id} />}
                      </KpiRow>
                      <ProjectMeetingsCard projectId={id} />
                      {/* M13-8b: máy, tổ, người sắp về – sắp đi trong 14 ngày (khối tự ẩn khi không xem được). */}
                      <UpcomingMovesCard projectId={id} />
                    </>
                  )}
                  {tab === 'hop-dong' && (
                    <>
                      <div className="ui-thanh">
                        <h2>Hợp đồng</h2>
                        <ButtonLink href={href(`du-an/${id}/ghep-nhan-giao`)} variant="phu" small>
                          Ghép nhận – giao
                        </ButtonLink>
                      </div>
                      <ContractCreateForm projectId={id} bidPackages={p.bidPackages} contracts={contracts.data ?? []} onCreated={(c) => goTo(`hop-dong/${c.id}`)} />
                      <Status state={contracts}>
                        {(rows) => <DataTable caption="Hợp đồng của dự án" columns={contractColumns} rows={rows} rowKey={(c) => c.id} empty={{ title: 'Dự án chưa có hợp đồng.', hint: 'Lập hợp đồng nhận thầu trước, rồi nhập BOQ từ Excel.' }} />}
                      </Status>
                      <Card title="Gói thầu">
                        {p.bidPackages.length === 0 ? (
                          <EmptyState title="Chưa có gói thầu." hint="Gói thầu được khai khi lập hoặc sửa thông tin dự án, trước khi gắn hợp đồng." />
                        ) : (
                          <ul>
                            {p.bidPackages.map((b) => (
                              <li key={b.id}>
                                <strong>{b.code}</strong> — {b.name} (phát hành HSMT {formatDate(b.hsmtIssuedDate)}, đóng thầu {formatDate(b.bidClosingDate)})
                              </li>
                            ))}
                          </ul>
                        )}
                      </Card>
                    </>
                  )}
                  {tab === 'nhan-su' && (
                    <>
                      <h2>Nhân sự chủ chốt</h2>
                      <PersonnelCreateForm projectId={id} onCreated={people.reload} />
                      <Status state={people}>
                        {(rows) =>
                          rows.length === 0 ? (
                            <EmptyState title="Chưa có nhân sự chủ chốt." hint="Thêm chỉ huy trưởng để phần mềm đối chiếu chứng chỉ và nhắc hạn." />
                          ) : (
                            <ul className="ui-ds-the">
                              {rows.map((m) => (
                                <li key={m.id} className="ui-the">
                                  <strong>{m.personName}</strong> — {label(m.role)} · chứng chỉ hạng {m.certGrade ?? '—'} (hạn {formatDate(m.certExpiry)}) · yêu cầu hạng {m.requiredGrade ?? '—'} ·{' '}
                                  <Badge code={m.assessment} />
                                  <Warnings checks={m.canhBao} />
                                </li>
                              ))}
                            </ul>
                          )
                        }
                      </Status>
                    </>
                  )}
                  {tab === 'thong-tin' && (
                    <>
                      <Card title="Thông tin dự án">
                        <dl className="ui-thong-tin">
                          <dt>Địa điểm</dt>
                          <dd>{p.location ?? '—'}</dd>
                          <dt>Mã định danh quốc gia</dt>
                          <dd>{p.stateIdCode ?? '—'}</dd>
                          <dt>Nguồn vốn</dt>
                          <dd>{label(p.fundingSource)}</dd>
                          <dt>Cấp công trình</dt>
                          <dd>{label(p.workGrade)}</dd>
                          <dt>Chủ đầu tư</dt>
                          <dd>{p.investor?.name ?? '—'}</dd>
                          <dt>Ban quản lý</dt>
                          <dd>{p.pmu?.name ?? '—'}</dd>
                          <dt>Tư vấn giám sát</dt>
                          <dd>{p.supervisor?.name ?? '—'}</dd>
                          <dt>Ngày quyết định đầu tư</dt>
                          <dd>{formatDate(p.investmentDecisionDate)}</dd>
                          <dt>Giá trị của 368</dt>
                          <dd>{report.data ? `${formatMoney(report.data.tongGiaTri368)} đồng` : '…'}</dd>
                        </dl>
                      </Card>
                      {/* M32-4 (docs/67 mục 6.6): khu vực, đội của dự án. */}
                      <ProjectRegionCard key={`${p.regionUnitId ?? ''}-${p.teamUnitId ?? ''}`} projectId={id} me={me.data} current={{ khuVucId: p.regionUnitId ?? null, doiId: p.teamUnitId ?? null }} onChange={project.reload} />
                      {/* M22-6b: ô tọa độ và bán kính công trường (docs/55 mục 6.4). */}
                      <SiteLocationCard projectId={id} site={p} canEdit={Boolean(me.data && canDo(me.data, 'DU_AN_SUA', id))} onSaved={project.reload} />
                    </>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </Status>
    </section>
  );
}
