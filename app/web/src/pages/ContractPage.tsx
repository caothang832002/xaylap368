// Màn hình 6.2: chi tiết hợp đồng theo thẻ. Dữ liệu và quyền do máy chủ quyết định; đơn giá giao thầu bị che
// ở máy chủ (mục 5) nên giao diện chỉ hiện "không có quyền xem".
// GD-3 (docs/60 mục 3): đầu trang có đường dẫn vị trí, trạng thái, ô số liệu; nội dung trong thẻ; bảng, nút, ô nhập của bộ thành phần chung.
import { CalendarDays, Files, Wallet } from 'lucide-react';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, Badge, Field, Status, useLoad, Warnings, type CheckView } from '../components/common';
import { Breadcrumb, ButtonLink, Card, EmptyState, Kpi, KpiRow, PageHeader, Table, Tabs } from '../components/ui';
import { formatDate, formatMoney, formatQuantity, formatRateBp, label } from '../format';
import { href } from '../router';
import { TrailLink } from '../audit/TrailLink';
import { AssignWorkButton } from '../work/AssignWorkButton';
import { ContractMilestonesTab } from './ContractMilestones';
import { ContractEvaluationTab } from './SubcontractorEvaluationTab';
import { ContractChangesTab } from './ChangeListPage';
import { WipHandoverPanel } from './WipHandoverPage';
import { AdvanceCreateForm, GuaranteeCreateForm } from './CreateForms';
import { PaymentPeriods } from './PaymentListPage';
import { ContractMappingWorkspace } from './SubcontractMappingPage';
import { EstimateFlagNote, type EstimatePriceFlag } from '../stock/PriceFlag';

interface Contract {
  id: string;
  projectId: string;
  number: string;
  title: string | null;
  direction: string;
  signedDate: string;
  effectiveDate: string | null;
  value: string;
  vatRateBp: number | null;
  durationDays: number | null;
  paymentTerms: string | null;
  roundingMode: string;
  roundingUnit: string;
  regimeStatus: string;
  /** M28-2d: ngày kết thúc/thanh lý hợp đồng (mốc thời hạn lưu hồ sơ). */
  endedAt?: string | null;
  partyA: { name: string };
  partyB: { name: string };
  parentContract: { id: string; number: string } | null;
  subcontracts: { id: string; number: string }[];
  parts: { id: string; code: string; name: string; priceType: string }[];
  versions: Version[];
}

interface Version {
  id: string;
  seq: number;
  kind: string;
  number: string | null;
  status: string;
  signedDate: string | null;
  effectiveDate: string | null;
  value: string;
  cancelledReason: string | null;
}

const TABS: [string, string][] = [
  ['thong-tin', 'Thông tin chung'],
  ['boq', 'Phần hợp đồng và BOQ'],
  ['phien-ban', 'Phiên bản, phụ lục'],
  ['thay-doi', 'Thay đổi'],
  ['moc', 'Mốc'],
  ['lien-danh', 'Liên danh'],
  ['giao-thau', 'Giao thầu'],
  // M31-9 (docs/64 mục 6.4): chỉ hợp đồng giao thầu mới có thẻ Đánh giá thầu phụ.
  ['danh-gia', 'Đánh giá'],
  // SX-3b (docs/73 mục SX-3): biên bản bàn giao dở dang — chỉ hợp đồng giao thầu.
  ['ban-giao-do-dang', 'Bàn giao dở dang'],
  ['ghep-nhan-giao', 'Ghép nhận – giao'],
  ['thanh-toan', 'Thanh toán'],
  ['tam-ung', 'Tạm ứng'],
  ['giu-lai', 'Tiền giữ lại'],
  ['bao-lanh', 'Bảo lãnh'],
  ['tep', 'Tệp'],
  ['lich-su', 'Lịch sử'],
];

export function ContractPage({ id, tab }: { id: string; tab: string }) {
  const contract = useLoad(() => api.get<Contract>(`/hop-dong/${id}`), [id]);
  return (
    <section>
      <Status state={contract}>
        {(c) => (
          <>
            <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: 'Dự án của hợp đồng', href: href(`du-an/${c.projectId}`) }, { label: c.number }]} />
            <PageHeader title={`Hợp đồng ${c.number}`} status={<Badge code={c.direction} tone="muted" />} actions={<><AssignWorkButton projectId={c.projectId} loai="HOP_DONG" ma={c.id} nhan={`Hợp đồng ${c.number}${c.title ? ` — ${c.title}` : ''}`} /><TrailLink loai="hop-dong" id={c.id} /></>}>
              {c.title && <p className="ui-chu-phu">{c.title}</p>}
            </PageHeader>
            <KpiRow>
              <Kpi label="Giá trị ban đầu" value={`${formatMoney(c.value)} đ`} icon={<Wallet />} />
              <Kpi label="Phiên bản, phụ lục" value={c.versions.length} tone="nhap" icon={<Files />} />
              <Kpi label="Ngày ký" value={formatDate(c.signedDate)} tone="tin" note={c.durationDays ? `thời hạn ${c.durationDays} ngày` : undefined} icon={<CalendarDays />} />
              <Kpi label="Quy định áp dụng" value={<Badge code={c.regimeStatus} />} tone={c.regimeStatus === 'DA_XAC_NHAN' ? 'dat' : 'cho'} />
            </KpiRow>
            <Tabs label="Các phần của hợp đồng" active={tab} items={TABS.filter(([key]) => (key !== 'danh-gia' && key !== 'ban-giao-do-dang') || c.direction === 'GIAO_THAU').map(([key, text]) => ({ id: key, label: text, href: href(`hop-dong/${id}/${key}`) }))} />
            {tab === 'thong-tin' && <GeneralTab c={c} onChange={contract.reload} />}
            {tab === 'boq' && <BoqTab c={c} />}
            {tab === 'phien-ban' && <VersionsTab c={c} onChange={contract.reload} />}
            {/* M11-5 (docs/47 mục 6.3): thay đổi của hợp đồng và tạo phụ lục nháp từ thay đổi đã chấp thuận. */}
            {tab === 'thay-doi' && <ContractChangesTab contractId={c.id} projectId={c.projectId} onAmendment={contract.reload} />}
            {/* M11-6 (docs/47 mục 6.3): mốc hợp đồng, ngày hiện hành theo gia hạn đã chấp thuận. */}
            {tab === 'moc' && <ContractMilestonesTab contractId={c.id} projectId={c.projectId} />}
            {tab === 'lien-danh' && <JvTab c={c} />}
            {tab === 'giao-thau' && <SubcontractTab c={c} />}
            {tab === 'danh-gia' && c.direction === 'GIAO_THAU' && <ContractEvaluationTab contractId={c.id} projectId={c.projectId} />}
            {tab === 'ban-giao-do-dang' && c.direction === 'GIAO_THAU' && <WipHandoverPanel projectId={c.projectId} contractId={c.id} />}
            {/* M25-5 (docs/58 mục B.7): trang Ghép nhận – giao trong mục Hợp đồng. */}
            {tab === 'ghep-nhan-giao' && (
              <ContractMappingWorkspace
                projectId={c.projectId}
                initialMainId={c.direction === 'NHAN_THAU' ? c.id : c.parentContract?.id ?? null}
                initialSubId={c.direction === 'GIAO_THAU' ? c.id : c.subcontracts[0]?.id ?? null}
              />
            )}
            {tab === 'thanh-toan' && <PaymentPeriods contractId={c.id} projectId={c.projectId} />}
            {tab === 'tam-ung' && <AdvancesTab c={c} />}
            {tab === 'giu-lai' && <RetentionTab c={c} />}
            {tab === 'bao-lanh' && <GuaranteesTab c={c} />}
            {tab === 'tep' && <FilesTab c={c} />}
            {tab === 'lich-su' && <HistoryTab c={c} />}
          </>
        )}
      </Status>
    </section>
  );
}

function GeneralTab({ c, onChange }: { c: Contract; onChange?: () => void }) {
  const regime = useLoad(
    () =>
      api.get<{
        trangThai: string;
        nguonVon: string | null;
        goiY: { goiY: string; lyDo: string[] } | null;
        quyTacDaDung: { ma: string; phienBan: number; trangThaiPhapLy: string } | null;
        quyDinhChon: string | null;
        canCu: string | null;
        phamVi: string;
      }>(`/hop-dong/${c.id}/quy-dinh-ap-dung`),
    [c.id],
  );
  const gates = useLoad(() => api.get<Record<string, { choPhep: boolean; lyDo: string | null }>>(`/hop-dong/${c.id}/rang-buoc`), [c.id]);
  const ceiling = useLoad(() => api.get<{ tran: string | null }>(`/hop-dong/${c.id}/tran`), [c.id]);
  return (
    <>
      <Card title="Thông tin chung">
      <dl className="ui-thong-tin">
        <dt>Bên giao</dt>
        <dd>{c.partyA.name}</dd>
        <dt>Bên nhận</dt>
        <dd>{c.partyB.name}</dd>
        <dt>Ngày ký / hiệu lực</dt>
        <dd>
          {formatDate(c.signedDate)} / {formatDate(c.effectiveDate)}
        </dd>
        <dt>Giá trị ban đầu</dt>
        <dd>{formatMoney(c.value)} đồng</dd>
        <dt>Trần thanh toán hôm nay</dt>
        <dd>{ceiling.data ? (ceiling.data.tran ? `${formatMoney(ceiling.data.tran)} đồng` : 'Chưa có phiên bản hiệu lực') : '…'}</dd>
        <dt>Thuế GTGT</dt>
        <dd>{formatRateBp(c.vatRateBp)}</dd>
        <dt>Thời hạn</dt>
        <dd>{c.durationDays ? `${c.durationDays} ngày` : '—'}</dd>
        <dt>Làm tròn</dt>
        <dd>
          {c.roundingMode === 'HALF_UP' ? 'Nửa lên' : c.roundingMode === 'DOWN' ? 'Làm tròn xuống' : 'Làm tròn lên'}, đến {formatMoney(c.roundingUnit)} đồng
        </dd>
        <dt>Hợp đồng cha</dt>
        <dd>{c.parentContract ? <a href={href(`hop-dong/${c.parentContract.id}`)}>{c.parentContract.number}</a> : '—'}</dd>
        <dt>Điều khoản thanh toán</dt>
        <dd className="ui-giu-dong">{c.paymentTerms ?? '—'}</dd>
        <dt>Kết thúc / thanh lý</dt>
        <dd>{c.endedAt ? formatDate(c.endedAt) : 'Chưa kết thúc'}</dd>
      </dl>
      <ContractEndForm c={c} onChange={onChange} />
      </Card>

      <Card title="Quy định áp dụng (PL-13)">
      <Status state={regime}>
        {(r) => (
          <div>
            <p>
              Trạng thái: <Badge code={r.trangThai} /> · Nguồn vốn: {label(r.nguonVon)} · Quy định đã chọn: {label(r.quyDinhChon)}
            </p>
            {r.goiY && (
              <>
                <p>
                  Gợi ý của phần mềm (chỉ để tham khảo, người có quyền xác nhận): <strong>{label(r.goiY.goiY)}</strong>
                  {r.quyTacDaDung && (
                    <span className="ui-chu-phu">
                      {' '}
                      — theo quy tắc {r.quyTacDaDung.ma} phiên bản {r.quyTacDaDung.phienBan} ({label(r.quyTacDaDung.trangThaiPhapLy).toLowerCase()})
                    </span>
                  )}
                </p>
                <ul>
                  {r.goiY.lyDo.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </>
            )}
            {r.canCu && <p>Căn cứ: {r.canCu}</p>}
            <p className="ui-chu-phu">{r.phamVi}</p>
          </div>
        )}
      </Status>
      <Status state={gates}>
        {(g) => (
          <ul className="ui-ds-gon">
            <li>
              Phát hành hồ sơ thanh toán: {g.phatHanhHoSoThanhToan.choPhep ? <Badge code="DAT" /> : <Badge code="CHAN" />} {g.phatHanhHoSoThanhToan.lyDo}
            </li>
            <li>Lập hóa đơn: {g.lapHoaDon.choPhep ? 'được phép' : 'bị chặn'}</li>
          </ul>
        )}
      </Status>
      </Card>
    </>
  );
}

interface BoqLine {
  id: string;
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  quantity: string;
  unitPrice: string | null;
  amount: string | null;
  daCheDonGia?: boolean;
  section: string | null;
  part: { code: string; name: string; priceType: string };
}

/**
 * M28-2d (docs/61 mục 4.4; PL-73 CHUA-DOI-CHIEU): ghi hoặc xóa ngày kết thúc/thanh lý hợp đồng. Máy chủ kiểm quyền sửa hợp đồng, ghi vết
 * và tính lại hạn lưu hồ sơ gắn với hợp đồng (nhóm thời hạn mốc "kết thúc hợp đồng").
 */
export function ContractEndForm({ c, onChange }: { c: Pick<Contract, 'id' | 'endedAt'>; onChange?: () => void }) {
  const [day, setDay] = useState(c.endedAt ? c.endedAt.slice(0, 10) : '');
  const [result, setResult] = useState<string | null>(null);
  return (
    <div className="ui-thanh ui-thanh-khung">
      <Field label="Ngày kết thúc / thanh lý">
        <input type="date" value={day} onChange={(event) => setDay(event.target.value)} />
      </Field>
      <ActionButton
        variant="phu"
        action={async () => {
          const r = await api.post<{ soTaiLieuTinhLai: number }>(`/hop-dong/${c.id}/ket-thuc`, { ngayKetThuc: day || null });
          setResult(`Đã lưu. Tính lại hạn lưu ${r.soTaiLieuTinhLai} tài liệu hồ sơ.`);
          return r;
        }}
        onDone={onChange}
      >
        {day ? 'Lưu ngày kết thúc' : 'Bỏ ngày kết thúc'}
      </ActionButton>
      {result && <p className="ui-chu-phu" role="status">{result}</p>}
    </div>
  );
}

function BoqTab({ c }: { c: Contract }) {
  const [versionId, setVersionId] = useState<string>('');
  const [date, setDate] = useState<string>('');
  const query = versionId ? `?phienBanId=${versionId}` : date ? `?ngay=${date}` : '';
  const boq = useLoad(() => api.get<{ phienBan: Version | null; dong: BoqLine[]; tong: string | null }>(`/hop-dong/${c.id}/boq${query}`), [c.id, query]);
  return (
    <>
      <Card title="Phần hợp đồng">
        <ul className="ui-ds-gon">
          {c.parts.map((p) => (
            <li key={p.id}>
              <strong>{p.code}</strong> — {p.name} ({label(p.priceType)})
            </li>
          ))}
        </ul>
      </Card>
      <div className="ui-thanh ui-thanh-khung">
        <Field label="Phiên bản">
          <select value={versionId} onChange={(e) => setVersionId(e.target.value)}>
            <option value="">Theo ngày (mặc định hôm nay)</option>
            {c.versions.map((v) => (
              <option key={v.id} value={v.id}>
                {label(v.kind)} {v.number ?? v.seq} — {label(v.status)}
              </option>
            ))}
          </select>
        </Field>
        {!versionId && (
          <Field label="Tại ngày">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        )}
        <ButtonLink href={href(`hop-dong/${c.id}/nhap-boq`)}>Nhập BOQ từ Excel</ButtonLink>
        <ActionButton variant="phu" action={() => downloadFile(`/hop-dong/${c.id}/boq/xuat-excel${query}`, `boq-${c.number}.xlsx`)}>Xuất Excel</ActionButton>
      </div>
      <Status state={boq}>
        {(b) =>
          !b.phienBan ? (
            <EmptyState title="Chưa có phiên bản hiệu lực tại ngày này." hint="Chọn một phiên bản cụ thể hoặc đổi ngày tra." />
          ) : (
            <>
              <p>
                Đang xem: {label(b.phienBan.kind)} {b.phienBan.number ?? b.phienBan.seq} (<Badge code={b.phienBan.status} />) · Tổng thành tiền:{' '}
                {b.tong === null ? <span className="ui-chu-phu">không có quyền xem</span> : <><strong>{formatMoney(b.tong)}</strong> đồng</>}
              </p>
              <BoqLinesTable c={c} version={b.phienBan} lines={b.dong} />
            </>
          )
        }
      </Status>
    </>
  );
}

/**
 * Bảng dòng BOQ của một phiên bản. AI-4c (docs/75 mục AI-4): hợp đồng giao thầu thì kèm cờ đơn giá dòng giao thầu so dòng BOQ cha
 * (`GET /phien-ban/:id/canh-bao-don-gia`; máy chủ chỉ trả cờ cho người xem được đơn giá giao thầu); phiên bản chờ ký thì người duyệt phụ lục
 * ghi lý do chấp nhận. Chỉ là cảnh báo, không chặn ký.
 */
function BoqLinesTable({ c, version, lines }: { c: Contract; version: Version; lines: BoqLine[] }) {
  const isSub = c.direction === 'GIAO_THAU';
  const flags = useLoad(() => (isSub ? api.get<{ dong: (EstimatePriceFlag & { dongId: string })[] }>(`/phien-ban/${version.id}/canh-bao-don-gia`) : Promise.resolve({ dong: [] })), [version.id, isSub]);
  const byLine = new Map((flags.data?.dong ?? []).map((f) => [f.dongId, f]));
  return (
    <Table>
      <thead>
        <tr>
          <th>Phần</th>
          <th>Mã hiệu</th>
          <th>Nội dung công việc</th>
          <th>Đơn vị</th>
          <th className="num">Khối lượng</th>
          <th className="num">Đơn giá</th>
          <th className="num">Thành tiền</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.id}>
            <td>{l.part.code}</td>
            <td>{l.code ?? ''}</td>
            <td className="ui-cot-rong">
              {l.description}
              {l.section && <div className="ui-chu-phu ui-chu-nho">{l.section}</div>}
              <EstimateFlagNote flag={byLine.get(l.id)} acceptUrl={version.status === 'CHO_KY' ? `/phien-ban/${version.id}/dong/${l.id}/chap-nhan-gia` : null} onDone={flags.reload} />
            </td>
            <td>{l.unit ?? ''}</td>
            <td className="num">{formatQuantity(l.quantity)}</td>
            <td className="num">{l.daCheDonGia ? <span className="ui-chu-phu">không có quyền xem</span> : formatMoney(l.unitPrice)}</td>
            <td className="num">{l.daCheDonGia ? <span className="ui-chu-phu">không có quyền xem</span> : formatMoney(l.amount)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function VersionsTab({ c, onChange }: { c: Contract; onChange: () => void }) {
  const history = useLoad(
    () => api.get<{ phienBanId: string; so: string | null; seq: number; trangThai: string; ngayHieuLuc: string; tranTruoc: string | null; tranSau: string | null; lyDoHuy: string | null }[]>(`/hop-dong/${c.id}/tran/lich-su`),
    [c.id, c.versions.length],
  );
  const [form, setForm] = useState({ so: '', ngayKy: '', ngayHieuLuc: '', giaTri: '' });
  const [warnings, setWarnings] = useState<string[]>([]);
  const done = (result: unknown) => {
    const w = (result as { canhBao?: string[] } | null)?.canhBao;
    setWarnings(Array.isArray(w) ? w : []);
    onChange();
    history.reload();
  };
  return (
    <>
      <Warnings checks={warnings} />
      <Table>
          <thead>
            <tr>
              <th>#</th>
              <th>Loại</th>
              <th>Số</th>
              <th>Trạng thái</th>
              <th>Ngày ký</th>
              <th>Ngày hiệu lực</th>
              <th className="num">Giá trị (trần)</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {c.versions.map((v) => (
              <tr key={v.id}>
                <td>{v.seq}</td>
                <td>{label(v.kind)}</td>
                <td>{v.number ?? '—'}</td>
                <td>
                  <Badge code={v.status} />
                  {v.cancelledReason && <div className="ui-chu-phu ui-chu-nho">Lý do hủy: {v.cancelledReason}</div>}
                </td>
                <td>{formatDate(v.signedDate)}</td>
                <td>{formatDate(v.effectiveDate)}</td>
                <td className="num">{formatMoney(v.value)}</td>
                <td>
                  {v.status === 'NHAP' && <ActionButton action={() => api.post(`/phien-ban/${v.id}/trinh-ky`)} onDone={done}>Trình ký</ActionButton>}
                  {v.status === 'CHO_KY' && <ActionButton action={() => api.post(`/phien-ban/${v.id}/hieu-luc`)} onDone={done}>Đưa vào hiệu lực</ActionButton>}
                  {v.kind === 'PHU_LUC' && v.status !== 'HUY' && (
                    <ActionButton
                      variant="phu"
                      action={() => {
                        const lyDo = window.prompt('Lý do hủy phiên bản:');
                        if (!lyDo) return Promise.resolve(null);
                        const vanBan = v.status === 'HIEU_LUC' ? window.prompt('Số văn bản hủy:') : null;
                        return api.post(`/phien-ban/${v.id}/huy`, { lyDo, vanBan });
                      }}
                      onDone={done}
                    >
                      Hủy
                    </ActionButton>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>

      <Card title="Trần trước và sau mỗi phiên bản">
      <Status state={history}>
        {(rows) => (
          <ul className="ui-ds-gon">
            {rows.map((h) => (
              <li key={h.phienBanId}>
                {h.so ?? `#${h.seq}`} (hiệu lực {formatDate(h.ngayHieuLuc)}, <Badge code={h.trangThai} />): trần {formatMoney(h.tranTruoc)} → {formatMoney(h.tranSau)} đồng
              </li>
            ))}
          </ul>
        )}
      </Status>
      </Card>

      <Card title="Lập phụ lục">
      <form
        className="ui-luoi-o"
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <Field label="Số phụ lục">
          <input value={form.so} onChange={(e) => setForm({ ...form, so: e.target.value })} />
        </Field>
        <Field label="Ngày ký">
          <input type="date" value={form.ngayKy} onChange={(e) => setForm({ ...form, ngayKy: e.target.value })} />
        </Field>
        <Field label="Ngày hiệu lực">
          <input type="date" value={form.ngayHieuLuc} onChange={(e) => setForm({ ...form, ngayHieuLuc: e.target.value })} />
        </Field>
        <Field label="Giá trị hợp đồng mới (đồng)">
          <input inputMode="numeric" value={form.giaTri} onChange={(e) => setForm({ ...form, giaTri: e.target.value.replace(/\D/g, '') })} />
        </Field>
        <ActionButton
          action={() =>
            api.post(`/hop-dong/${c.id}/phu-luc`, {
              so: form.so,
              ngayKy: form.ngayKy || null,
              ngayHieuLuc: form.ngayHieuLuc || null,
              giaTri: form.giaTri,
            })
          }
          onDone={done}
        >
          Lập phụ lục (chép BOQ từ phiên bản hiệu lực)
        </ActionButton>
      </form>
      </Card>
    </>
  );
}

function JvTab({ c }: { c: Contract }) {
  const jv = useLoad(
    () =>
      api.get<{
        thanhVien: { id: string; role: string; value: string; paymentContact: string | null; partner: { name: string; isInternal: boolean } }[];
        choPhanBo: { amount: string; note: string } | null;
        doiChieu: { hopLe: boolean; loi: string[]; chenhLech: string; giaTriHopDong: string };
        phanCua368: string;
      }>(`/hop-dong/${c.id}/lien-danh`),
    [c.id],
  );
  return (
    <Status state={jv}>
      {(d) =>
        d.thanhVien.length === 0 ? (
          <EmptyState title="Hợp đồng không có liên danh." />
        ) : (
          <>
            <p>
              Phần việc của 368: <strong>{formatMoney(d.phanCua368)}</strong> đồng / giá trị hợp đồng {formatMoney(d.doiChieu.giaTriHopDong)} đồng ·{' '}
              {d.doiChieu.hopLe ? <Badge code="DAT" /> : <Badge code="CANH_BAO" />}
            </p>
            <Warnings checks={d.doiChieu.loi} />
            <Table>
                <thead>
                  <tr>
                    <th>Thành viên</th>
                    <th>Vai trò</th>
                    <th className="num">Giá trị (đồng)</th>
                    <th>Đầu mối nhận tiền</th>
                  </tr>
                </thead>
                <tbody>
                  {d.thanhVien.map((m) => (
                    <tr key={m.id}>
                      <td>
                        {m.partner.name} {m.partner.isInternal && <Badge code="368" tone="ok" />}
                      </td>
                      <td>{label(m.role)}</td>
                      <td className="num">{formatMoney(m.value)}</td>
                      <td>{m.paymentContact ?? '—'}</td>
                    </tr>
                  ))}
                  {d.choPhanBo && (
                    <tr>
                      <td colSpan={2}>Chờ phân bổ: {d.choPhanBo.note}</td>
                      <td className="num">{formatMoney(d.choPhanBo.amount)}</td>
                      <td />
                    </tr>
                  )}
                </tbody>
              </Table>
          </>
        )
      }
    </Status>
  );
}

function SubcontractTab({ c }: { c: Contract }) {
  const summary = useLoad(
    () =>
      c.direction === 'NHAN_THAU'
        ? api.get<{ hopDongGiaoThau: { id: string; number: string }[]; dong: { lineKey: string; noiDung: string; khoiLuong368: string; daGiaoThau: string; conLai: string; vuot: boolean }[] }>(`/hop-dong/${c.id}/giao-thau`)
        : Promise.resolve(null),
    [c.id],
  );
  if (c.direction === 'GIAO_THAU') {
    return (
      <p>
        Đây là hợp đồng giao thầu của hợp đồng <a href={href(`hop-dong/${c.parentContract?.id}`)}>{c.parentContract?.number}</a>. Khối lượng giao thầu trên mỗi dòng
        không được vượt khối lượng của 368 (SUB-01); vượt cần đề nghị và được duyệt.
      </p>
    );
  }
  return (
    <Status state={summary}>
      {(s) =>
        !s ? null : (
          <>
            <p>
              Hợp đồng giao thầu:{' '}
              {s.hopDongGiaoThau.length === 0
                ? 'chưa có'
                : s.hopDongGiaoThau.map((h, i) => (
                    <span key={h.id}>
                      {i > 0 && ', '}
                      <a href={href(`hop-dong/${h.id}`)}>{h.number}</a>
                    </span>
                  ))}
            </p>
            <Table>
                <thead>
                  <tr>
                    <th>Dòng BOQ</th>
                    <th className="num">Khối lượng của 368</th>
                    <th className="num">Đã giao thầu</th>
                    <th className="num">Còn lại</th>
                  </tr>
                </thead>
                <tbody>
                  {s.dong.map((d) => (
                    <tr key={d.lineKey} className={d.vuot ? 'ui-dong-loi' : undefined}>
                      <td>{d.noiDung}</td>
                      <td className="num">{formatQuantity(d.khoiLuong368)}</td>
                      <td className="num">{formatQuantity(d.daGiaoThau)}</td>
                      <td className="num">{formatQuantity(d.conLai)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
          </>
        )
      }
    </Status>
  );
}

function AdvancesTab({ c }: { c: Contract }) {
  const advances = useLoad(
    () =>
      api.get<
        {
          id: string;
          agreedAmount: string;
          recoveryMethod: string;
          recoveryRateBp: number | null;
          daCap: string;
          daThuHoi: string;
          soDu: string;
          exceptionDecision: string | null;
          disbursements: { id: string; date: string; amount: string; status: string; document: string }[];
          kiemTraPhapLy: CheckView[];
        }[]
      >(`/hop-dong/${c.id}/tam-ung`),
    [c.id],
  );
  const guarantees = useLoad(() => api.get<GuaranteeView[]>(`/bao-lanh?duAnId=${c.projectId}`), [c.projectId]);
  return (
    <>
    <AdvanceCreateForm
      contractId={c.id}
      projectId={c.projectId}
      guarantees={(guarantees.data ?? []).filter((g) => g.contractId === c.id && g.type === 'TAM_UNG')}
      onCreated={advances.reload}
    />
    <Status state={advances}>
      {(rows) =>
        rows.length === 0 ? (
          <EmptyState title="Chưa có tạm ứng." hint="Lập tạm ứng ở khối phía trên khi hợp đồng có thỏa thuận tạm ứng." />
        ) : (
          <ul className="ui-ds-the">
            {rows.map((a) => (
              <li key={a.id} className="ui-the">
                <p>
                  Tạm ứng <strong>{formatMoney(a.agreedAmount)}</strong> đồng · thu hồi {label(a.recoveryMethod)}
                  {a.recoveryRateBp !== null && ` ${formatRateBp(a.recoveryRateBp)}/kỳ`}
                </p>
                <p>
                  Đã cấp {formatMoney(a.daCap)} · đã thu hồi {formatMoney(a.daThuHoi)} · <strong>số dư {formatMoney(a.soDu)}</strong> đồng
                </p>
                {a.exceptionDecision && <p>Quyết định cho phép vượt mức: {a.exceptionDecision}</p>}
                <ul>
                  {a.disbursements.map((d) => (
                    <li key={d.id}>
                      Cấp {formatDate(d.date)}: {formatMoney(d.amount)} đồng ({d.document}) <Badge code={d.status} />
                      {d.status === 'CHO_DUYET' && (
                        <>
                          {' '}
                          <ActionButton action={() => api.post(`/cap-tam-ung/${d.id}/quyet-dinh`, { dongY: true })} onDone={advances.reload}>
                            Duyệt
                          </ActionButton>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
                <Warnings checks={a.kiemTraPhapLy} />
              </li>
            ))}
          </ul>
        )
      }
    </Status>
    </>
  );
}

function RetentionTab({ c }: { c: Contract }) {
  const r = useLoad(
    () =>
      api.get<{ rateBp: number; capAmount: string | null; capRateBp: number | null; releaseType: string; releaseConditionText: string; duocHoanTra: boolean; releaseEvidence: string | null } | null>(
        `/hop-dong/${c.id}/giu-lai`,
      ),
    [c.id],
  );
  return (
    <Status state={r}>
      {(x) =>
        !x ? (
          <EmptyState title="Hợp đồng chưa khai báo tiền giữ lại." />
        ) : (
          <Card title="Tiền giữ lại">
          <dl className="ui-thong-tin">
            <dt>Tỷ lệ giữ lại mỗi kỳ</dt>
            <dd>{formatRateBp(x.rateBp)}</dd>
            <dt>Trần</dt>
            <dd>
              {x.capAmount ? `${formatMoney(x.capAmount)} đồng` : ''} {x.capRateBp !== null ? `${formatRateBp(x.capRateBp)} giá hợp đồng` : ''}
            </dd>
            <dt>Điều kiện hoàn trả</dt>
            <dd>
              {label(x.releaseType)} — {x.releaseConditionText}
            </dd>
            <dt>Được hoàn trả</dt>
            <dd>{x.duocHoanTra ? `Có (${x.releaseEvidence})` : 'Chưa — cần xác nhận điều kiện hoàn trả (PL-19)'}</dd>
          </dl>
          </Card>
        )
      }
    </Status>
  );
}

function GuaranteesTab({ c }: { c: Contract }) {
  const rows = useLoad(() => api.get<GuaranteeView[]>(`/bao-lanh?duAnId=${c.projectId}`), [c.projectId]);
  return (
    <>
      <GuaranteeCreateForm projectId={c.projectId} contractId={c.id} onCreated={rows.reload} />
      <Status state={rows}>{(list) => <GuaranteeTable rows={list.filter((g) => g.contractId === c.id)} />}</Status>
    </>
  );
}

export interface GuaranteeView {
  id: string;
  contractId: string | null;
  type: string;
  letterNumber: string;
  amount: string;
  issueDate: string;
  expiryDate: string;
  trangThaiThucTe: string;
  bank: { name: string };
  beneficiary: { name: string };
  canhBao: string[];
}

export function GuaranteeTable({ rows }: { rows: GuaranteeView[] }) {
  if (rows.length === 0) return <EmptyState title="Không có bảo lãnh." hint="Bảo lãnh hiện ở đây sau khi được ghi vào sổ." />;
  return (
    <Table>
        <thead>
          <tr>
            <th>Loại</th>
            <th>Số thư</th>
            <th>Ngân hàng</th>
            <th>Bên nhận</th>
            <th className="num">Giá trị (đồng)</th>
            <th>Phát hành</th>
            <th>Hết hạn</th>
            <th>Trạng thái</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((g) => (
            <tr key={g.id}>
              <td>{label(g.type)}</td>
              <td>
                {g.letterNumber}
                <Warnings checks={g.canhBao} />
              </td>
              <td>{g.bank.name}</td>
              <td>{g.beneficiary.name}</td>
              <td className="num">{formatMoney(g.amount)}</td>
              <td>{formatDate(g.issueDate)}</td>
              <td>{formatDate(g.expiryDate)}</td>
              <td>
                <Badge code={g.trangThaiThucTe} />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
  );
}

function FilesTab({ c }: { c: Contract }) {
  const files = useLoad(() => api.get<{ id: string; fileName: string; size: number; sha256: string; createdAt: string }[]>(`/tep?doiTuong=Contract&doiTuongId=${c.id}`), [c.id]);
  const [file, setFile] = useState<File | null>(null);
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <Field label="Tệp kèm hợp đồng">
          <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
        <ActionButton
          action={() => {
            if (!file) return Promise.reject(new Error('Chưa chọn tệp.'));
            const form = new FormData();
            form.append('tep', file);
            form.append('doiTuong', 'Contract');
            form.append('doiTuongId', c.id);
            return api.upload('/tep', form);
          }}
          onDone={files.reload}
        >
          Tải lên
        </ActionButton>
      </div>
      <Status state={files}>
        {(list) => list.length === 0 ? <EmptyState title="Chưa có tệp nào." hint="Chọn tệp rồi bấm Tải lên." /> : (
          <ul className="ui-ds-gon">
            {list.map((f) => (
              <li key={f.id}>
                <ActionButton variant="chu" small action={() => downloadFile(`/tep/${f.id}`, f.fileName)}>
                  {f.fileName}
                </ActionButton>{' '}
                <span className="ui-chu-phu ui-chu-nho">
                  {formatDate(f.createdAt)} · SHA-256 {f.sha256.slice(0, 12)}…
                </span>
              </li>
            ))}
          </ul>
        )}
      </Status>
    </>
  );
}

function HistoryTab({ c }: { c: Contract }) {
  const log = useLoad(() => api.get<{ id: string; at: string; action: string; entityType: string; userId: string | null; nhanDoiTuong?: string; nhanHanhDong?: string }[]>(`/hop-dong/${c.id}/lich-su`), [c.id]);
  return (
    <Status state={log}>
      {(rows) => (
        <ul className="ui-ds-gon">
          {rows.map((r) => (
            <li key={r.id}>
              {new Date(r.at).toLocaleString('vi-VN')} — {r.nhanDoiTuong ?? r.entityType} — {r.nhanHanhDong ?? r.action}
            </li>
          ))}
        </ul>
      )}
    </Status>
  );
}
