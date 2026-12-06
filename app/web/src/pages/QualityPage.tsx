// M31-5 (docs/64 mục 6.1, 4.1, 4.5; PL-05, PL-77 — CANH_BAO, CHUA-DOI-CHIEU): trang Chất lượng của dự án — thẻ Hồ sơ hạng mục (cây hạng
// mục có số đếm và cờ, trang hồ sơ một hạng mục, tải gói hồ sơ) và thẻ Kế hoạch kiểm tra (bảng mục theo hạng mục với yêu cầu / đã làm /
// còn thiếu, áp mẫu cho hạng mục có xem trước, khung Luồng duyệt M14, chấp thuận điểm dừng và nút ghi nhận hộ).
// M31-6: thêm thẻ Phiếu kiểm tra (QualityInspections.tsx) và Thí nghiệm (QualityTests.tsx).
// M31-7: thêm thẻ NCR (QualityNcr.tsx) — danh sách, chi tiết, không thêm bảng.
// - Phép đếm, cờ, phạm vi dự án và quyền do máy chủ quyết (M31-1, M31-4); trang chỉ hiển thị điều máy chủ trả và lỗi máy chủ nguyên văn.
// - Nút lập, sửa chỉ hiện khi có quyền (CHAT_LUONG_KE_HOACH); máy chủ vẫn kiểm lại, kể cả "người lập không tự duyệt".
// - Không có số tiền ở đây. Khối lượng giữ dạng chuỗi máy chủ trả, chỉ đổi dấu khi hiện.
import { useMemo, useState, type CSSProperties } from 'react';
import { api, downloadFile } from '../api';
import { ApprovalFlow } from '../approvals/ApprovalFlow';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import {
  Breadcrumb, Button, Card, CheckInput, DataTable, Dialog, EmptyState, FormActions, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput,
  type Column,
} from '../components/ui';
import { EvidencePhotos } from '../evidence/EvidencePhotos';
import { formatDate } from '../format';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { cachedGet } from '../diary/cache';
import { InspectionsTab } from './QualityInspections';
import { NcrTab } from './QualityNcr';
import { TestsTab } from './QualityTests';
import {
  applyPreview, bundlePath, CHECK_KIND_LABELS, COUNT_NOTE, countText, DOSSIER_GROUP_LABELS, flagTexts, flagTotal, flattenTree, FREQUENCY_LABELS, frequencyText, groupByNode, type HoldState,
  HOLD_RESULT_LABELS, holdPending, isQualityTab, MAX_BUNDLE_NODES, PERFORMER_LABELS, POINT_TYPE_LABELS, progressPercent, QUALITY_TAB_LABELS, QUALITY_TABS, recordHref,
  recordTotal, STANDARD_NOTE, STANDARD_VERIFIED, type DossierTree, type NodeDossier, type Plan, type PlanItem, type PlanSummary, type QualityTab, type Template, type TestType,
  type TreeNodeRow,
} from '../quality/model';

type Can = (permission: string) => boolean;

export function QualityPage({ projectId, tab, itemId = null }: { projectId: string; tab: QualityTab; itemId?: string | null }) {
  // M31-6: giữ bản trong máy để lập phiếu kiểm tra được khi mất mạng.
  const me = useLoad(() => cachedGet<Me & { id?: string }>('/toi'), []);
  const active = isQualityTab(tab) ? tab : 'ho-so';
  const can: Can = (p) => (me.data ? canDo(me.data, p, projectId) : false);
  return (
    <section>
      <PageHeader title="Chất lượng" />
      <Tabs label="Các phần của Chất lượng" active={active} items={QUALITY_TABS.map((t) => ({ id: t, label: QUALITY_TAB_LABELS[t], href: href(`du-an/${projectId}/chat-luong/${t}`) }))} />
      {active === 'ho-so' && (itemId ? <NodeDossierView projectId={projectId} nodeId={itemId} /> : <DossierTreeTab projectId={projectId} />)}
      {active === 'ke-hoach' && <PlanTab projectId={projectId} can={can} />}
      {active === 'kiem-tra' && <InspectionsTab projectId={projectId} can={can} meId={me.data?.id} itemId={itemId} />}
      {active === 'thi-nghiem' && <TestsTab projectId={projectId} can={can} meId={me.data?.id} itemId={itemId} />}
      {active === 'ncr' && <NcrTab projectId={projectId} can={can} meId={me.data?.id ?? null} itemId={itemId} />}
    </section>
  );
}

// ------------------------------------------------------------ Hồ sơ hạng mục

const nodeHref = (projectId: string, nodeId: string) => href(`du-an/${projectId}/chat-luong/ho-so/${nodeId}`);

function FlagBadges({ co }: { co: TreeNodeRow['co'] }) {
  const texts = flagTexts(co);
  if (!texts.length) return <StatusBadge tone="dat">Không có cờ</StatusBadge>;
  return (
    <>
      {texts.map((t) => (
        <StatusBadge key={t} tone={t.includes('NCR') ? 'loi' : 'cho'}>{t}</StatusBadge>
      ))}
    </>
  );
}

function useBundle(projectId: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async (ids: readonly string[]) => {
    setBusy(true);
    setError(null);
    try {
      await downloadFile(bundlePath(projectId, ids), 'ho-so-chat-luong.zip');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, download };
}

export function DossierTreeTab({ projectId }: { projectId: string }) {
  const tree = useLoad(() => api.get<DossierTree>(`/du-an/${projectId}/chat-luong/ho-so`), [projectId]);
  const narrow = useNarrow();
  const [picked, setPicked] = useState<string[]>([]);
  const bundle = useBundle(projectId);
  return (
    <Status state={tree}>
      {(d) => {
        const lines = flattenTree(d.hangMuc);
        const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
        const columns: Column<(typeof lines)[number]>[] = [
          {
            key: 'chon', header: 'Chọn tải',
            render: (l) => <CheckInput aria-label={`Chọn ${l.node.ma} để tải gói`} checked={picked.includes(l.node.id)} onChange={() => toggle(l.node.id)}>{''}</CheckInput>,
          },
          {
            key: 'hangMuc', header: 'Hạng mục', wide: true,
            render: (l) => <a href={nodeHref(projectId, l.node.id)} style={{ paddingLeft: `${l.depth * 16}px` } as CSSProperties}>{l.node.ma} — {l.node.ten}</a>,
          },
          { key: 'ke-hoach', header: 'Mục kế hoạch', numeric: true, render: (l) => l.node.dem.KE_HOACH },
          { key: 'phieu', header: 'Phiếu kiểm tra', numeric: true, render: (l) => l.node.dem.PHIEU_KIEM_TRA },
          { key: 'thi-nghiem', header: 'Thí nghiệm', numeric: true, render: (l) => l.node.dem.THI_NGHIEM },
          { key: 'ncr', header: 'NCR', numeric: true, render: (l) => l.node.dem.NCR },
          { key: 'bien-ban', header: 'Biên bản', numeric: true, render: (l) => l.node.dem.BIEN_BAN_NGHIEM_THU },
          { key: 'tong', header: 'Tổng bản ghi', numeric: true, render: (l) => recordTotal(l.node.dem) },
          { key: 'thieu', header: 'Còn thiếu', numeric: true, render: (l) => l.node.co.conThieuTheoKeHoach },
          { key: 'diem-dung', header: 'Điểm dừng chưa chấp thuận', numeric: true, render: (l) => l.node.co.diemDungChuaChapThuan },
          { key: 'ncr-mo', header: 'NCR mở', numeric: true, render: (l) => l.node.co.ncrMo },
          { key: 'cho-kq', header: 'Thí nghiệm chờ kết quả', numeric: true, render: (l) => l.node.co.thiNghiemChoKetQua },
        ];
        return (
          <>
            <KpiRow>
              <Kpi label="Còn thiếu theo kế hoạch" value={d.tong.co.conThieuTheoKeHoach} note="lần kiểm tra – thí nghiệm" tone={d.tong.co.conThieuTheoKeHoach ? 'cho' : 'dat'} />
              <Kpi label="Điểm dừng chưa chấp thuận" value={d.tong.co.diemDungChuaChapThuan} tone={d.tong.co.diemDungChuaChapThuan ? 'cho' : 'dat'} />
              <Kpi label="NCR mở" value={d.tong.co.ncrMo} tone={d.tong.co.ncrMo ? 'loi' : 'dat'} />
              <Kpi label="Thí nghiệm chờ kết quả" value={d.tong.co.thiNghiemChoKetQua} />
            </KpiRow>
            <Notice tone="tin" passive>{d.ghiChu}</Notice>
            <div className="ui-thanh">
              <Button
                variant="phu"
                disabled={!picked.length || picked.length > MAX_BUNDLE_NODES || bundle.busy}
                onClick={() => void bundle.download(picked)}
              >
                {bundle.busy ? 'Đang tạo gói…' : `Tải gói hồ sơ (${picked.length} hạng mục)`}
              </Button>
              {picked.length > MAX_BUNDLE_NODES && <span className="ui-chu-loi"> Chọn tối đa {MAX_BUNDLE_NODES} hạng mục mỗi lần.</span>}
              {bundle.error && <span className="ui-chu-loi" role="alert"> {bundle.error}</span>}
            </div>
            {!lines.length ? (
              <EmptyState title="Dự án chưa có hạng mục" hint="Lập cây hạng mục (WBS) của dự án trước, hồ sơ chất lượng gom theo hạng mục." />
            ) : narrow ? (
              <div className="ui-ds-the">
                {lines.map((l) => (
                  <article key={l.node.id} className={['ui-the', flagTotal(l.node.co) ? 'ui-the-cho' : ''].filter(Boolean).join(' ')} aria-label={`${l.node.ma} ${l.node.ten}`}>
                    <p>
                      <CheckInput aria-label={`Chọn ${l.node.ma} để tải gói`} checked={picked.includes(l.node.id)} onChange={() => toggle(l.node.id)}>{''}</CheckInput>
                      <a href={nodeHref(projectId, l.node.id)}><strong>{l.node.ma}</strong> — {l.node.ten}</a>
                    </p>
                    <p className="ui-chu-nho">{recordTotal(l.node.dem)} bản ghi · {l.node.dem.PHIEU_KIEM_TRA} phiếu · {l.node.dem.THI_NGHIEM} thí nghiệm · {l.node.dem.NCR} NCR</p>
                    <p><FlagBadges co={l.node.co} /></p>
                  </article>
                ))}
              </div>
            ) : (
              <DataTable caption="Cây hạng mục và hồ sơ chất lượng" columns={columns} rows={lines} rowKey={(l) => l.node.id} rowTone={(l) => (l.node.co.ncrMo ? 'loi' : flagTotal(l.node.co) ? 'cho' : undefined)} />
            )}
            {recordTotal(d.chuaGanHangMuc.dem) > 0 && (
              <p className="ui-chu-phu">Có {recordTotal(d.chuaGanHangMuc.dem)} bản ghi chất lượng chưa gắn hạng mục (không nằm trong gói theo hạng mục).</p>
            )}
          </>
        );
      }}
    </Status>
  );
}

export function NodeDossierView({ projectId, nodeId }: { projectId: string; nodeId: string }) {
  const state = useLoad(() => api.get<NodeDossier>(`/du-an/${projectId}/chat-luong/ho-so/${nodeId}`), [projectId, nodeId]);
  const bundle = useBundle(projectId);
  return (
    <Status state={state}>
      {(d) => (
        <>
          <Breadcrumb items={[{ label: 'Hồ sơ hạng mục', href: href(`du-an/${projectId}/chat-luong/ho-so`) }, { label: `${d.hangMuc.ma} — ${d.hangMuc.ten}` }]} />
          <Card
            title={`Hồ sơ chất lượng: ${d.hangMuc.ma} — ${d.hangMuc.ten}`}
            actions={<Button variant="phu" disabled={bundle.busy} onClick={() => void bundle.download([d.hangMuc.id])}>{bundle.busy ? 'Đang tạo gói…' : 'Tải gói hồ sơ'}</Button>}
          >
            {bundle.error && <Notice tone="loi">{bundle.error}</Notice>}
            <p><FlagBadges co={d.co} /></p>
            <p className="ui-chu-phu">{d.ghiChu}</p>
          </Card>
          {d.nhom.map((g) => (
            <Card key={g.ma} title={`${DOSSIER_GROUP_LABELS[g.ma] ?? g.ten} (${g.soDong})`}>
              {g.dong.length ? (
                <DataTable
                  caption={g.ten}
                  rows={g.dong}
                  rowKey={(r) => `${r.nhom}-${r.id}`}
                  columns={[
                    { key: 'so', header: 'Số', render: (r) => r.so ?? '—' },
                    { key: 'ten', header: 'Bản ghi', wide: true, render: (r) => <a href={recordHref(r.lienKet)}>{r.ten}</a> },
                    { key: 'ngay', header: 'Ngày', render: (r) => (r.ngay ? formatDate(r.ngay) : '—') },
                    { key: 'trangThai', header: 'Trạng thái', render: (r) => <StatusBadge status={r.trangThai} /> },
                    ...(g.ma === 'KE_HOACH'
                      ? [{ key: 'dem', header: 'Yêu cầu / đã làm / còn thiếu', render: (r: (typeof g.dong)[number]) => (r.soLanYeuCau === undefined ? '—' : `${r.soLanYeuCau ?? '—'} / ${r.daLam ?? 0} / ${r.conThieu ?? '—'}`) }]
                      : []),
                  ]}
                />
              ) : (
                <p className="ui-chu-phu">Chưa có bản ghi.</p>
              )}
            </Card>
          ))}
        </>
      )}
    </Status>
  );
}

// ------------------------------------------------------------ Kế hoạch kiểm tra

const optional = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

export function PlanTab({ projectId, can }: { projectId: string; can: Can }) {
  const list = useLoad(async () => {
    const [plans, tree, templates, testTypes] = await Promise.all([
      api.get<PlanSummary[]>(`/du-an/${projectId}/chat-luong/ke-hoach`),
      optional(api.get<DossierTree>(`/du-an/${projectId}/chat-luong/ho-so`)),
      optional(api.get<Template[]>('/chat-luong/mau-ke-hoach')),
      optional(api.get<TestType[]>('/chat-luong/loai-thi-nghiem')),
    ]);
    return { plans, nodes: tree?.hangMuc ?? [], templates: templates ?? [], testTypes: testTypes ?? [] };
  }, [projectId]);
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <Status state={list}>
      {(d) => {
        const planId = chosen && d.plans.some((p) => p.id === chosen) ? chosen : (d.plans[0]?.id ?? null);
        return (
          <>
            {d.plans.length > 1 && (
              <SelectInput label="Kế hoạch" value={planId ?? ''} onChange={(e) => setChosen(e.target.value)}>
                {d.plans.map((p) => <option key={p.id} value={p.id}>{p.ten} ({p.soMuc} mục)</option>)}
              </SelectInput>
            )}
            {!planId ? (
              <EmptyState title="Dự án chưa có kế hoạch kiểm tra – thử nghiệm" hint={can('CHAT_LUONG_KE_HOACH') ? 'Lập kế hoạch rồi áp mẫu cho các hạng mục.' : 'Cán bộ chất lượng hoặc chỉ huy trưởng lập kế hoạch.'} />
            ) : (
              <PlanView key={planId} planId={planId} projectId={projectId} can={can} nodes={d.nodes} templates={d.templates} testTypes={d.testTypes} onListChange={list.reload} />
            )}
            {can('CHAT_LUONG_KE_HOACH') && <CreatePlan projectId={projectId} first={!d.plans.length} onDone={(id) => { setChosen(id); list.reload(); }} />}
          </>
        );
      }}
    </Status>
  );
}

function CreatePlan({ projectId, first, onDone }: { projectId: string; first: boolean; onDone: (id: string) => void }) {
  const [name, setName] = useState(first ? 'Kế hoạch kiểm tra và thử nghiệm' : '');
  return (
    <Card title={first ? 'Lập kế hoạch' : 'Lập thêm kế hoạch'}>
      <TextInput label="Tên kế hoạch" value={name} onChange={(e) => setName(e.target.value)} />
      <FormActions>
        <ActionButton action={() => api.post<{ id: string }>(`/du-an/${projectId}/chat-luong/ke-hoach`, { ten: name })} onDone={(r) => onDone((r as { id: string }).id)}>
          Lập kế hoạch
        </ActionButton>
      </FormActions>
    </Card>
  );
}

type HoldRow = { item: PlanItem; hold: HoldState | null; key: string };

interface PlanViewProps {
  planId: string;
  projectId: string;
  can: Can;
  nodes: TreeNodeRow[];
  templates: Template[];
  testTypes: TestType[];
  onListChange: () => void;
}

function PlanView({ planId, projectId, can, nodes, templates, testTypes, onListChange }: PlanViewProps) {
  const plan = useLoad(() => api.get<Plan>(`/chat-luong/ke-hoach/${planId}`), [planId]);
  const [dialog, setDialog] = useState<
    | { kind: 'ap-mau' }
    | { kind: 'muc'; item: PlanItem | null }
    | { kind: 'diem-dung'; item: PlanItem }
    | { kind: 'ly-do'; action: 'tra-lai' | 'rut-trinh' }
    | null
  >(null);
  const nodeName = useMemo(() => {
    const m = new Map(nodes.map((n) => [n.id, `${n.ma} — ${n.ten}`]));
    return (id: string) => m.get(id) ?? 'Hạng mục không còn trong cây';
  }, [nodes]);
  const testName = (id: string | null) => (id ? (testTypes.find((t) => t.id === id)?.ten ?? 'loại thí nghiệm') : null);
  const changed = (p?: unknown) => {
    setDialog(null);
    plan.reload();
    onListChange();
    return p;
  };
  return (
    <Status state={plan}>
      {(p) => {
        const editable = can('CHAT_LUONG_KE_HOACH') && p.trangThai !== 'CHO_DUYET';
        const holdItems = p.cacMuc.filter((i) => i.loaiDiem === 'DIEM_DUNG');
        const itemColumns: Column<PlanItem>[] = [
          {
            key: 'noiDung', header: 'Nội dung kiểm tra', wide: true,
            render: (i) => (
              <>
                <strong>{i.noiDung}</strong>
                {i.mau && <span className="ui-chu-nho"> · mẫu {i.mau.ma} v{i.mau.phienBan}</span>}
                <div className="ui-chu-nho">
                  {i.thamChieuTieuChuan ? `Tham chiếu: ${i.thamChieuTieuChuan} ` : 'Chưa ghi tham chiếu tiêu chuẩn '}
                  {i.trangThaiDoiChieu === STANDARD_VERIFIED ? <StatusBadge tone="dat">Đã đối chiếu</StatusBadge> : <StatusBadge tone="cho">Chưa đối chiếu</StatusBadge>}
                </div>
                {testName(i.loaiThiNghiemId) && <div className="ui-chu-nho">Thí nghiệm: {testName(i.loaiThiNghiemId)}</div>}
              </>
            ),
          },
          { key: 'loai', header: 'Loại', render: (i) => CHECK_KIND_LABELS[i.loai] ?? i.loai },
          {
            key: 'loaiDiem', header: 'Loại điểm',
            render: (i) => (
              <>
                {POINT_TYPE_LABELS[i.loaiDiem] ?? i.loaiDiem}
                {holdPending(i) && <div><StatusBadge tone="cho">Chưa chấp thuận</StatusBadge></div>}
              </>
            ),
          },
          { key: 'tanSuat', header: 'Tần suất', render: (i) => frequencyText(i) },
          {
            key: 'dem', header: 'Yêu cầu / đã làm / còn thiếu',
            render: (i) => {
              const pct = progressPercent(i.daLam, i.soLanYeuCau);
              return (
                <>
                  {pct !== null && (
                    <span className={`ui-tien-trinh${i.conThieu ? ' ui-tien-do-cho' : ''}`} style={{ '--ty-le': `${pct}%` } as CSSProperties} role="img" aria-label={`Đã làm ${pct}% số lần yêu cầu`}>
                      <span />
                    </span>
                  )}
                  <span className="ui-chu-nho">{countText(i)}</span>
                  {i.khoiLuongDaThiCong && <div className="ui-chu-nho">Khối lượng đã thi công {i.khoiLuongDaThiCong}{i.donVi ? ` ${i.donVi}` : ''} (theo {i.nguonKhoiLuong === 'NGHIEM_THU' ? 'nghiệm thu đã ký' : 'nhật ký đã xác nhận'})</div>}
                </>
              );
            },
          },
          ...(editable
            ? [{
                key: 'thaoTac', header: 'Thao tác',
                render: (i: PlanItem) => (
                  <span className="ui-thanh">
                    <Button small variant="phu" onClick={() => setDialog({ kind: 'muc', item: i })}>Sửa</Button>
                    <ActionButton small variant="phu" confirm={`Xóa mục "${i.noiDung}" khỏi kế hoạch?`} action={() => api.delete(`/chat-luong/ke-hoach-muc/${i.id}`)} onDone={changed}>Xóa</ActionButton>
                  </span>
                ),
              }]
            : []),
        ];
        return (
          <>
            <Card
              title={p.ten}
              actions={
                <>
                  <StatusBadge status={p.trangThai} />
                  {editable && <Button variant="phu" onClick={() => setDialog({ kind: 'ap-mau' })}>Áp mẫu cho hạng mục</Button>}
                  {editable && <Button variant="phu" onClick={() => setDialog({ kind: 'muc', item: null })}>Thêm mục</Button>}
                  {can('CHAT_LUONG_KE_HOACH') && p.trangThai === 'NHAP' && <ActionButton action={() => api.post(`/chat-luong/ke-hoach/${p.id}/trinh-duyet`)} onDone={changed}>Trình duyệt</ActionButton>}
                  {p.trangThai === 'CHO_DUYET' && <ActionButton action={() => api.post(`/chat-luong/ke-hoach/${p.id}/duyet`, {})} onDone={changed}>Duyệt</ActionButton>}
                  {p.trangThai === 'CHO_DUYET' && <Button variant="phu" onClick={() => setDialog({ kind: 'ly-do', action: 'tra-lai' })}>Trả lại</Button>}
                  {can('CHAT_LUONG_KE_HOACH') && p.trangThai === 'CHO_DUYET' && <Button variant="phu" onClick={() => setDialog({ kind: 'ly-do', action: 'rut-trinh' })}>Rút trình</Button>}
                </>
              }
            >
              {p.lyDoTraLai && <Notice tone="cho" title="Lần trình trước bị trả lại:">{p.lyDoTraLai}</Notice>}
              {p.trangThai === 'HIEU_LUC' && editable && <p className="ui-chu-phu">Kế hoạch đang hiệu lực vẫn sửa được; mỗi lần sửa được ghi nhật ký (cấu hình có thể bắt trình duyệt lại).</p>}
              <KpiRow>
                <Kpi label="Số mục" value={p.cacMuc.length} />
                <Kpi label="Còn thiếu (lần)" value={p.tongConThieu} tone={p.tongConThieu ? 'cho' : 'dat'} />
                <Kpi label="Điểm dừng chưa chấp thuận" value={holdItems.filter(holdPending).length} tone={holdItems.some(holdPending) ? 'cho' : 'dat'} />
              </KpiRow>
              <Notice tone="tin" passive>{COUNT_NOTE}</Notice>
              <p className="ui-chu-phu">{STANDARD_NOTE}</p>
            </Card>
            <ApprovalFlow loai="KE_HOACH_CHAT_LUONG" chungTuId={p.id} />
            {!p.cacMuc.length ? (
              <EmptyState title="Kế hoạch chưa có mục nào" hint={editable ? 'Bấm "Áp mẫu cho hạng mục" hoặc "Thêm mục".' : undefined} />
            ) : (
              groupByNode(p.cacMuc, nodeName).map((g) => (
                <Card key={g.key || 'khong'} title={g.ten}>
                  <DataTable caption={`Mục kế hoạch của ${g.ten}`} columns={itemColumns} rows={g.muc} rowKey={(i) => i.id} rowTone={(i) => (i.conThieu ? 'cho' : undefined)} />
                </Card>
              ))
            )}
            <Card title="Chấp thuận điểm dừng">
              {!holdItems.length ? (
                <p className="ui-chu-phu">Kế hoạch chưa có mục điểm dừng.</p>
              ) : (
                <DataTable<HoldRow>
                  caption="Chấp thuận điểm dừng theo vị trí, đợt"
                  rows={holdItems.flatMap((i): HoldRow[] => (i.diemDung?.length ? i.diemDung.map((h, k) => ({ item: i, hold: h, key: `${i.id}-${k}` })) : [{ item: i, hold: null, key: i.id }]))}
                  rowKey={(r) => r.key}
                  rowTone={(r) => (!r.hold || r.hold.ketQua !== 'CHAP_THUAN' ? 'cho' : undefined)}
                  columns={[
                    { key: 'muc', header: 'Mục điểm dừng', wide: true, render: (r) => <>{r.item.noiDung}<div className="ui-chu-nho">{r.item.hangMucId ? nodeName(r.item.hangMucId) : 'Chưa gắn hạng mục'}</div></> },
                    { key: 'viTri', header: 'Vị trí / đợt', render: (r) => r.hold?.viTri ?? '—' },
                    { key: 'ketQua', header: 'Kết quả', render: (r) => (r.hold ? <StatusBadge status={r.hold.ketQua}>{HOLD_RESULT_LABELS[r.hold.ketQua] ?? r.hold.ketQua}</StatusBadge> : <StatusBadge tone="cho">Chưa có chấp thuận</StatusBadge>) },
                    { key: 'nguoi', header: 'Người tư vấn giám sát', render: (r) => (r.hold ? `${r.hold.tenNguoiTvgs ?? '—'}${r.hold.ghiNhanHo ? ' (ghi nhận hộ)' : ''}` : '—') },
                    { key: 'luc', header: 'Thời điểm', render: (r) => (r.hold ? formatDate(r.hold.thoiDiem) : '—') },
                    ...(can('CHAT_LUONG_KE_HOACH')
                      ? [{ key: 'ghi', header: 'Ghi nhận', render: (r: HoldRow) => <Button small variant="phu" onClick={() => setDialog({ kind: 'diem-dung', item: r.item })}>Ghi nhận</Button> }]
                      : []),
                  ]}
                />
              )}
              <p className="ui-chu-phu">Mỗi vị trí/đợt lấy lần ghi mới nhất. Chưa có chấp thuận thì phần mềm chỉ cảnh báo khi lập nhật ký bước sau (PL-77), không chặn.</p>
            </Card>
            {dialog?.kind === 'ap-mau' && <ApplyDialog planId={p.id} nodes={nodes} templates={templates} onClose={() => setDialog(null)} onDone={changed} />}
            {dialog?.kind === 'muc' && <ItemDialog planId={p.id} item={dialog.item} nodes={nodes} testTypes={testTypes} onClose={() => setDialog(null)} onDone={changed} />}
            {dialog?.kind === 'diem-dung' && <HoldDialog item={dialog.item} onClose={() => setDialog(null)} onDone={changed} />}
            {dialog?.kind === 'ly-do' && <ReasonDialog planId={p.id} action={dialog.action} onClose={() => setDialog(null)} onDone={changed} />}
          </>
        );
      }}
    </Status>
  );
}

export function ApplyDialog({ planId, nodes, templates, onClose, onDone }: { planId: string; nodes: TreeNodeRow[]; templates: Template[]; onClose: () => void; onDone: () => void }) {
  const active = templates.filter((t) => t.trangThai === 'HIEU_LUC');
  const [templateId, setTemplateId] = useState(active[0]?.id ?? '');
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const template = active.find((t) => t.id === templateId);
  const lines = flattenTree(nodes);
  const chosenNodes = lines.map((l) => l.node).filter((n) => picked.includes(n.id));
  const preview = template ? applyPreview(template.cacDong, chosenNodes) : [];
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/chat-luong/ke-hoach/${planId}/ap-mau`, { mauId: templateId, hangMucIds: chosenNodes.map((n) => n.id) });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title="Áp mẫu cho hạng mục"
      onClose={onClose}
      footer={
        <>
          <Button variant="phu" onClick={onClose}>Hủy</Button>
          <Button disabled={!template || !chosenNodes.length || busy} onClick={() => void submit()}>{busy ? 'Đang áp…' : `Áp mẫu (${preview.length} mục)`}</Button>
        </>
      }
    >
      {!active.length ? (
        <Notice tone="cho">Chưa có mẫu kế hoạch nào đang hiệu lực. Người có quyền lập mẫu ở Quản trị → Chất lượng.</Notice>
      ) : (
        <>
          <SelectInput label="Mẫu kế hoạch" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            {active.map((t) => <option key={t.id} value={t.id}>{t.ma} — {t.ten} (phiên bản {t.phienBan}, {t.cacDong.length} dòng)</option>)}
          </SelectInput>
          <fieldset className="ui-nhom-o">
            <legend>Chọn hạng mục</legend>
            {!lines.length && <p className="ui-chu-phu">Dự án chưa có hạng mục.</p>}
            {lines.map((l) => (
              <div key={l.node.id} style={{ paddingLeft: `${l.depth * 16}px` } as CSSProperties}>
                <CheckInput checked={picked.includes(l.node.id)} onChange={() => setPicked((p) => (p.includes(l.node.id) ? p.filter((x) => x !== l.node.id) : [...p, l.node.id]))}>
                  {l.node.ma} — {l.node.ten}
                </CheckInput>
              </div>
            ))}
          </fieldset>
          <h3>Xem trước: sẽ sinh {preview.length} mục</h3>
          {preview.length > 0 && (
            <DataTable
              caption="Xem trước các mục sẽ sinh"
              rows={preview}
              rowKey={(r, i) => `${r.hangMucId}-${i}`}
              columns={[
                { key: 'hangMuc', header: 'Hạng mục', render: (r) => r.hangMuc },
                { key: 'noiDung', header: 'Nội dung kiểm tra', wide: true, render: (r) => r.noiDung },
                { key: 'loaiDiem', header: 'Loại điểm', render: (r) => POINT_TYPE_LABELS[r.loaiDiem] ?? r.loaiDiem },
              ]}
            />
          )}
          <p className="ui-chu-phu">Sau khi áp, sửa hoặc xóa từng mục được. Mục giữ đúng phiên bản mẫu đã áp.</p>
        </>
      )}
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function ItemDialog({ planId, item, nodes, testTypes, onClose, onDone }: { planId: string; item: PlanItem | null; nodes: TreeNodeRow[]; testTypes: TestType[]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    noiDung: item?.noiDung ?? '', loai: item?.loai ?? 'KIEM_TRA_HIEN_TRUONG', thamChieuTieuChuan: item?.thamChieuTieuChuan ?? '', tanSuat: item?.tanSuat ?? 'MOI_LAN',
    khoiLuongMoiLan: item?.khoiLuongMoiLan ?? '', donVi: item?.donVi ?? '', soLanCoDinh: item?.soLanCoDinh ? String(item.soLanCoDinh) : '', loaiDiem: item?.loaiDiem ?? 'NOI_BO',
    benThucHien: item?.benThucHien ?? 'NHA_THAU', loaiThiNghiemId: item?.loaiThiNghiemId ?? '', canNghiemThu: item?.canNghiemThu ?? false, hangMucId: item?.hangMucId ?? '', ghiChu: item?.ghiChu ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const submit = async () => {
    setBusy(true);
    setError(null);
    const body = {
      noiDung: f.noiDung, loai: f.loai, thamChieuTieuChuan: f.thamChieuTieuChuan.trim() || null, tanSuat: f.tanSuat,
      khoiLuongMoiLan: f.tanSuat === 'THEO_KHOI_LUONG' ? f.khoiLuongMoiLan.trim().replace(',', '.') || null : null, donVi: f.donVi.trim() || null,
      soLanCoDinh: f.tanSuat === 'THEO_SO_LAN' && /^\d+$/.test(f.soLanCoDinh) ? Number(f.soLanCoDinh) : null,
      loaiDiem: f.loaiDiem, benThucHien: f.benThucHien, loaiThiNghiemId: f.loaiThiNghiemId || null, canNghiemThu: f.canNghiemThu, hangMucId: f.hangMucId || null, ghiChu: f.ghiChu.trim() || null,
    };
    try {
      if (item) await api.put(`/chat-luong/ke-hoach-muc/${item.id}`, body);
      else await api.post(`/chat-luong/ke-hoach/${planId}/muc`, body);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title={item ? 'Sửa mục kế hoạch' : 'Thêm mục kế hoạch'}
      onClose={onClose}
      footer={<><Button variant="phu" onClick={onClose}>Hủy</Button><Button disabled={busy} onClick={() => void submit()}>{busy ? 'Đang lưu…' : 'Lưu'}</Button></>}
    >
      <div className="ui-luoi-o">
        <TextArea label="Nội dung kiểm tra" required value={f.noiDung} onChange={(e) => set({ noiDung: e.target.value })} />
        <SelectInput label="Hạng mục" value={f.hangMucId} onChange={(e) => set({ hangMucId: e.target.value })}>
          <option value="">— Chưa gắn —</option>
          {flattenTree(nodes).map((l) => <option key={l.node.id} value={l.node.id}>{'· '.repeat(l.depth)}{l.node.ma} — {l.node.ten}</option>)}
        </SelectInput>
        <SelectInput label="Loại" value={f.loai} onChange={(e) => set({ loai: e.target.value })}>
          {Object.entries(CHECK_KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        {(f.loai === 'THI_NGHIEM_VAT_LIEU' || f.loai === 'THI_NGHIEM_HIEN_TRUONG') && (
          <SelectInput label="Loại thí nghiệm" value={f.loaiThiNghiemId} onChange={(e) => set({ loaiThiNghiemId: e.target.value })}>
            <option value="">— Chọn —</option>
            {testTypes.map((t) => <option key={t.id} value={t.id}>{t.ma} — {t.ten}</option>)}
          </SelectInput>
        )}
        <TextInput label="Tham chiếu tiêu chuẩn, chỉ dẫn" hint="Chữ do người nhập — chưa đối chiếu." value={f.thamChieuTieuChuan} onChange={(e) => set({ thamChieuTieuChuan: e.target.value })} />
        <SelectInput label="Tần suất" value={f.tanSuat} onChange={(e) => set({ tanSuat: e.target.value })}>
          {Object.entries(FREQUENCY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        {f.tanSuat === 'THEO_KHOI_LUONG' && <TextInput label="Khối lượng mỗi lần" inputMode="decimal" value={f.khoiLuongMoiLan} onChange={(e) => set({ khoiLuongMoiLan: e.target.value })} />}
        <TextInput label="Đơn vị" value={f.donVi} onChange={(e) => set({ donVi: e.target.value })} />
        {f.tanSuat === 'THEO_SO_LAN' && <TextInput label="Số lần" inputMode="numeric" value={f.soLanCoDinh} onChange={(e) => set({ soLanCoDinh: e.target.value })} />}
        <SelectInput label="Loại điểm" value={f.loaiDiem} onChange={(e) => set({ loaiDiem: e.target.value })}>
          {Object.entries(POINT_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        <SelectInput label="Bên thực hiện" value={f.benThucHien} onChange={(e) => set({ benThucHien: e.target.value })}>
          {Object.entries(PERFORMER_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        <TextArea label="Ghi chú" value={f.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
      </div>
      <CheckInput checked={f.canNghiemThu} onChange={(e) => set({ canNghiemThu: e.target.checked })}>Cần biên bản nghiệm thu</CheckInput>
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

interface FileRow { id: string; fileName: string }

export function HoldDialog({ item, onClose, onDone }: { item: PlanItem; onClose: () => void; onDone: () => void }) {
  const files = useLoad(() => api.get<FileRow[]>(`/tep?doiTuong=QualityPlanItem&doiTuongId=${item.id}`), [item.id]);
  const [f, setF] = useState({ viTri: '', ketQua: 'CHAP_THUAN', lyDo: '', tenNguoiTvgs: '', tepId: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/chat-luong/ke-hoach-muc/${item.id}/diem-dung`, {
        viTri: f.viTri, ketQua: f.ketQua, lyDo: f.lyDo.trim() || null, tenNguoiTvgs: f.tenNguoiTvgs.trim() || null, tepId: f.tepId || null,
      });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title={`Ghi nhận chấp thuận điểm dừng: ${item.noiDung}`}
      onClose={onClose}
      footer={<><Button variant="phu" onClick={onClose}>Hủy</Button><Button disabled={busy} onClick={() => void submit()}>{busy ? 'Đang ghi…' : 'Ghi nhận'}</Button></>}
    >
      <p className="ui-chu-phu">Người trong công ty ghi nhận hộ: bắt buộc ghi tên người của tư vấn giám sát và tệp bằng chứng (văn bản, ảnh chữ ký) đính vào mục. Ghi nhận không sửa được, ghi sai thì ghi lần mới.</p>
      <div className="ui-luoi-o">
        <TextInput label="Vị trí / đợt" required placeholder="ví dụ: trụ T3 — đợt 2" value={f.viTri} onChange={(e) => set({ viTri: e.target.value })} />
        <SelectInput label="Kết quả" value={f.ketQua} onChange={(e) => set({ ketQua: e.target.value })}>
          {Object.entries(HOLD_RESULT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        <TextInput label="Tên người của tư vấn giám sát" required value={f.tenNguoiTvgs} onChange={(e) => set({ tenNguoiTvgs: e.target.value })} />
        {f.ketQua === 'KHONG_CHAP_THUAN' && <TextArea label="Lý do không chấp thuận" required value={f.lyDo} onChange={(e) => set({ lyDo: e.target.value })} />}
      </div>
      <EvidencePhotos title="Tệp bằng chứng của mục" doiTuong="QualityPlanItem" doiTuongId={item.id} canAdd allowFiles emptyText="Chưa có tệp bằng chứng." onChange={files.reload} />
      <SelectInput label="Tệp bằng chứng của lần ghi này" value={f.tepId} onChange={(e) => set({ tepId: e.target.value })}>
        <option value="">— Chọn tệp đã đính —</option>
        {(files.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.fileName}</option>)}
      </SelectInput>
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function ReasonDialog({ planId, action, onClose, onDone }: { planId: string; action: 'tra-lai' | 'rut-trinh'; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const title = action === 'tra-lai' ? 'Trả lại kế hoạch' : 'Rút trình kế hoạch';
  const submit = async () => {
    setError(null);
    try {
      await api.post(`/chat-luong/ke-hoach/${planId}/${action}`, { lyDo: reason });
      onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog open title={title} onClose={onClose} footer={<><Button variant="phu" onClick={onClose}>Hủy</Button><Button onClick={() => void submit()}>{title}</Button></>}>
      <TextArea label="Lý do" required value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}
