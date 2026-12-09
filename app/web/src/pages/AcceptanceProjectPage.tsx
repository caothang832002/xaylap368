// M3-3 (docs/42 mục 5): nghiệm thu theo dự án.
// - "Biên bản": danh sách biên bản, lọc theo trạng thái. - "Yêu cầu": yêu cầu nghiệm thu, lập và hủy.
// - "Lũy kế": bảng bốn cột hợp đồng – nhật ký – nghiệm thu – thanh toán theo dòng BOQ (không có đơn giá).
// - "Cấu hình" (PL-15): thành phần ký bắt buộc theo loại nghiệm thu, bật tắt "nội bộ đạt trước".
// Quyền do máy chủ quyết định; giao diện chỉ ẩn bớt nút cho gọn.
// GD-3 (docs/60 mục 3): đầu trang, thanh thẻ, hàng lọc, bảng, ô trống, nút của bộ thành phần chung.
import { ClipboardCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { ACCEPTANCE_TYPES, TYPE_LABELS, type AcceptanceSetting, type SuggestionRow } from '../acceptance/model';
import { ActionButton, Badge, errorText, Field, Status, useLoad, usePermission } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, CheckInput, EmptyState, FormActions, Notice, PageHeader, StatusBadge, Table, Tabs } from '../components/ui';
import { flattenWbs, todayVietnam, type WbsNode } from '../diary/model';
import { loadProjectHeader, optionalPart } from '../external/model';
import { formatDate, formatQuantity, label } from '../format';
import { href } from '../router';

interface RecordRow {
  id: string;
  number: string;
  version: number;
  type: string;
  date: string;
  location: string | null;
  status: string;
  conclusion: string | null;
  contractId: string;
  reacceptsId: string | null;
  soDong: number;
}

interface RequestRow {
  id: string;
  contractId: string;
  type: string;
  wbsNodeId: string | null;
  location: string | null;
  requestedDate: string;
  appointmentDate: string | null;
  requestedById: string;
  note: string | null;
  cancelReason: string | null;
  trangThai: string;
  records: { id: string; number: string; status: string }[];
}

interface ContractOption {
  id: string;
  number: string;
}

const TABS: [string, string][] = [
  ['bien-ban', 'Biên bản'],
  ['yeu-cau', 'Yêu cầu nghiệm thu'],
  ['luy-ke', 'Lũy kế theo dòng BOQ'],
  ['cau-hinh', 'Cấu hình ký'],
];

const STATUS_FILTERS = ['', 'NHAP', 'CHO_KY', 'DA_KY', 'HUY'];

// M8-8: tài khoản ngoài của bên giám sát chỉ có danh sách biên bản đã trình ký của hợp đồng nhận thầu — máy chủ không mở cho họ
// yêu cầu nghiệm thu, lũy kế, cấu hình ký, nên trang không gọi các đường dẫn đó và không hiện nút lập.
const EXTERNAL_TABS: [string, string][] = [['bien-ban', 'Biên bản']];
const EXTERNAL_STATUS_FILTERS = ['', 'CHO_KY', 'DA_KY', 'HUY'];

export function AcceptanceProjectPage({ projectId, tab: requestedTab, external = false }: { projectId: string; tab: string; external?: boolean }) {
  const project = useLoad(() => loadProjectHeader(projectId, external), [projectId, external]);
  const mayWrite = usePermission('NGHIEM_THU_LAP', projectId);
  const canWrite = mayWrite && !external;
  const tabs = external ? EXTERNAL_TABS : TABS;
  const tab = external ? 'bien-ban' : requestedTab;
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Nghiệm thu' }]} />
      <PageHeader
        title={`Nghiệm thu${project.data ? ` — ${project.data.name}` : ''}`}
        actions={
          canWrite && tab === 'bien-ban' ? (
            <ButtonLink href={href(`du-an/${projectId}/nghiem-thu/lap`)} icon={<ClipboardCheck />}>
              Lập biên bản nghiệm thu
            </ButtonLink>
          ) : undefined
        }
      />
      <Tabs label="Các phần của nghiệm thu" active={tab} items={tabs.map(([code, text]) => ({ id: code, label: text, href: href(`du-an/${projectId}/nghiem-thu/${code}`) }))} />
      {external && (
        <Notice tone="tin" passive>
          Chỉ hiện biên bản nhà thầu đã trình ký. Bấm vào số biên bản để xem và ký hoặc trả lại với tư cách của bạn.
        </Notice>
      )}
      {tab === 'bien-ban' && <RecordList projectId={projectId} external={external} />}
      {tab === 'yeu-cau' && <RequestList projectId={projectId} canWrite={canWrite} />}
      {tab === 'luy-ke' && <AcceptanceCumulative projectId={projectId} />}
      {tab === 'cau-hinh' && <SettingView projectId={projectId} />}
    </section>
  );
}

// ---------------------------------------------------------------- Biên bản

export function RecordList({ projectId, external = false }: { projectId: string; external?: boolean }) {
  const [status, setStatus] = useState('');
  const rows = useLoad(() => api.get<RecordRow[]>(`/du-an/${projectId}/nghiem-thu/bien-ban${status ? `?trangThai=${status}` : ''}`), [projectId, status]);
  // M8-8: số hợp đồng là phần phụ với tài khoản ngoài (tư vấn giám sát chỉ xem được hợp đồng khi dự án bật cờ): bị từ chối thì để trống.
  const contracts = useLoad(() => {
    const load = api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`);
    return external ? optionalPart(load, [] as ContractOption[]) : load;
  }, [projectId, external]);
  const contractNo = (id: string) => contracts.data?.find((c) => c.id === id)?.number ?? (contracts.loading ? '…' : '—');
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <Field label="Trạng thái">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {(external ? EXTERNAL_STATUS_FILTERS : STATUS_FILTERS).map((s) => (
              <option key={s} value={s}>
                {s ? label(s) : 'Tất cả'}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Status state={rows}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={external ? 'Chưa có biên bản nghiệm thu nào được trình ký.' : 'Chưa có biên bản nghiệm thu.'} hint={external ? 'Khi nhà thầu trình ký, biên bản sẽ hiện ở đây.' : 'Lập biên bản từ yêu cầu nghiệm thu, hoặc bấm “Lập biên bản nghiệm thu”.'} />
          ) : (
            <Table aria-label="Biên bản nghiệm thu">
                <thead>
                  <tr>
                    <th>Số biên bản</th>
                    <th>Ngày</th>
                    <th>Loại</th>
                    <th>Hợp đồng</th>
                    <th>Vị trí</th>
                    <th className="num">Số dòng</th>
                    <th>Kết luận</th>
                    <th>Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <a href={href(`nghiem-thu/${r.id}`)}>{r.number}</a>
                        {r.version > 1 && <span className="ui-chu-phu ui-chu-nho"> · phiên bản {r.version}</span>}
                        {r.reacceptsId && <span className="ui-chu-phu ui-chu-nho"> · nghiệm thu lại</span>}
                      </td>
                      <td>{formatDate(r.date)}</td>
                      <td>{TYPE_LABELS[r.type] ?? r.type}</td>
                      <td>{contractNo(r.contractId)}</td>
                      <td>{r.location ?? '—'}</td>
                      <td className="num">{r.soDong}</td>
                      <td>{r.conclusion ? <Badge code={r.conclusion} /> : '—'}</td>
                      <td>
                        <Badge code={r.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
          )
        }
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Yêu cầu nghiệm thu

export function RequestList({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const rows = useLoad(() => api.get<RequestRow[]>(`/du-an/${projectId}/nghiem-thu/yeu-cau`), [projectId]);
  const contracts = useLoad(() => api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`), [projectId]);
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`), [projectId]);
  const me = useLoad(() => api.get<{ id: string }>('/toi'), []);
  const nodes = flattenWbs(wbs.data ?? []);
  const [startToken, setStartToken] = useState(0);
  const target = (r: RequestRow) => [nodes.find((n) => n.id === r.wbsNodeId)?.name, r.location].filter(Boolean).join(' · ') || '—';
  return (
    <>
      {canWrite && <RequestForm projectId={projectId} contracts={contracts.data ?? []} nodes={nodes} onCreated={rows.reload} startToken={startToken} />}
      <Status state={rows}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title="Chưa có yêu cầu nghiệm thu." hint="Kỹ thuật hiện trường lập yêu cầu khi công việc sẵn sàng nghiệm thu." action={canWrite ? <Button onClick={() => setStartToken((token) => token + 1)}>Lập yêu cầu nghiệm thu</Button> : undefined} />
          ) : (
            <Table aria-label="Yêu cầu nghiệm thu">
                <thead>
                  <tr>
                    <th>Ngày đề nghị</th>
                    <th>Ngày hẹn</th>
                    <th>Loại</th>
                    <th>Hợp đồng</th>
                    <th>Đối tượng</th>
                    <th>Tình trạng</th>
                    <th className="ui-khong-in">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id}>
                      <td>{formatDate(r.requestedDate)}</td>
                      <td>{formatDate(r.appointmentDate)}</td>
                      <td>{TYPE_LABELS[r.type] ?? r.type}</td>
                      <td>{contracts.data?.find((c) => c.id === r.contractId)?.number ?? '…'}</td>
                      <td>
                        {target(r)}
                        {r.note && <div className="ui-chu-phu ui-chu-nho">{r.note}</div>}
                      </td>
                      <td>
                        <Badge code={r.trangThai} tone={r.trangThai === 'HUY' ? 'bad' : r.trangThai === 'DA_LAP_BIEN_BAN' ? 'ok' : 'warn'} />
                        {r.cancelReason && <div className="ui-chu-phu ui-chu-nho">Lý do hủy: {r.cancelReason}</div>}
                        {r.records.map((b) => (
                          <div key={b.id} className="ui-chu-nho">
                            <a href={href(`nghiem-thu/${b.id}`)}>Biên bản {b.number}</a> ({label(b.status).toLowerCase()})
                          </div>
                        ))}
                      </td>
                      <td className="ui-khong-in">
                        {canWrite && r.trangThai === 'CHO_NGHIEM_THU' && (
                          <>
                            <ButtonLink small href={href(`du-an/${projectId}/nghiem-thu/lap/${r.id}`)}>
                              Lập biên bản
                            </ButtonLink>{' '}
                            {me.data?.id === r.requestedById && (
                              <ActionButton
                                variant="phu"
                                small
                                action={async () => {
                                  const lyDo = window.prompt('Lý do hủy yêu cầu nghiệm thu:');
                                  if (!lyDo?.trim()) throw new Error('Cần ghi lý do hủy.');
                                  return api.post(`/nghiem-thu/yeu-cau/${r.id}/huy`, { lyDo: lyDo.trim() });
                                }}
                                onDone={rows.reload}
                              >
                                Hủy yêu cầu
                              </ActionButton>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
          )
        }
      </Status>
    </>
  );
}

function RequestForm({ projectId, contracts, nodes, onCreated, startToken = 0 }: { projectId: string; contracts: ContractOption[]; nodes: { id: string; label: string }[]; onCreated: () => void; startToken?: number }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (startToken > 0) setOpen(true);
  }, [startToken]);
  const [f, setF] = useState({ hopDongId: '', loai: 'CONG_VIEC', hangMucId: '', viTri: '', ngayDeNghi: todayVietnam(), ngayHen: '', ghiChu: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<typeof f>) => setF((old) => ({ ...old, ...change }));
  if (!open)
    return (
      <p>
        <Button onClick={() => setOpen(true)}>
          Lập yêu cầu nghiệm thu
        </Button>
      </p>
    );
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const hopDongId = f.hopDongId || contracts[0]?.id;
    if (!hopDongId) return setError('Dự án chưa có hợp đồng.');
    if (!f.hangMucId && !f.viTri.trim()) return setError('Cần chỉ rõ đối tượng nghiệm thu: hạng mục hoặc vị trí.');
    setBusy(true);
    try {
      await api.post(`/du-an/${projectId}/nghiem-thu/yeu-cau`, { hopDongId, loai: f.loai, hangMucId: f.hangMucId || null, viTri: f.viTri.trim() || null, ngayDeNghi: f.ngayDeNghi, ngayHen: f.ngayHen || null, ghiChu: f.ghiChu.trim() || null });
      setOpen(false);
      set({ viTri: '', ghiChu: '', ngayHen: '' });
      onCreated();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="ui-the" onSubmit={submit} aria-label="Lập yêu cầu nghiệm thu">
      <div className="ui-luoi-o">
        <Field label="Hợp đồng">
          <select value={f.hopDongId || contracts[0]?.id || ''} onChange={(e) => set({ hopDongId: e.target.value })}>
            {contracts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.number}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Loại nghiệm thu">
          <select value={f.loai} onChange={(e) => set({ loai: e.target.value })}>
            {ACCEPTANCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Hạng mục">
          <select value={f.hangMucId} onChange={(e) => set({ hangMucId: e.target.value })}>
            <option value="">— không chọn —</option>
            {nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Vị trí">
          <input value={f.viTri} onChange={(e) => set({ viTri: e.target.value })} />
        </Field>
        <Field label="Ngày đề nghị">
          <input type="date" value={f.ngayDeNghi} onChange={(e) => set({ ngayDeNghi: e.target.value })} required />
        </Field>
        <Field label="Ngày hẹn nghiệm thu">
          <input type="date" value={f.ngayHen} onChange={(e) => set({ ngayHen: e.target.value })} />
        </Field>
        <Field label="Ghi chú">
          <input value={f.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
        </Field>
      </div>
      {error && <Notice tone="loi">{error}</Notice>}
      <FormActions>
        <Button type="submit" disabled={busy}>
          {busy ? 'Đang lưu…' : 'Lưu yêu cầu'}
        </Button>
        <Button variant="phu" onClick={() => setOpen(false)}>
          Thôi
        </Button>
      </FormActions>
    </form>
  );
}

// ---------------------------------------------------------------- Lũy kế bốn cột theo dòng BOQ

interface Suggestions {
  denNgay: string;
  phienBan: { number: string } | null;
  dong: SuggestionRow[];
}

/** So sánh hai khối lượng dạng chuỗi "123.4500" bằng số nguyên (× 10.000), không qua số thực. */
function scaled(value: string): bigint {
  const [whole, frac = ''] = value.split('.');
  return BigInt(whole) * 10_000n + BigInt(frac.padEnd(4, '0').slice(0, 4));
}

export function AcceptanceCumulative({ projectId }: { projectId: string }) {
  const contracts = useLoad(() => api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`), [projectId]);
  const [contractId, setContractId] = useState('');
  const [until, setUntil] = useState(todayVietnam);
  const selected = contractId || contracts.data?.[0]?.id || '';
  return (
    <>
      <div className="ui-thanh ui-thanh-khung ui-khong-in">
        <Field label="Hợp đồng">
          <select value={selected} onChange={(e) => setContractId(e.target.value)}>
            {(contracts.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.number}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tính đến ngày">
          <input type="date" value={until} onChange={(e) => e.target.value && setUntil(e.target.value)} />
        </Field>
      </div>
      {contracts.data?.length === 0 && <EmptyState title="Dự án chưa có hợp đồng." hint="Bảng lũy kế tính theo dòng BOQ của hợp đồng." />}
      {selected && <CumulativeTable contractId={selected} until={until} />}
    </>
  );
}

function CumulativeTable({ contractId, until }: { contractId: string; until: string }) {
  const data = useLoad(() => api.get<Suggestions>(`/hop-dong/${contractId}/nghiem-thu/goi-y?denNgay=${until}`), [contractId, until]);
  return (
    <Status state={data}>
      {(c) => (
        <>
          <p className="ui-chu-phu ui-chu-nho">
            {c.phienBan ? `Khối lượng hợp đồng theo phiên bản ${c.phienBan.number} hiệu lực tại ngày tra.` : 'Hợp đồng chưa có phiên bản hiệu lực tại ngày tra.'} Nhật ký: chỉ tính nhật ký đã xác nhận. Nghiệm thu: chỉ tính
            biên bản chính thức đã ký và đạt. Thanh toán: chưa có số liệu, sẽ có khi làm phần thanh toán (M4). Bảng không có đơn giá.
          </p>
          <Table aria-label="Lũy kế hợp đồng, nhật ký, nghiệm thu, thanh toán">
              <thead>
                <tr>
                  <th>Mã hiệu</th>
                  <th>Nội dung</th>
                  <th>Đơn vị</th>
                  <th className="num">Hợp đồng</th>
                  <th className="num">Nhật ký đã xác nhận</th>
                  <th className="num">Đã nghiệm thu</th>
                  <th className="num">Đang nghiệm thu</th>
                  <th className="num">Đã làm chưa nghiệm thu</th>
                  <th className="num">Thanh toán</th>
                </tr>
              </thead>
              <tbody>
                {c.dong.map((r) => {
                  const overDiary = scaled(r.luyKeNghiemThu) > scaled(r.luyKeNhatKy);
                  const overContract = scaled(r.luyKeNghiemThu) > scaled(r.khoiLuongHopDong);
                  return (
                    <tr key={r.lineKey} className={overDiary || overContract ? 'ui-dong-loi' : undefined}>
                      <td>{r.maHieu ?? '—'}</td>
                      <td>
                        {r.noiDung}
                        {overDiary && <StatusBadge tone="cho">Nghiệm thu vượt nhật ký</StatusBadge>}
                        {overContract && <StatusBadge tone="cho">Vượt hợp đồng · chờ phát sinh</StatusBadge>}
                      </td>
                      <td>{r.donVi ?? '—'}</td>
                      <td className="num">{formatQuantity(r.khoiLuongHopDong)}</td>
                      <td className="num">{formatQuantity(r.luyKeNhatKy)}</td>
                      <td className="num">{formatQuantity(r.luyKeNghiemThu)}</td>
                      <td className="num">{formatQuantity(r.dangNghiemThu)}</td>
                      <td className="num">{formatQuantity(r.goiY)}</td>
                      <td className="num ui-chu-phu">chưa có</td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
        </>
      )}
    </Status>
  );
}

// ---------------------------------------------------------------- Cấu hình ký (PL-15)

export function SettingView({ projectId }: { projectId: string }) {
  const setting = useLoad(() => api.get<AcceptanceSetting>(`/du-an/${projectId}/nghiem-thu/cau-hinh`), [projectId]);
  const canEdit = usePermission('NGHIEM_THU_CAU_HINH_SUA', projectId);
  return <Status state={setting}>{(s) => <SettingForm key={JSON.stringify(s.vaiTroKy) + String(s.noiBoDatTruoc)} projectId={projectId} setting={s} canEdit={canEdit} onSaved={setting.reload} />}</Status>;
}

function SettingForm({ projectId, setting, canEdit, onSaved }: { projectId: string; setting: AcceptanceSetting; canEdit: boolean; onSaved: () => void }) {
  const [roles, setRoles] = useState(setting.vaiTroKy);
  const [internalFirst, setInternalFirst] = useState(setting.noiBoDatTruoc);
  const [basis, setBasis] = useState(setting.canCu ?? '');
  const toggle = (type: string, role: string, on: boolean) => setRoles((old) => ({ ...old, [type]: on ? [...(old[type] ?? []), role] : (old[type] ?? []).filter((r) => r !== role) }));
  return (
    <>
      <Notice passive tone="cho">
        <Badge code="CANH_BAO" /> Thành phần ký {setting.laMacDinh ? 'đang dùng giá trị mặc định của phần mềm' : 'đã được dự án cấu hình'}. Giá trị mặc định <strong>chưa đối chiếu văn bản gốc</strong> ({setting.trangThaiDoiChieu}, PL-15) —
        dự án cần rà theo hợp đồng và quy định áp dụng. {setting.ghiChuPhapLy}
      </Notice>
      <Table aria-label="Thành phần ký bắt buộc theo loại nghiệm thu">
          <thead>
            <tr>
              <th>Loại nghiệm thu</th>
              {setting.vaiTroCoThe.map((r) => (
                <th key={r.ma}>
                  {label(r.ma)}
                  {!r.coTaiKhoan && <div className="ui-chu-phu ui-chu-nho">chưa có tài khoản — ghi nhận theo tệp</div>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ACCEPTANCE_TYPES.map((type) => (
              <tr key={type}>
                <td>{TYPE_LABELS[type]}</td>
                {setting.vaiTroCoThe.map((r) => (
                  <td key={r.ma}>
                    <input type="checkbox" aria-label={`${TYPE_LABELS[type]}: ${label(r.ma)}`} checked={(roles[type] ?? []).includes(r.ma)} disabled={!canEdit} onChange={(e) => toggle(type, r.ma, e.target.checked)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
      <Card>
      <CheckInput checked={internalFirst} disabled={!canEdit} onChange={(e) => setInternalFirst(e.target.checked)}>
        Nghiệm thu nội bộ phải đạt trước khi mời nghiệm thu với tư vấn, chủ đầu tư
      </CheckInput>
      <Field label="Căn cứ (văn bản thống nhất của dự án, nếu có)">
        <input value={basis} disabled={!canEdit} onChange={(e) => setBasis(e.target.value)} />
      </Field>
      </Card>
      {canEdit ? (
        <p>
          <ActionButton
            action={async () => {
              const empty = ACCEPTANCE_TYPES.find((t) => (roles[t] ?? []).length === 0);
              if (empty) throw new Error(`${TYPE_LABELS[empty]}: cần ít nhất một vai trò ký bắt buộc.`);
              return api.put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: roles, noiBoDatTruoc: internalFirst, canCu: basis.trim() || null });
            }}
            onDone={onSaved}
          >
            Lưu cấu hình
          </ActionButton>
        </p>
      ) : (
        <p className="ui-chu-phu">Bạn chỉ xem được cấu hình này.</p>
      )}
    </>
  );
}
