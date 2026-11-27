// M11-5 (docs/47 mục 6.1, 6.3): sổ thay đổi hợp đồng của dự án và thẻ "Thay đổi" trong chi tiết hợp đồng.
// - PL-25 (TC-PL-018): hai ô tiền tách "phát sinh chờ chấp thuận" khỏi "đã chấp thuận chưa vào phụ lục" — phần chưa được chấp thuận
//   không đưa vào kỳ thanh toán (máy chủ chặn). PL-30: hạn thông báo, nhãn quá hạn chỉ là cảnh báo.
// - Các quy tắc PL-25, PL-26, PL-27, PL-30 đều CHUA-DOI-CHIEU (docs/10, Issue #35): màn hình chỉ nhắc, không khẳng định căn cứ pháp lý.
// - Giá trị của hợp đồng giao thầu bị máy chủ che với người không được xem đơn giá giao thầu: chỉ hiện "(không có quyền xem)".
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { CalendarClock, FilePlus2, FileSpreadsheet, Hourglass, ShieldAlert, Stamp } from 'lucide-react';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, Status, useLoad, usePermission, type Loaded } from '../components/common';
import { Breadcrumb, ButtonLink, Card, CheckInput, DataTable, DateInput, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, TextInput, type Column } from '../components/ui';
import { amendable, HIDDEN_TEXT, KIND_LABELS, registerKpis, registerQuery, STATUS_LABELS, STATUS_TONE, toAmendmentPayload, type ChangeHeader, type MoneyTotal, type OpenLeads } from '../changes/model';
import { formatDate, formatMoney, label } from '../format';
import { href } from '../router';
import type { ChangeQueue } from '../changes/queue';
import { PendingChangeDrafts } from './ChangeDrafts';

interface ContractOption {
  id: string;
  number: string;
  direction: string;
}

const hiddenText = <span className="ui-chu-phu">{HIDDEN_TEXT}</span>;
const money = (value: string | null, row: ChangeHeader) => (value === null ? (row.daCheDonGia ? hiddenText : '—') : formatMoney(value));
const days = (value: number | null) => (value === null ? '—' : String(value));

/** Giá trị một ô tiền: tổng phần xem được; có phần bị che thì ghi rõ, bị che hết thì chỉ hiện "(không có quyền xem)". */
function totalText(total: MoneyTotal): { value: string; note: string } {
  const count = `${total.soThayDoi} thay đổi`;
  if (total.soThayDoi > 0 && total.biChe === total.soThayDoi) return { value: HIDDEN_TEXT, note: count };
  return { value: `${formatMoney(total.tong)} đ`, note: total.biChe ? `${count}, chưa gồm ${total.biChe} thay đổi không có quyền xem giá trị` : count };
}

function noticeCell(r: ChangeHeader) {
  if (r.ngayThongBao) return <span className="ui-khong-xuong-dong">Đã thông báo {formatDate(r.ngayThongBao)}</span>;
  if (!r.hanThongBao) return <span className="ui-chu-phu">{r.hopDongChuaKhaiHanThongBao ? 'Hợp đồng chưa khai' : '—'}</span>;
  return (
    <>
      <span className="ui-khong-xuong-dong">{formatDate(r.hanThongBao)}</span> {r.quaHanThongBao && <StatusBadge tone="loi">Quá hạn thông báo</StatusBadge>}
    </>
  );
}

const baseColumns = (withContract: boolean): Column<ChangeHeader>[] => [
  { key: 'so', header: 'Số hiệu', render: (r) => <a className="ui-khong-xuong-dong" href={href(`thay-doi/${r.id}`)}>{r.so}</a> },
  { key: 'loai', header: 'Loại', render: (r) => <span className="ui-khong-xuong-dong">{KIND_LABELS[r.loai] ?? r.loai}</span> },
  { key: 'tieu-de', header: 'Tiêu đề', wide: true, render: (r) => r.tieuDe },
  ...(withContract ? [{ key: 'hop-dong', header: 'Hợp đồng', render: (r: ChangeHeader) => <a className="ui-khong-xuong-dong" href={href(`hop-dong/${r.hopDongId}/thay-doi`)}>{r.soHopDong ?? '—'}</a> }] : []),
  { key: 'de-nghi', header: 'Giá trị đề nghị (đồng)', numeric: true, render: (r) => (r.loai === 'GIA_HAN' ? '—' : money(r.giaTriDeNghi, r)) },
  { key: 'chap-thuan', header: 'Giá trị chấp thuận (đồng)', numeric: true, render: (r) => (r.loai === 'GIA_HAN' ? '—' : money(r.giaTriChapThuan, r)) },
  { key: 'ngay', header: 'Số ngày đề nghị – chấp thuận', numeric: true, render: (r) => (r.loai === 'GIA_HAN' ? `${days(r.soNgayDeNghi)} – ${days(r.soNgayChapThuan)}` : '—') },
  { key: 'trang-thai', header: 'Trạng thái', render: (r) => <StatusBadge tone={STATUS_TONE[r.trangThai]}>{STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge> },
  { key: 'han', header: 'Hạn thông báo', render: noticeCell },
];

/** Sổ thay đổi của dự án: ô số liệu, hàng lọc, bảng, đầu mối chưa xử lý. */
export function ChangesProjectPage({ projectId, queue }: { projectId: string; queue?: ChangeQueue }) {
  const project = useLoad(() => api.get<{ code: string; name: string }>(`/du-an/${projectId}`), [projectId]);
  const contracts = useLoad(() => api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`), [projectId]);
  const [filters, setFilters] = useState({ hopDongId: '', loai: '', trangThai: '' });
  const query = registerQuery(filters);
  // Ô số liệu tính trên TOÀN BỘ thay đổi của dự án; bảng theo bộ lọc (máy chủ lọc).
  const all = useLoad(() => api.get<ChangeHeader[]>(`/du-an/${projectId}/thay-doi`), [projectId]);
  const filtered = useLoad(() => (query ? api.get<ChangeHeader[]>(`/du-an/${projectId}/thay-doi${query}`) : Promise.resolve(null)), [projectId, query]);
  const leads = useLoad(() => api.get<OpenLeads>(`/du-an/${projectId}/thay-doi/dau-moi`), [projectId]);
  const canCreate = usePermission('THAY_DOI_LAP', projectId);
  const canDraft = usePermission('THAY_DOI_LAP_NHAP', projectId);
  const set = (change: Partial<typeof filters>) => setFilters((old) => ({ ...old, ...change }));
  const create = canCreate || canDraft;

  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Thay đổi hợp đồng' }]} />
      <PageHeader
        title={`Thay đổi hợp đồng${project.data ? ` — ${project.data.name}` : ''}`}
        actions={
          <>
            <ActionButton variant="phu" action={() => downloadFile(`/du-an/${projectId}/thay-doi/xuat-excel${filters.hopDongId ? `?hopDongId=${filters.hopDongId}` : ''}`, 'so-thay-doi-hop-dong.xlsx')}>
              <FileSpreadsheet size={18} aria-hidden="true" /> Xuất Excel
            </ActionButton>
            {create && (
              <ButtonLink href={href(`du-an/${projectId}/thay-doi/lap`)} icon={<FilePlus2 />}>
                Lập thay đổi
              </ButtonLink>
            )}
          </>
        }
      >
        <p className="ui-chu-phu">Phát sinh, điều chỉnh giá, gia hạn tiến độ — từ lúc sự việc xảy ra đến khi bên giao thầu chấp thuận và ghi vào phụ lục.</p>
      </PageHeader>
      {/* M11-5b: nháp lập lúc mất mạng còn trong máy — tự gửi khi có mạng; gửi xong thì tải lại sổ. */}
      <PendingChangeDrafts projectId={projectId} queue={queue} onSynced={all.reload} />
      <Status state={all}>
        {(everything) => {
          // Ô số liệu: mặc định chỉ tính hợp đồng NHẬN THẦU (368 đề nghị bên giao thầu); đang lọc một hợp đồng thì tính hợp đồng đó.
          const scope = filters.hopDongId ? everything.filter((r) => r.hopDongId === filters.hopDongId) : everything.filter((r) => r.chieuHopDong !== 'GIAO_THAU');
          const scopeNote = filters.hopDongId ? 'của hợp đồng đang lọc' : 'các hợp đồng nhận thầu';
          const kpi = registerKpis(scope);
          const waiting = totalText(kpi.phatSinhChoChapThuan);
          const approved = totalText(kpi.daChapThuanChuaVaoPhuLuc);
          const noNotice = [...new Set(everything.filter((r) => r.hopDongChuaKhaiHanThongBao && !['HUY', 'KHONG_CHAP_THUAN', 'DA_VAO_PHU_LUC'].includes(r.trangThai)).map((r) => r.soHopDong ?? '—'))];
          const rows = query ? filtered.data : everything;
          return (
            <>
              <KpiRow>
                <Kpi label="Phát sinh chờ chấp thuận" value={waiting.value} tone="cho" note={`${waiting.note} · ${scopeNote}`} icon={<Hourglass />} />
                <Kpi label="Đã chấp thuận chưa vào phụ lục" value={approved.value} tone="tin" note={`${approved.note} · ${scopeNote}`} icon={<Stamp />} />
                <Kpi label="Số ngày gia hạn chờ chấp thuận" value={`${kpi.ngayGiaHanChoChapThuan} ngày`} tone="nhap" note={scopeNote} icon={<CalendarClock />} />
                <Kpi label="Thay đổi quá hạn thông báo" value={kpi.quaHanThongBao} tone={kpi.quaHanThongBao ? 'loi' : 'dat'} note={kpi.quaHanThongBao ? 'chưa ghi đã thông báo' : 'không có'} icon={<ShieldAlert />} />
              </KpiRow>
              {/* PL-30 (CHUA-DOI-CHIEU): số ngày phải thông báo là điều khoản của từng hợp đồng; chưa khai thì không tính hạn, không nhắc. */}
              {noNotice.length > 0 && (
                <Notice passive tone="cho" title="Hợp đồng chưa khai thời hạn thông báo:">
                  {noNotice.join(', ')}. Phần mềm chưa tính được hạn thông báo với bên giao thầu cho các thay đổi của hợp đồng này (quy tắc PL-30-HAN-THONG-BAO, CHUA-DOI-CHIEU — chỉ cảnh báo).
                </Notice>
              )}
              <div className="ui-thanh ui-thanh-khung" role="group" aria-label="Lọc sổ thay đổi">
                <SelectInput label="Hợp đồng" value={filters.hopDongId} onChange={(e) => set({ hopDongId: e.target.value })}>
                  <option value="">Tất cả hợp đồng</option>
                  {(contracts.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.number} ({label(c.direction).toLowerCase()})
                    </option>
                  ))}
                </SelectInput>
                <SelectInput label="Loại" value={filters.loai} onChange={(e) => set({ loai: e.target.value })}>
                  <option value="">Tất cả loại</option>
                  {Object.entries(KIND_LABELS).map(([code, text]) => (
                    <option key={code} value={code}>
                      {text}
                    </option>
                  ))}
                </SelectInput>
                <SelectInput label="Trạng thái" value={filters.trangThai} onChange={(e) => set({ trangThai: e.target.value })}>
                  <option value="">Tất cả trạng thái</option>
                  {Object.entries(STATUS_LABELS).map(([code, text]) => (
                    <option key={code} value={code}>
                      {text}
                    </option>
                  ))}
                </SelectInput>
              </div>
              {query && filtered.error && <Notice tone="loi">{filtered.error}</Notice>}
              {rows && (
                <DataTable
                  caption="Sổ thay đổi hợp đồng của dự án"
                  columns={baseColumns(true)}
                  rows={rows}
                  rowKey={(r) => r.id}
                  rowTone={(r) => (r.quaHanThongBao ? 'loi' : undefined)}
                  empty={query ? { title: 'Không có thay đổi nào khớp bộ lọc.', hint: 'Bỏ bớt điều kiện lọc để xem toàn bộ sổ.' } : { title: 'Dự án chưa có thay đổi hợp đồng nào.', hint: 'Bấm "Lập thay đổi" khi có phát sinh, điều chỉnh giá hoặc cần gia hạn tiến độ.' }}
                />
              )}
            </>
          );
        }}
      </Status>
      <LeadsCard projectId={projectId} leads={leads} canCreate={create} />
    </section>
  );
}

/** Đầu mối chưa xử lý (docs/47 mục 4.7): phiếu hỏi đáp có ảnh hưởng chi phí, tiến độ và lệnh dừng thi công chưa gắn vào thay đổi nào. */
function LeadsCard({ projectId, leads, canCreate }: { projectId: string; leads: Loaded<OpenLeads>; canCreate: boolean }) {
  const start = (kind: string, id: string) => (canCreate ? <ButtonLink variant="phu" small href={href(`du-an/${projectId}/thay-doi/lap/${kind}/${id}`)}>Lập thay đổi từ đầu mối này</ButtonLink> : null);
  return (
    <Card title="Đầu mối chưa xử lý" aria-label="Đầu mối chưa xử lý">
      <Status state={leads}>
        {(l) =>
          l.hoiDap.length + l.lenhDung.length === 0 ? (
            <p className="ui-chu-phu">Không còn phiếu hỏi đáp có ảnh hưởng hay lệnh dừng thi công nào chưa gắn vào thay đổi.</p>
          ) : (
            <>
              <p className="ui-chu-phu ui-chu-nho">Các mục dưới đây có thể dẫn tới phát sinh hoặc gia hạn nhưng chưa gắn vào thay đổi nào (không tính thay đổi đã hủy). Phần mềm chỉ liệt kê, không tự lập thay đổi.</p>
              <ul className="ui-ds-gon" aria-label="Phiếu hỏi đáp và lệnh dừng chưa gắn vào thay đổi">
                {l.hoiDap.map((r) => (
                  <li key={r.banGhiId}>
                    <a href={href(`du-an/${projectId}/hien-truong/hoi-dap/${r.banGhiId}`)}>Phiếu hỏi đáp {r.so}</a>: {r.tieuDe} {r.anhHuongChiPhi && <StatusBadge tone="cho">Ảnh hưởng chi phí</StatusBadge>} {r.anhHuongTienDo && <StatusBadge tone="cho">Ảnh hưởng tiến độ</StatusBadge>}
                    {r.ghiChuAnhHuong && <span className="ui-chu-phu ui-chu-nho"> — {r.ghiChuAnhHuong}</span>} {start('RFI', r.banGhiId)}
                  </li>
                ))}
                {l.lenhDung.map((o) => (
                  <li key={o.banGhiId}>
                    Lệnh dừng thi công ngày {formatDate(o.ngayDung)}: {o.lyDo} <StatusBadge tone={o.dangDung ? 'loi' : 'nhap'}>{o.dangDung ? 'Đang dừng' : 'Đã cho thi công lại'}</StatusBadge>{' '}
                    <span className="ui-chu-phu ui-chu-nho">{o.soNgayDung} ngày dừng (tham khảo)</span> {start('LENH_DUNG', o.banGhiId)}
                  </li>
                ))}
              </ul>
            </>
          )
        }
      </Status>
    </Card>
  );
}

/**
 * Thẻ "Thay đổi" của chi tiết hợp đồng (docs/47 mục 6.3, 4.4): các thay đổi của hợp đồng và tạo phụ lục NHÁP từ những thay đổi đã
 * chấp thuận. Phụ lục đi tiếp luồng trình ký, duyệt có sẵn; còn nháp thì trần thanh toán chưa đổi.
 */
export function ContractChangesTab({ contractId, projectId, onAmendment }: { contractId: string; projectId: string; onAmendment?: () => void }) {
  const changes = useLoad(() => api.get<ChangeHeader[]>(`/du-an/${projectId}/thay-doi?hopDongId=${contractId}`), [projectId, contractId]);
  const canCreate = usePermission('THAY_DOI_LAP', projectId);
  const canDraft = usePermission('THAY_DOI_LAP_NHAP', projectId);
  const canAmend = usePermission('HOP_DONG_SUA', projectId);
  const [picked, setPicked] = useState<string[]>([]);
  const [form, setForm] = useState({ so: '', ngayKy: '', ngayHieuLuc: '', ghiChu: '' });
  const [created, setCreated] = useState<{ phienBan: { so: string | null; seq: number }; thayDoi: string[]; soDongDoiKhoiLuong: number; soDongMoi: number; soDongDoiDonGia: number; tongChapThuan: string | null } | null>(null);
  const set = (change: Partial<typeof form>) => setForm((old) => ({ ...old, ...change }));
  const toggle = (id: string, on: boolean) => setPicked((old) => (on ? [...old.filter((x) => x !== id), id] : old.filter((x) => x !== id)));

  return (
    <Status state={changes}>
      {(rows) => {
        const ready = rows.filter(amendable);
        const columns: Column<ChangeHeader>[] = [
          ...(canAmend && ready.length
            ? [{
                key: 'chon', header: 'Đưa vào phụ lục',
                render: (r: ChangeHeader) => (amendable(r) ? <CheckInput checked={picked.includes(r.id)} onChange={(e) => toggle(r.id, e.target.checked)}><span className="ui-an">Chọn thay đổi {r.so} để đưa vào phụ lục</span></CheckInput> : null),
              }]
            : []),
          ...baseColumns(false),
          { key: 'phu-luc', header: 'Phụ lục', render: (r) => (r.phuLucId ? <a href={href(`hop-dong/${contractId}/phien-ban`)}>{r.trangThai === 'DA_VAO_PHU_LUC' ? 'Đã vào phụ lục' : 'Trong phụ lục chưa hiệu lực'}</a> : '—') },
        ];
        return (
          <>
            <div className="ui-thanh">
              <ButtonLink variant="phu" href={href(`du-an/${projectId}/thay-doi`)}>
                Sổ thay đổi của dự án
              </ButtonLink>
              {(canCreate || canDraft) && (
                <ButtonLink href={href(`du-an/${projectId}/thay-doi/lap/hop-dong/${contractId}`)} icon={<FilePlus2 />}>
                  Lập thay đổi
                </ButtonLink>
              )}
            </div>
            <DataTable
              caption="Thay đổi của hợp đồng"
              columns={columns}
              rows={rows}
              rowKey={(r) => r.id}
              rowTone={(r) => (r.quaHanThongBao ? 'loi' : undefined)}
              empty={{ title: 'Hợp đồng chưa có thay đổi nào.', hint: 'Lập thay đổi khi có phát sinh, điều chỉnh giá hoặc cần gia hạn tiến độ.' }}
            />
            {created && (
              <Notice tone="dat" onClose={() => setCreated(null)}>
                Đã tạo phụ lục nháp {created.phienBan.so ?? `số thứ tự ${created.phienBan.seq}`} từ thay đổi {created.thayDoi.join(', ')}: {created.soDongDoiKhoiLuong} dòng đổi khối lượng, {created.soDongMoi} dòng mới, {created.soDongDoiDonGia} dòng đổi đơn giá
                {created.tongChapThuan !== null ? `; tổng chấp thuận ${formatMoney(created.tongChapThuan)} đồng` : ''}. Phụ lục còn nháp nên trần thanh toán chưa đổi — <a href={href(`hop-dong/${contractId}/phien-ban`)}>mở thẻ Phiên bản, phụ lục để trình ký</a>.
              </Notice>
            )}
            {canAmend && rows.length > 0 && (
              <Card title="Tạo phụ lục từ thay đổi đã chấp thuận">
                {ready.length === 0 ? (
                  <p className="ui-chu-phu">Chưa có thay đổi nào đã được chấp thuận mà chưa thuộc phụ lục.</p>
                ) : (
                  <form onSubmit={(e) => e.preventDefault()} aria-label="Tạo phụ lục từ thay đổi đã chấp thuận">
                    <p className="ui-chu-phu ui-chu-nho">
                      Đánh dấu các thay đổi ở cột "Đưa vào phụ lục" (đã chọn {picked.length}/{ready.length}). Phần mềm chép BOQ của phiên bản hiện hành, đổi khối lượng theo số được chấp thuận và thêm dòng công việc mới; mỗi thay đổi chỉ thuộc một phụ lục chưa hủy.
                    </p>
                    <div className="ui-luoi-o">
                      <TextInput label="Số phụ lục" required value={form.so} onChange={(e) => set({ so: e.target.value })} />
                      <DateInput label="Ngày ký" value={form.ngayKy} onChange={(e) => set({ ngayKy: e.target.value })} />
                      <DateInput label="Ngày hiệu lực" value={form.ngayHieuLuc} onChange={(e) => set({ ngayHieuLuc: e.target.value })} />
                      <TextInput label="Ghi chú" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
                    </div>
                    <div className="ui-thanh">
                      <ActionButton
                        action={async () => api.post(`/hop-dong/${contractId}/thay-doi/tao-phu-luc`, toAmendmentPayload(picked.filter((id) => ready.some((r) => r.id === id)), form))}
                        onDone={(result) => {
                          setCreated(result as typeof created);
                          setPicked([]);
                          setForm({ so: '', ngayKy: '', ngayHieuLuc: '', ghiChu: '' });
                          changes.reload();
                          onAmendment?.();
                        }}
                      >
                        Tạo phụ lục từ thay đổi đã chấp thuận
                      </ActionButton>
                    </div>
                  </form>
                )}
              </Card>
            )}
          </>
        );
      }}
    </Status>
  );
}
