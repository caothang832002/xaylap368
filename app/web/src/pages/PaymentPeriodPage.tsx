// M4-4 (docs/43 mục 5): một kỳ thanh toán — bảng khối lượng, tổng hợp, bộ hồ sơ, bản in và xuất Excel, các bước của luồng duyệt.
// Giao diện không tự tính tiền: gửi khối lượng, tỷ lệ và số nhập tay rồi hiện lại số máy chủ tính. Quyền và mọi ràng buộc
// (trần thanh toán, PL-13 khi gửi, người lập không tự duyệt) do máy chủ quyết định; ở đây chỉ ẩn bớt nút cho gọn.
// PL-03, PL-04: danh mục hồ sơ và cột biểu mẫu là cấu hình CHUA-DOI-CHIEU — màn hình ghi rõ, không khẳng định đúng mẫu nhà nước.
import { Download, FileSpreadsheet, Printer, Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AccountingStatusBadge } from '../accounting/AccountingStatus';
import { api, downloadFile } from '../api';
import { ApprovalFlow } from '../approvals/ApprovalFlow';
import { ActionButton, Badge, Status, useLoad, usePermission, Warnings } from '../components/common';
import { Breadcrumb, Button, Card, CheckInput, EmptyState, Field, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Table, Tabs, TextInput } from '../components/ui';
import { formatDate, formatMoney, formatQuantity, formatRateBp, label } from '../format';
import {
  availableSteps, HIDDEN_TEXT, initialInputs, parseMoneyInput, STATUS_TONE, toLinesPayload,
  type Dossier, type DossierItem, type LineInputs, type PeriodDetail, type PeriodSummary, type PrintCell, type PrintModel, type Step,
  changeAmountRows, initialPeriodChangeForm, toPeriodChangePayload, type PeriodChangeChoices, type PeriodChangeForm,
  hasGap,
} from '../payments/model';
import { href } from '../router';
import { TrailLink } from '../audit/TrailLink';
import { AssignWorkButton } from '../work/AssignWorkButton';
import { goTo } from './CreateForms';
import { BranchDecisionGate } from '../approvals/BranchDecision';
import { SignaturePanel } from '../signature/SignaturePanel';

const TABS: [string, string][] = [
  ['khoi-luong', 'Khối lượng'],
  ['tong-hop', 'Tổng hợp'],
  ['ho-so', 'Bộ hồ sơ'],
  ['ban-in', 'Bản in'],
];

const hiddenText = <span className="ui-chu-phu">{HIDDEN_TEXT}</span>;
const money = (value: string | null | undefined, hidden?: boolean) => (value === null || value === undefined ? (hidden ? hiddenText : '—') : formatMoney(value));

export function PaymentPeriodPage({ id, tab }: { id: string; tab: string }) {
  const period = useLoad(() => api.get<PeriodDetail>(`/thanh-toan/ky/${id}`), [id]);
  return (
    <section>
      <Status state={period}>{(p) => <Detail p={p} tab={tab} reload={period.reload} />}</Status>
    </section>
  );
}

function Detail({ p, tab, reload }: { p: PeriodDetail; tab: string; reload: () => void }) {
  const contract = useLoad(() => api.get<{ number: string; direction: string }>(`/hop-dong/${p.contractId}`), [p.contractId]);
  const can = {
    lap: usePermission('THANH_TOAN_LAP', p.projectId),
    duyet: usePermission('THANH_TOAN_DUYET', p.projectId),
    chot: usePermission('THANH_TOAN_CHOT', p.projectId),
    huyChot: usePermission('THANH_TOAN_HUY_CHOT', p.projectId),
  };
  const s = p.tongHop;
  const number = contract.data?.number ?? '…';
  return (
    <>
      <div className="ui-khong-in">
        <Breadcrumb items={[{ label: 'Thanh toán', href: href(`du-an/${p.projectId}/thanh-toan/${p.contractId}`) }, { label: `Hợp đồng ${number}`, href: href(`hop-dong/${p.contractId}/thanh-toan`) }, { label: `Kỳ ${p.periodNo}` }]} />
        <PageHeader
          title={`Kỳ thanh toán ${p.periodNo} — hợp đồng ${number}`}
          status={
            <>
              <StatusBadge tone={STATUS_TONE[p.status]}>{label(p.status)}</StatusBadge>
              {/* M15-4: kỳ thầu phụ đã chốt xuất sang kế toán; kỳ nhận thầu không có bản ghi nên không hiện nhãn. */}
              <AccountingStatusBadge source="KY_THANH_TOAN" id={p.id} />
            </>
          }
          actions={
            <>
              <AssignWorkButton projectId={p.projectId} loai="KY_THANH_TOAN" ma={p.id} nhan={`Kỳ ${p.periodNo}`} />
              <TrailLink loai="ky-thanh-toan" id={p.id} />
              <ActionButton variant="phu" action={() => downloadFile(`/thanh-toan/ky/${p.id}/xuat-excel`, `thanh-toan-${number}-ky-${p.periodNo}.xlsx`)}>
                <FileSpreadsheet size={18} aria-hidden="true" /> Xuất Excel
              </ActionButton>
            </>
          }
        >
          <p className="ui-chu-phu">
            Từ {formatDate(p.fromDate)} đến {formatDate(p.toDate)} · theo {p.phienBan.number ?? `phiên bản ${p.phienBan.seq}`} của hợp đồng
            {p.note ? ` · ${p.note}` : ''}
          </p>
        </PageHeader>
        <SignaturePanel loai="THANH_TOAN" doiTuongId={p.id} duocTaiLen={can.lap} />
        <KpiRow>
          <Kpi label="Giá trị thực hiện kỳ này" value={p.tong ? `${formatMoney(p.tong.giaTriKyNay)} đ` : HIDDEN_TEXT} icon={<Wallet />} />
          <Kpi label="Giá trị đề nghị" value={s ? `${formatMoney(s.giaTriDeNghi)} đ` : p.daCheDonGia ? HIDDEN_TEXT : '—'} tone="tin" note={s ? 'sau thuế, đã trừ tạm ứng, giữ lại' : undefined} />
          <Kpi label="Lũy kế đến kỳ này" value={p.tong ? `${formatMoney(p.tong.luyKeDenKyNay)} đ` : HIDDEN_TEXT} tone="nhap" />
          <Kpi label="Trần thanh toán" value={s ? (s.tranThanhToan ? `${formatMoney(s.tranThanhToan)} đ` : 'Chưa có') : p.daCheDonGia ? HIDDEN_TEXT : '—'} tone={s?.vuotTran ? 'loi' : 'dat'} note={s?.vuotTran ? 'lũy kế đang vượt trần' : undefined} />
        </KpiRow>
        {p.returnReason && p.status === 'NHAP' && (
          <Notice passive tone="cho">
            Kỳ đã bị trả lại. Lý do: {p.returnReason}
          </Notice>
        )}
        {p.status === 'HUY' && <Notice passive>Kỳ đã hủy, không tính vào lũy kế. Lý do: {p.cancelReason ?? '—'}</Notice>}
        {p.unlockReason && p.status !== 'DA_CHOT' && <Notice passive>Kỳ đã được hủy chốt. Lý do: {p.unlockReason}</Notice>}
        {(s?.loi ?? []).map((text) => (
          <Notice passive tone="loi" key={text}>
            {text}
          </Notice>
        ))}
        <Warnings checks={s?.canhBao} />
        <StepBar p={p} steps={availableSteps(p.status, can, p.choToiDuyet ?? null)} reload={reload} />
        <Tabs label="Các phần của kỳ thanh toán" active={tab} items={TABS.map(([code, text]) => ({ id: code, label: text, href: href(`thanh-toan/${p.id}/${code}`) }))} />
      </div>
      {tab === 'khoi-luong' && <LinesTab p={p} editable={p.status === 'NHAP' && can.lap} reload={reload} />}
      {tab === 'tong-hop' && <SummaryTab p={p} editable={p.status === 'NHAP' && can.lap} reload={reload} />}
      {/* M14-3: khung Luồng duyệt dùng chung (các cấp, ai đã duyệt, thay cho ai, đang chờ ai). */}
      {tab === 'tong-hop' && <ApprovalFlow key={p.status} loai="KY_THANH_TOAN" chungTuId={p.id} />}
      {tab === 'ho-so' && <DossierTab p={p} editable={can.lap && p.status !== 'DA_CHOT' && p.status !== 'HUY'} subcontract={contract.data?.direction === 'GIAO_THAU'} />}
      {tab === 'ban-in' && <PrintTab id={p.id} />}
    </>
  );
}

/**
 * Gọi `refill` khi máy chủ trả dữ liệu MỚI của kỳ (đối tượng `data` đổi), không gọi ở lần hiện đầu tiên — lần đầu ô nhập đã
 * lấy số ban đầu, gọi lại sẽ xóa mất những gì người dùng vừa gõ.
 */
function useRefill(data: unknown, refill: () => void): void {
  const seen = useRef(data);
  useEffect(() => {
    if (seen.current === data) return;
    seen.current = data;
    refill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
}

// ---------------------------------------------------------------- Luồng duyệt

const reason = (question: string): string => {
  const text = window.prompt(question);
  if (!text?.trim()) throw new Error('Cần ghi lý do.');
  return text.trim();
};

function StepBar({ p, steps, reload }: { p: PeriodDetail; steps: Step[]; reload: () => void }) {
  const [accepted, setAccepted] = useState(p.tongHop?.giaTriDeNghi ?? '');
  const [shortfall, setShortfall] = useState('');
  // GY-0045: số chấp nhận ít hơn số đề nghị thì hiện phần chênh và ô ghi lý do.
  const gap = p.tongHop && accepted && BigInt(accepted) < BigInt(p.tongHop.giaTriDeNghi) ? (BigInt(p.tongHop.giaTriDeNghi) - BigInt(accepted)).toString() : null;
  if (steps.length === 0) return null;
  const post = (path: string, body?: unknown) => api.post(`/thanh-toan/ky/${p.id}/${path}`, body);
  const has = (step: Step) => steps.includes(step);
  return (
    <div className="ui-thanh ui-thanh-khung" role="group" aria-label="Các bước của kỳ thanh toán">
      {has('TRINH_DUYET') && (
        <ActionButton action={() => post('trinh-duyet')} onDone={reload}>
          Trình duyệt
        </ActionButton>
      )}
      {has('DUYET') && (
        // M32-2 (docs/67 mục 6.2): cấp song song (ví dụ nhánh tài chính có việc kiểm hồ sơ thanh toán) — duyệt, trả lại qua hộp duyệt theo nhánh.
        <BranchDecisionGate loai="KY_THANH_TOAN" chungTuId={p.id} send={(d, extra, yKien) => (d === 'DUYET' ? post('duyet', { dongY: true, ...extra }) : post('tra-lai', { lyDo: yKien, ...extra }))} onDone={reload}>
          <ActionButton action={() => post('duyet', { dongY: true })} onDone={reload}>
            Duyệt
          </ActionButton>
        </BranchDecisionGate>
      )}
      {has('GUI') && (
        <ActionButton action={() => post('gui')} onDone={reload} confirm="Gửi hồ sơ thanh toán cho bên giao thầu?">
          Gửi hồ sơ
        </ActionButton>
      )}
      {has('CHAP_NHAN') && (
        <>
          <TextInput label="Giá trị được chấp nhận (đồng)" inputMode="numeric" value={accepted} onChange={(e) => setAccepted(e.target.value.replace(/\D/g, ''))} hint={accepted ? `${formatMoney(accepted)} đồng` : undefined} />
          {gap && <TextInput label="Lý do phần không được chấp nhận" value={shortfall} onChange={(e) => setShortfall(e.target.value)} hint={`Chưa được chấp nhận ${formatMoney(gap)} đồng`} />}
          <ActionButton action={async () => post('chap-nhan', { giaTriDuocChapNhan: parseMoneyInput(accepted, 'Giá trị được chấp nhận'), ...(gap && shortfall.trim() ? { lyDoKhongChapNhan: shortfall.trim() } : {}) })} onDone={reload}>
            Ghi giá trị được chấp nhận
          </ActionButton>
        </>
      )}
      {has('CHOT') && (
        <ActionButton action={() => post('chot')} onDone={reload} confirm="Chốt kỳ? Phần mềm sẽ ghi thu hồi tạm ứng và tiền giữ lại vào sổ.">
          Chốt kỳ
        </ActionButton>
      )}
      {has('TRA_LAI') && (
        <ActionButton variant="phu" action={async () => post('tra-lai', { lyDo: reason('Lý do trả lại kỳ thanh toán:') })} onDone={reload}>
          Trả lại
        </ActionButton>
      )}
      {has('HUY_CHOT') && (
        <ActionButton variant="nguy-hiem" action={async () => post('huy-chot', { lyDo: reason('Lý do hủy chốt kỳ:') })} onDone={reload}>
          Hủy chốt
        </ActionButton>
      )}
      {has('XOA_NHAP') && (
        <ActionButton variant="phu" confirm="Xóa kỳ nháp này?" action={() => api.delete(`/thanh-toan/ky/${p.id}`)} onDone={() => goTo(`du-an/${p.projectId}/thanh-toan/${p.contractId}`)}>
          Xóa nháp
        </ActionButton>
      )}
      {has('HUY') && (
        <ActionButton variant="phu" action={async () => post('huy', { lyDo: reason('Lý do hủy kỳ thanh toán:') })} onDone={reload}>
          Hủy kỳ
        </ActionButton>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Bảng khối lượng

function LinesTab({ p, editable, reload }: { p: PeriodDetail; editable: boolean; reload: () => void }) {
  const [inputs, setInputs] = useState<LineInputs>(() => initialInputs(p.dong));
  // Máy chủ trả số mới (sau khi lưu, trả lại…) thì điền lại ô nhập theo số đó.
  useRefill(p, () => setInputs(initialInputs(p.dong)));
  if (p.dong.length === 0) return <EmptyState title="Phiên bản hợp đồng áp dụng cho kỳ chưa có dòng BOQ." hint="Nhập BOQ cho hợp đồng trước khi lập kỳ thanh toán." />;
  return (
    <>
      <p className="ui-chu-phu ui-chu-nho">
        Khối lượng kỳ này không vượt phần đã nghiệm thu (biên bản đã ký, đạt) chưa thanh toán. Phần trọn gói nhập tỷ lệ hoàn thành lũy kế, không nhập khối lượng chi tiết. Thành tiền do máy chủ tính theo quy tắc làm tròn của hợp đồng.
      </p>
      <Table aria-label="Khối lượng kỳ thanh toán">
        <thead>
          <tr>
            <th>Mã hiệu</th>
            <th>Nội dung</th>
            <th>Đơn vị</th>
            <th className="num">Hợp đồng</th>
            <th className="num">Đã nghiệm thu</th>
            <th className="num">Lũy kế kỳ trước</th>
            <th className="num">Kỳ này</th>
            <th className="num">Lũy kế đến kỳ này</th>
            <th className="num">Đơn giá (đồng)</th>
            <th className="num">Thành tiền kỳ này (đồng)</th>
          </tr>
        </thead>
        <tbody>
          {p.dong.map((l) => {
            const rate = l.cachTinh === 'TY_LE';
            return (
              <tr key={l.lineKey}>
                <td>{l.maHieu ?? '—'}</td>
                <td className="ui-cot-rong">
                  {l.noiDung}
                  {rate && <div className="ui-chu-phu ui-chu-nho">Trọn gói · tính theo tỷ lệ hoàn thành lũy kế</div>}
                  {l.phatSinhChoDuyet && /[1-9]/.test(l.phatSinhChoDuyet) && (
                    <div>
                      <StatusBadge tone="cho">Phát sinh chờ duyệt: {formatQuantity(l.phatSinhChoDuyet)}</StatusBadge>
                    </div>
                  )}
                </td>
                <td>{l.donVi ?? '—'}</td>
                <td className="num">{rate ? '—' : formatQuantity(l.khoiLuongHopDong)}</td>
                <td className="num">{rate ? '—' : formatQuantity(l.luyKeNghiemThu)}</td>
                <td className="num">{rate ? formatRateBp(l.tyLeKyTruoc) : formatQuantity(l.khoiLuongKyTruoc)}</td>
                <td className="num">
                  {editable ? (
                    <input
                      aria-label={rate ? `Tỷ lệ hoàn thành lũy kế (%) của ${l.noiDung}` : `Khối lượng kỳ này của ${l.noiDung}`}
                      inputMode="decimal"
                      value={inputs[l.lineKey] ?? ''}
                      placeholder={rate ? '%' : l.toiDaKyNay ? `tối đa ${formatQuantity(l.toiDaKyNay)}` : undefined}
                      onChange={(e) => setInputs({ ...inputs, [l.lineKey]: e.target.value })}
                    />
                  ) : rate ? (
                    formatRateBp(l.tyLeLuyKe)
                  ) : (
                    formatQuantity(l.khoiLuongKyNay)
                  )}
                </td>
                <td className="num">{rate ? formatRateBp(l.tyLeLuyKe) : formatQuantity(l.khoiLuongLuyKe)}</td>
                <td className="num">{rate ? '—' : money(l.unitPrice, l.daCheDonGia)}</td>
                <td className="num">{money(l.amount, l.daCheDonGia)}</td>
              </tr>
            );
          })}
          <tr>
            <td colSpan={9}>
              <strong>Tổng giá trị thực hiện kỳ này</strong>
            </td>
            <td className="num">
              <strong>{p.tong ? formatMoney(p.tong.giaTriKyNay) : hiddenText}</strong>
            </td>
          </tr>
        </tbody>
      </Table>
      {editable && (
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/thanh-toan/ky/${p.id}`, { dong: toLinesPayload(p.dong, inputs) })} onDone={reload}>
            Lưu khối lượng
          </ActionButton>
          <Button variant="phu" onClick={() => setInputs(initialInputs(p.dong))}>
            Bỏ thay đổi
          </Button>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Tổng hợp kỳ

/** GY-0045: kế toán ghi hoặc sửa lý do phần không được chấp nhận; làm được cả khi kỳ đã chốt vì chỉ là ghi chú, không đổi số tiền. */
function ShortfallForm({ p, current, reload }: { p: PeriodDetail; current: string; reload: () => void }) {
  const mayWrite = usePermission('THANH_TOAN_CHOT', p.projectId);
  const [text, setText] = useState(current);
  if (!mayWrite) return null;
  return (
    <div className="ui-thanh ui-thanh-khung">
      <TextInput label="Lý do phần chưa được chấp nhận" value={text} onChange={(e) => setText(e.target.value)} hint="Chỉ để theo dõi, không đổi số tiền và công nợ." />
      <ActionButton variant="phu" action={() => api.post(`/thanh-toan/ky/${p.id}/ly-do-khong-chap-nhan`, { lyDoKhongChapNhan: text.trim() || null })} onDone={reload}>
        Lưu lý do
      </ActionButton>
    </div>
  );
}

function SummaryTab({ p, editable, reload }: { p: PeriodDetail; editable: boolean; reload: () => void }) {
  const s = p.tongHop;
  if (!s) return <EmptyState title={p.daCheDonGia ? 'Bạn không có quyền xem số tiền của kỳ này.' : 'Kỳ đã hủy, không có tổng hợp.'} hint={p.daCheDonGia ? 'Số tiền của hợp đồng giao thầu chỉ hiện với người được xem đơn giá giao thầu.' : undefined} />;
  const row = (name: string, value: string, note?: string | null, strong = false) => (
    <tr>
      <td>
        {strong ? <strong>{name}</strong> : name}
        {note && <div className="ui-chu-phu ui-chu-nho">{note}</div>}
      </td>
      <td className="num">{strong ? <strong>{formatMoney(value)}</strong> : formatMoney(value)}</td>
    </tr>
  );
  return (
    <>
      <Table aria-label="Tổng hợp kỳ thanh toán">
        <thead>
          <tr>
            <th>Khoản</th>
            <th className="num">Số tiền (đồng)</th>
          </tr>
        </thead>
        <tbody>
          {row('Giá trị thực hiện kỳ này', s.giaTriThucHien)}
          {row('Phát sinh đã duyệt', s.phatSinhDaDuyet, s.canCuPhatSinh)}
          {row('Điều chỉnh giá', s.dieuChinhGia, s.canCuDieuChinhGia)}
          {row('Giá trị kỳ', s.giaTriKy, null, true)}
          {row('Thuế GTGT', s.thueGtgt, s.congThueGtgt ? `Cộng theo thuế suất của hợp đồng (${formatRateBp(s.thueSuatHopDongPhanVan)})` : 'Không cộng: đơn giá coi như đã gồm thuế')}
          {row('Giá trị kỳ sau thuế', s.giaTriSauThue)}
          {row('Thu hồi tạm ứng', s.tamUng.thuHoi, s.tamUng.suaTay ? `Sửa tay (dự kiến ${formatMoney(s.tamUng.thuHoiDuKien)}): ${s.tamUng.lyDoSuaTay ?? ''}` : `Số dư tạm ứng trước kỳ ${formatMoney(s.tamUng.soDuTruocKy)}, sau kỳ ${formatMoney(s.tamUng.soDuSauKy)}`)}
          {row('Tiền giữ lại', s.giuLai.giuLai, s.giuLai.suaTay ? `Sửa tay (dự kiến ${formatMoney(s.giuLai.duKien)}): ${s.giuLai.lyDoSuaTay ?? ''}` : `Đã giữ lại trước kỳ ${formatMoney(s.giuLai.daGiuLaiTruocKy)}${s.giuLai.tran ? `, trần ${formatMoney(s.giuLai.tran)}` : ''}`)}
          {row('Khấu trừ khác', s.tongKhauTruKhac, [...s.khauTruKhac, ...(s.khauTruCapHo ?? [])].map((d) => `${d.dienGiai}: ${formatMoney(d.soTien)}`).join(' · ') || null)}
          {row('Giá trị đề nghị thanh toán kỳ này', s.giaTriDeNghi, null, true)}
          {s.giaTriDuocChapNhan !== null && row('Giá trị được chấp nhận', s.giaTriDuocChapNhan)}
          {hasGap(s.chuaDuocChapNhan) && row('Chưa được chấp nhận', s.chuaDuocChapNhan!, s.lyDoKhongChapNhan ? `Lý do: ${s.lyDoKhongChapNhan}` : 'Chưa ghi lý do')}
          {row('Lũy kế giá trị sau thuế đến kỳ này', s.luyKe.giaTriSauThueDenKyNay, s.tranThanhToan ? `Trần thanh toán ${formatMoney(s.tranThanhToan)}` : 'Chưa có trần thanh toán tại ngày cuối kỳ')}
          {row('Lũy kế giá trị đề nghị đến kỳ này', s.luyKe.deNghiDenKyNay)}
        </tbody>
      </Table>
      {hasGap(s.chuaDuocChapNhan) && <ShortfallForm p={p} current={s.lyDoKhongChapNhan ?? ''} reload={reload} />}
      {s.canDieuChinh.length > 0 && (
        <Card title="Cần điều chỉnh" tone="cho">
          <ul className="ui-ds-gon">
            {s.canDieuChinh.map((a) => (
              <li key={a.id}>{a.lyDo}</li>
            ))}
          </ul>
        </Card>
      )}
      <ChangeAmountsCard p={p} s={s} editable={editable} reload={reload} />
      {editable ? <SummaryForm p={p} s={s} reload={reload} /> : p.status !== 'NHAP' && <p className="ui-chu-phu ui-chu-nho">Các số của kỳ đã được chụp lại khi trình duyệt; muốn sửa thì trả lại kỳ về nháp.</p>}
    </>
  );
}

/**
 * M11-6 (docs/47 mục 4.5, 6.4; PL-25, PL-26 — CHUA-DOI-CHIEU; TC-PL-018): bảng "Phát sinh và điều chỉnh giá theo thay đổi" thay cho ô
 * nhập tự do. Phát sinh, điều chỉnh giá chỉ vào kỳ từ THAY ĐỔI HỢP ĐỒNG ĐÃ CHẤP THUẬN; phần chênh đơn giá do máy chủ tự tính theo
 * dòng kỳ. Giao diện không cộng, không nhân: mọi số là số máy chủ trả.
 */
function ChangeAmountsCard({ p, s, editable, reload }: { p: PeriodDetail; s: PeriodSummary; editable: boolean; reload: () => void }) {
  const a = s.thayDoi;
  const rows = a ? changeAmountRows(a) : [];
  const manualVariation = s.phatSinhNhapTay && s.phatSinhNhapTay !== '0' ? s.phatSinhNhapTay : null;
  const manualAdjustment = s.dieuChinhGiaNhapTay && s.dieuChinhGiaNhapTay !== '0' ? s.dieuChinhGiaNhapTay : null;
  return (
    <Card title="Phát sinh và điều chỉnh giá theo thay đổi">
      {rows.length === 0 && !manualVariation && !manualAdjustment ? (
        <p className="ui-chu-phu">Kỳ này chưa có khoản phát sinh hay điều chỉnh giá nào theo thay đổi hợp đồng.</p>
      ) : (
        <Table aria-label="Phát sinh và điều chỉnh giá theo thay đổi">
          <thead>
            <tr>
              <th>Khoản</th>
              <th>Thay đổi</th>
              <th>Diễn giải</th>
              <th className="num">Số tiền (đồng)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.loai}</td>
                <td>{r.thayDoiId ? <a className="ui-khong-xuong-dong" href={href(`thay-doi/${r.thayDoiId}`)}>{r.so}</a> : r.so || '—'}</td>
                <td className="ui-cot-rong">{r.dienGiai}</td>
                <td className="num">{formatMoney(r.soTien)}</td>
              </tr>
            ))}
            {manualVariation && (
              <tr>
                <td>Phát sinh nhập tay trước đây</td>
                <td>—</td>
                <td className="ui-cot-rong">{s.canCuPhatSinh ?? '—'}</td>
                <td className="num">{formatMoney(manualVariation)}</td>
              </tr>
            )}
            {manualAdjustment && (
              <tr>
                <td>Điều chỉnh giá nhập tay trước đây</td>
                <td>—</td>
                <td className="ui-cot-rong">{s.canCuDieuChinhGia ?? '—'}</td>
                <td className="num">{formatMoney(manualAdjustment)}</td>
              </tr>
            )}
            <tr>
              <td colSpan={3}>
                <strong>Tổng phát sinh của kỳ</strong>
              </td>
              <td className="num">
                <strong>{formatMoney(s.phatSinhDaDuyet)}</strong>
              </td>
            </tr>
            <tr>
              <td colSpan={3}>
                <strong>Tổng điều chỉnh giá của kỳ</strong>
              </td>
              <td className="num">
                <strong>{formatMoney(s.dieuChinhGia)}</strong>
              </td>
            </tr>
          </tbody>
        </Table>
      )}
      <p className="ui-chu-phu ui-chu-nho">
        Chỉ thay đổi hợp đồng đã được chấp thuận mới vào kỳ thanh toán (TC-PL-018). Phần chênh đơn giá do máy chủ tính theo khối lượng của kỳ có ngày cuối kỳ nằm trong khoảng áp dụng. Các quy tắc PL-25, PL-26 đang CHUA-DOI-CHIEU.
        {a?.daChup ? ' Kỳ đã trình duyệt: đây là số đã chụp lại.' : ''}
      </p>
      {editable && <PeriodChangesForm p={p} reload={reload} />}
    </Card>
  );
}

/** Chọn khoản theo thay đổi đưa vào kỳ nháp (PUT /thanh-toan/ky/:id/thay-doi). Máy chủ chặn vượt giá trị chấp thuận, trùng kỳ. */
function PeriodChangesForm({ p, reload }: { p: PeriodDetail; reload: () => void }) {
  const choices = useLoad(() => api.get<PeriodChangeChoices>(`/thanh-toan/ky/${p.id}/thay-doi`), [p.id, p]);
  if (choices.error) return <p className="ui-chu-phu ui-chu-nho">Chưa tải được danh sách khoản đưa vào kỳ: {choices.error}</p>;
  if (!choices.data) return null;
  return <PeriodChangesFields key={JSON.stringify(choices.data.daDua)} p={p} view={choices.data} reload={reload} />;
}

function PeriodChangesFields({ p, view, reload }: { p: PeriodDetail; view: PeriodChangeChoices; reload: () => void }) {
  const [form, setForm] = useState<PeriodChangeForm>(() => initialPeriodChangeForm(view));
  const toggle = (list: 'dieuChinhSoTien' | 'dieuChinhKyTruoc', id: string, on: boolean) => setForm((old) => ({ ...old, [list]: on ? [...old[list], id] : old[list].filter((x) => x !== id) }));
  const c = view.coTheDua;
  const nothing = c.phatSinh.length + c.dieuChinhSoTien.length + c.dieuChinhKyTruoc.length === 0;
  return (
    <form onSubmit={(e) => e.preventDefault()} aria-label="Đưa phát sinh, điều chỉnh giá vào kỳ">
      {!view.choThanhToanTruocPhuLuc && (
        <Notice passive tone="cho">
          Hợp đồng chưa cho thanh toán phát sinh trước khi có phụ lục: phát sinh đã chấp thuận chỉ thanh toán qua dòng BOQ khi phụ lục có hiệu lực. Muốn thanh toán trước, bật ở thẻ Mốc của hợp đồng (mục điều khoản thay đổi).
        </Notice>
      )}
      {nothing && <p className="ui-chu-phu">Không có thay đổi đã chấp thuận nào còn đưa được vào kỳ này.</p>}
      {c.phatSinh.length > 0 && (
        <div className="ui-dong-lap">
          <strong>Phát sinh đã chấp thuận, chưa vào phụ lục</strong>
          {c.phatSinh.map((v) => (
            <TextInput
              key={v.thayDoiId}
              label={`Đưa vào kỳ — ${v.so}: ${v.tieuDe} (đồng)`}
              inputMode="numeric"
              value={form.phatSinh[v.thayDoiId] ?? ''}
              onChange={(e) => setForm((old) => ({ ...old, phatSinh: { ...old.phatSinh, [v.thayDoiId]: e.target.value.replace(/\D/g, '') } }))}
              hint={`Chấp thuận ${formatMoney(v.giaTriChapThuan)}; đã đưa vào các kỳ ${formatMoney(v.daDuaVaoCacKy)}; còn lại ${formatMoney(v.conLai)}. Để trống = không đưa vào kỳ này.`}
            />
          ))}
        </div>
      )}
      {c.dieuChinhSoTien.length > 0 && (
        <div role="group" aria-label="Điều chỉnh giá theo số tiền">
          <strong>Điều chỉnh giá theo số tiền (mỗi dòng chỉ vào một kỳ)</strong>
          {c.dieuChinhSoTien.map((l) => (
            <CheckInput key={l.dongId} checked={form.dieuChinhSoTien.includes(l.dongId)} onChange={(e) => toggle('dieuChinhSoTien', l.dongId, e.target.checked)}>
              {l.so}: {l.dienGiai} — {formatMoney(l.soTien)} đồng
            </CheckInput>
          ))}
        </div>
      )}
      {c.dieuChinhKyTruoc.length > 0 && (
        <div role="group" aria-label="Điều chỉnh cho kỳ trước">
          <strong>Điều chỉnh cho kỳ trước (đơn giá điều chỉnh được chấp thuận sau khi kỳ đó đã trình)</strong>
          {c.dieuChinhKyTruoc.map((l) => (
            <CheckInput key={l.id} checked={form.dieuChinhKyTruoc.includes(l.id)} onChange={(e) => toggle('dieuChinhKyTruoc', l.id, e.target.checked)}>
              Kỳ {l.kyBiAnhHuong}: {l.lyDo}
              {l.soTien !== null ? ` — ${formatMoney(l.soTien)} đồng` : ''}
            </CheckInput>
          ))}
        </div>
      )}
      {!nothing && (
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/thanh-toan/ky/${p.id}/thay-doi`, toPeriodChangePayload(view, form))} onDone={reload}>
            Lưu khoản theo thay đổi
          </ActionButton>
        </div>
      )}
    </form>
  );
}

/** Các số nhập tay của tổng hợp khi kỳ còn nháp. M11-6: phát sinh, điều chỉnh giá không còn nhập tự do ở đây (bảng theo thay đổi ở trên). */
function SummaryForm({ p, s, reload }: { p: PeriodDetail; s: PeriodSummary; reload: () => void }) {
  const categories = useLoad(() => api.get<{ danhMuc: { ma: string; ten: string }[] }>('/cau-hinh/thanh-toan/khau-tru'), []);
  const start = () => ({
    vat: s.congThueGtgt,
    recoveryManual: s.tamUng.suaTay, recovery: s.tamUng.suaTay ? s.tamUng.thuHoi : '', recoveryReason: s.tamUng.lyDoSuaTay ?? '',
    retentionManual: s.giuLai.suaTay, retention: s.giuLai.suaTay ? s.giuLai.giuLai : '', retentionReason: s.giuLai.lyDoSuaTay ?? '',
    deductions: s.khauTruKhac.map((d) => ({ loai: d.loai, dienGiai: d.dienGiai, soTien: d.soTien })),
  });
  const [f, setF] = useState(start);
  useRefill(p, () => setF(start()));
  const set = (change: Partial<ReturnType<typeof start>>) => setF((old) => ({ ...old, ...change }));
  const digits = (text: string) => text.replace(/\D/g, '');
  const setDeduction = (i: number, change: Partial<{ loai: string; dienGiai: string; soTien: string }>) => set({ deductions: f.deductions.map((d, j) => (j === i ? { ...d, ...change } : d)) });
  const options = categories.data?.danhMuc ?? [];
  return (
    <Card title="Sửa số nhập tay của kỳ">
      <form onSubmit={(e) => e.preventDefault()} aria-label="Số nhập tay của kỳ">
        <CheckInput checked={f.vat} onChange={(e) => set({ vat: e.target.checked })}>
          Cộng thuế GTGT theo thuế suất của hợp đồng ({formatRateBp(s.thueSuatHopDongPhanVan)}) vào giá trị đề nghị
        </CheckInput>
        <CheckInput checked={f.recoveryManual} onChange={(e) => set({ recoveryManual: e.target.checked })}>
          Sửa tay số thu hồi tạm ứng (dự kiến {formatMoney(s.tamUng.thuHoiDuKien)} đồng)
        </CheckInput>
        {f.recoveryManual && (
          <div className="ui-luoi-o">
            <TextInput label="Thu hồi tạm ứng kỳ này (đồng)" inputMode="numeric" value={f.recovery} onChange={(e) => set({ recovery: digits(e.target.value) })} />
            <TextInput label="Lý do sửa số thu hồi" value={f.recoveryReason} onChange={(e) => set({ recoveryReason: e.target.value })} />
          </div>
        )}
        <CheckInput checked={f.retentionManual} onChange={(e) => set({ retentionManual: e.target.checked })}>
          Sửa tay số tiền giữ lại (dự kiến {formatMoney(s.giuLai.duKien)} đồng)
        </CheckInput>
        {f.retentionManual && (
          <div className="ui-luoi-o">
            <TextInput label="Tiền giữ lại kỳ này (đồng)" inputMode="numeric" value={f.retention} onChange={(e) => set({ retention: digits(e.target.value) })} />
            <TextInput label="Lý do sửa số giữ lại" value={f.retentionReason} onChange={(e) => set({ retentionReason: e.target.value })} />
          </div>
        )}
        <div className="ui-dong-lap">
          <strong>Khấu trừ khác</strong>
          {f.deductions.map((d, i) => (
            <div key={i} className="ui-luoi-o">
              <SelectInput label={`Loại khấu trừ ${i + 1}`} value={d.loai} onChange={(e) => setDeduction(i, { loai: e.target.value })}>
                <option value="">Chọn</option>
                {options.map((c) => (
                  <option key={c.ma} value={c.ma}>
                    {c.ten}
                  </option>
                ))}
              </SelectInput>
              <TextInput label={`Diễn giải ${i + 1}`} value={d.dienGiai} onChange={(e) => setDeduction(i, { dienGiai: e.target.value })} />
              <TextInput label={`Số tiền khấu trừ ${i + 1} (đồng)`} inputMode="numeric" value={d.soTien} onChange={(e) => setDeduction(i, { soTien: digits(e.target.value) })} />
              <Button variant="phu" onClick={() => set({ deductions: f.deductions.filter((_, j) => j !== i) })}>
                Bỏ khoản {i + 1}
              </Button>
            </div>
          ))}
          <Button variant="phu" onClick={() => set({ deductions: [...f.deductions, { loai: '', dienGiai: '', soTien: '' }] })}>
            Thêm khoản khấu trừ
          </Button>
        </div>
        <div className="ui-thanh">
          <ActionButton
            action={async () =>
              api.put(`/thanh-toan/ky/${p.id}/tong-hop`, {
                congThueGtgt: f.vat,
                thuHoiTamUng: f.recoveryManual ? { soTien: parseMoneyInput(f.recovery, 'Thu hồi tạm ứng'), lyDo: f.recoveryReason.trim() } : null,
                giuLai: f.retentionManual ? { soTien: parseMoneyInput(f.retention, 'Tiền giữ lại'), lyDo: f.retentionReason.trim() } : null,
                khauTruKhac: f.deductions.map((d, i) => {
                  if (!d.loai) throw new Error(`Cần chọn loại cho khoản khấu trừ ${i + 1}.`);
                  return { loai: d.loai, dienGiai: d.dienGiai.trim(), soTien: parseMoneyInput(d.soTien, `Số tiền khấu trừ ${i + 1}`) };
                }),
              })
            }
            onDone={reload}
          >
            Lưu tổng hợp
          </ActionButton>
        </div>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------- Bộ hồ sơ

const DOSSIER_TONE = { DU: 'dat', THIEU: 'loi', KHONG_AP_DUNG: 'nhap' } as const;
const DOSSIER_LABEL = { DU: 'Đủ', THIEU: 'Thiếu', KHONG_AP_DUNG: 'Không áp dụng' } as const;

function DossierTab({ p, editable, subcontract }: { p: PeriodDetail; editable: boolean; subcontract: boolean }) {
  const dossier = useLoad(() => api.get<Dossier>(`/thanh-toan/ky/${p.id}/ho-so`), [p.id]);
  return (
    <>
      <Status state={dossier}>
        {(d) => (
          <>
            {d.du ? <Notice passive tone="dat">Bộ hồ sơ đã đủ các tài liệu bắt buộc.</Notice> : <Notice passive tone="cho">Còn thiếu: {d.thieu.join('; ')}.</Notice>}
            <Table aria-label="Bộ hồ sơ của kỳ">
              <thead>
                <tr>
                  <th>Tài liệu</th>
                  <th>Trạng thái</th>
                  <th>Tệp, ghi chú</th>
                  {editable && <th>Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {d.taiLieu.map((item) => (
                  <tr key={item.ma}>
                    <td className="ui-cot-rong">
                      {item.ten}
                      <div className="ui-chu-phu ui-chu-nho">{item.nguon === 'PHAN_MEM' ? 'Phần mềm xuất (thẻ Bản in, nút Xuất Excel)' : item.batBuoc ? 'Bắt buộc' : 'Không bắt buộc'}</div>
                    </td>
                    <td>
                      <StatusBadge tone={DOSSIER_TONE[item.trangThai]}>{DOSSIER_LABEL[item.trangThai]}</StatusBadge>
                    </td>
                    <td>
                      {item.tep && (
                        <ActionButton variant="chu" small action={() => downloadFile(`/tep/${item.tep!.id}`, item.tep!.fileName)}>
                          <Download size={16} aria-hidden="true" /> {item.tep.fileName}
                        </ActionButton>
                      )}
                      {item.ghiChu && <div className="ui-chu-phu ui-chu-nho">{item.ghiChu}</div>}
                    </td>
                    {editable && <td>{item.nguon === 'TEP' && <DossierActions periodId={p.id} item={item} onDone={dossier.reload} />}</td>}
                  </tr>
                ))}
              </tbody>
            </Table>
            <p className="ui-chu-phu ui-chu-nho">
              Danh mục phiên bản {d.danhMuc.phienBan} ({label(d.danhMuc.trangThaiDoiChieu).toLowerCase()}). {d.ghiChuPhapLy}
            </p>
          </>
        )}
      </Status>
      {subcontract && <SubcontractCheck periodId={p.id} />}
    </>
  );
}

function DossierActions({ periodId, item, onDone }: { periodId: string; item: DossierItem; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  return (
    <div className="ui-thanh">
      <Field label={`Tệp của "${item.ten}"`}>
        <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
      <ActionButton
        small
        action={async () => {
          if (!file) throw new Error('Chưa chọn tệp.');
          const form = new FormData();
          form.append('tep', file);
          form.append('doiTuong', 'PaymentPeriod');
          form.append('doiTuongId', periodId);
          const uploaded = await api.upload<{ id: string }>('/tep', form);
          return api.put(`/thanh-toan/ky/${periodId}/ho-so/${item.ma}`, { tepId: uploaded.id, khongApDung: false });
        }}
        onDone={() => {
          setFile(null);
          onDone();
        }}
      >
        Tải lên và gắn
      </ActionButton>
      {item.trangThai !== 'KHONG_AP_DUNG' && (
        <ActionButton variant="phu" small action={async () => api.put(`/thanh-toan/ky/${periodId}/ho-so/${item.ma}`, { khongApDung: true, ghiChu: reason(`Lý do "${item.ten}" không áp dụng cho kỳ này:`) })} onDone={onDone}>
          Không áp dụng
        </ActionButton>
      )}
    </div>
  );
}

/** Kỳ thầu phụ: lũy kế thanh toán cho thầu phụ so với khối lượng chủ đầu tư đã nghiệm thu trên dòng cha — chỉ cảnh báo. */
function SubcontractCheck({ periodId }: { periodId: string }) {
  const check = useLoad(() => api.get<{ apDung: boolean; dong: { dongChaLineKey: string; noiDung: string; thanhToanThauPhu: string; chuDauTuNghiemThu: string; vuot: boolean }[]; canhBao: string[] }>(`/thanh-toan/ky/${periodId}/doi-chieu-thau-phu`), [periodId]);
  return (
    <Card title="Đối chiếu với khối lượng chủ đầu tư đã nghiệm thu">
      <Status state={check}>
        {(c) =>
          c.dong.length === 0 ? (
            <p className="ui-chu-phu">Chưa có dòng nào gắn với dòng của hợp đồng nhận thầu để đối chiếu.</p>
          ) : (
            <>
              <Warnings checks={c.canhBao} />
              <Table aria-label="Đối chiếu thầu phụ">
                <thead>
                  <tr>
                    <th>Dòng của hợp đồng nhận thầu</th>
                    <th className="num">Lũy kế thanh toán thầu phụ</th>
                    <th className="num">Chủ đầu tư đã nghiệm thu</th>
                  </tr>
                </thead>
                <tbody>
                  {c.dong.map((r) => (
                    <tr key={r.dongChaLineKey} className={r.vuot ? 'ui-dong-loi' : undefined}>
                      <td className="ui-cot-rong">
                        {r.noiDung} {r.vuot && <Badge code="CANH_BAO" />}
                      </td>
                      <td className="num">{formatQuantity(r.thanhToanThauPhu)}</td>
                      <td className="num">{formatQuantity(r.chuDauTuNghiemThu)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <p className="ui-chu-phu ui-chu-nho">Vượt chỉ là cảnh báo, phần mềm không chặn. Tính mọi hợp đồng giao thầu của cùng hợp đồng nhận thầu, đến ngày cuối kỳ này.</p>
            </>
          )
        }
      </Status>
    </Card>
  );
}

// ---------------------------------------------------------------- Bản in

function printCell(cell: PrintCell) {
  if (cell.loai === 'TRONG') return '';
  if (cell.loai === 'CHE') return HIDDEN_TEXT;
  if (cell.loai === 'TIEN') return formatMoney(cell.giaTri);
  if (cell.loai === 'KHOI_LUONG') return formatQuantity(cell.giaTri);
  return cell.giaTri;
}

/** Bản in theo định nghĩa cột cấu hình (cùng bảng với tệp Excel). In bằng chức năng in của trình duyệt. */
function PrintTab({ id }: { id: string }) {
  const model = useLoad(() => api.get<PrintModel>(`/thanh-toan/ky/${id}/ban-in`), [id]);
  return (
    <Status state={model}>
      {(m) => (
        <>
          <div className="ui-thanh ui-khong-in">
            <Button icon={<Printer />} onClick={() => window.print()}>
              In bản này
            </Button>
          </div>
          <h2>{m.bieuMau.bangGiaTri}</h2>
          <p>
            Hợp đồng {m.hopDong.so} · kỳ {m.ky.so} (từ {formatDate(m.ky.tuNgay)} đến {formatDate(m.ky.denNgay)})
            <br />
            Bên giao: {m.hopDong.benGiao} · Bên nhận: {m.hopDong.benNhan}
          </p>
          <Table aria-label={m.bieuMau.bangGiaTri}>
            <thead>
              <tr>
                {m.bang.cot.map((c) => (
                  <th key={c.ma} className={c.so ? 'num' : undefined}>
                    {c.tieuDe}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {m.bang.dong.map((cells, i) => (
                <tr key={i}>
                  {cells.map((cell, j) => (
                    <td key={j} className={m.bang.cot[j].so ? 'num' : undefined}>
                      {printCell(cell)}
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                {m.bang.tong.map((cell, j) => (
                  <td key={j} className={m.bang.cot[j].so ? 'num' : undefined}>
                    <strong>{printCell(cell)}</strong>
                  </td>
                ))}
              </tr>
            </tbody>
          </Table>
          <h2>{m.bieuMau.giayDeNghi}</h2>
          {m.giayDeNghi ? (
            <Table aria-label={m.bieuMau.giayDeNghi}>
              <tbody>
                {m.giayDeNghi.map((line) => (
                  <tr key={line.ma}>
                    <td>{line.nhan}</td>
                    <td className="num">{formatMoney(line.soTien)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <p className="ui-chu-phu">{m.daCheDonGia ? `Số tiền của kỳ: ${HIDDEN_TEXT}` : 'Kỳ đã hủy, không có tổng hợp.'}</p>
          )}
          <p className="ui-chu-phu ui-chu-nho">{m.ghiChuDoiChieu}</p>
        </>
      )}
    </Status>
  );
}
