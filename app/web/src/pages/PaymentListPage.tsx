// M4-4 (docs/43 mục 5): danh sách kỳ thanh toán theo hợp đồng, lập kỳ mới, bảng theo dõi lũy kế thanh toán và tạm ứng còn lại.
// Số tiền của hợp đồng giao thầu bị máy chủ che với người không có quyền (docs/40 mục 5): giao diện chỉ hiện "không có quyền xem".
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { Banknote, HandCoins, Landmark, Wallet } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Badge, Status, useLoad, usePermission } from '../components/common';
import { Breadcrumb, Collapsible, DataTable, DateInput, EmptyState, Field, Kpi, KpiRow, PageHeader, StatusBadge, TextInput, type Column } from '../components/ui';
import { formatDate, formatMoney, label } from '../format';
import { HIDDEN_TEXT, STATUS_TONE, hasGap, type PeriodRow } from '../payments/model';
import { href } from '../router';
import { goTo } from './CreateForms';

interface ContractOption {
  id: string;
  number: string;
  direction: string;
}

const money = (value: string | null, hidden?: boolean) => (value === null ? (hidden ? <span className="ui-chu-phu">{HIDDEN_TEXT}</span> : '—') : formatMoney(value));

/** Trang thanh toán của dự án: chọn hợp đồng rồi xem các kỳ của hợp đồng đó. */
export function PaymentProjectPage({ projectId, contractId }: { projectId: string; contractId: string | null }) {
  const project = useLoad(() => api.get<{ code: string; name: string }>(`/du-an/${projectId}`), [projectId]);
  const contracts = useLoad(() => api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`), [projectId]);
  const selected = contractId ?? contracts.data?.[0]?.id ?? null;
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Thanh toán' }]} />
      <PageHeader title={`Thanh toán${project.data ? ` — ${project.data.name}` : ''}`} />
      <Status state={contracts}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title="Dự án chưa có hợp đồng." hint="Lập hợp đồng và nhập BOQ trước, rồi mới lập kỳ thanh toán." />
          ) : (
            <>
              <div className="ui-thanh ui-thanh-khung">
                <Field label="Hợp đồng">
                  <select value={selected ?? ''} onChange={(e) => goTo(`du-an/${projectId}/thanh-toan/${e.target.value}`)}>
                    {list.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.number} ({label(c.direction).toLowerCase()})
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {selected && <PaymentPeriods key={selected} contractId={selected} projectId={projectId} />}
            </>
          )
        }
      </Status>
    </section>
  );
}

/** Các kỳ thanh toán của một hợp đồng (dùng ở trang thanh toán của dự án và ở thẻ "Thanh toán" của hợp đồng). */
export function PaymentPeriods({ contractId, projectId }: { contractId: string; projectId: string }) {
  const periods = useLoad(() => api.get<PeriodRow[]>(`/hop-dong/${contractId}/thanh-toan/ky`), [contractId]);
  const ceiling = useLoad(() => api.get<{ tran: string | null }>(`/hop-dong/${contractId}/tran`), [contractId]);
  const advances = useLoad(() => api.get<{ soDu: string }[]>(`/hop-dong/${contractId}/tam-ung`), [contractId]);
  const canCreate = usePermission('THANH_TOAN_LAP', projectId);

  const columns: Column<PeriodRow>[] = [
    { key: 'ky', header: 'Kỳ', render: (p) => <a href={href(`thanh-toan/${p.id}`)}>Kỳ {p.periodNo}</a> },
    { key: 'ngay', header: 'Từ ngày – đến ngày', render: (p) => <span className="ui-khong-xuong-dong">{`${formatDate(p.fromDate)} – ${formatDate(p.toDate)}`}</span> },
    { key: 'trang-thai', header: 'Trạng thái', render: (p) => <StatusBadge tone={STATUS_TONE[p.status]}>{label(p.status)}</StatusBadge> },
    { key: 'dong', header: 'Số dòng', numeric: true, render: (p) => p.soDong },
    { key: 'ky-nay', header: 'Giá trị kỳ này (đồng)', numeric: true, render: (p) => money(p.giaTriKyNay, p.daCheDonGia) },
    { key: 'luy-ke', header: 'Lũy kế (đồng)', numeric: true, render: (p) => money(p.luyKeDenKyNay, p.daCheDonGia && p.status !== 'HUY') },
    { key: 'de-nghi', header: 'Đề nghị (đồng)', numeric: true, render: (p) => money(p.giaTriDeNghi, p.daCheDonGia && p.status !== 'HUY') },
    { key: 'chap-nhan', header: 'Được chấp nhận (đồng)', numeric: true, render: (p) => money(p.giaTriDuocChapNhan) },
    {
      // GY-0045: phần đề nghị bên giao thầu không chấp nhận, kèm lý do. Chỉ để xem.
      key: 'chua-chap-nhan',
      header: 'Chưa được chấp nhận (đồng)',
      numeric: true,
      render: (p) => (
        <>
          {money(p.chuaDuocChapNhan ?? null)}
          {hasGap(p.chuaDuocChapNhan) && <div className="ui-chu-phu ui-chu-nho">{p.lyDoKhongChapNhan ?? 'Chưa ghi lý do'}</div>}
        </>
      ),
    },
  ];

  return (
    <Status state={periods}>
      {(rows) => {
        const live = rows.filter((p) => p.status !== 'HUY');
        const last = live.at(-1);
        const hidden = rows.some((p) => p.daCheDonGia);
        const balance = advances.data ? advances.data.reduce((sum, a) => sum + BigInt(a.soDu), 0n).toString() : null;
        const notAccepted = hidden ? 0n : live.reduce((sum, p) => sum + BigInt(p.chuaDuocChapNhan ?? '0'), 0n);
        const requested = hidden || live.some((p) => p.giaTriDeNghi === null) ? null : live.reduce((sum, p) => sum + BigInt(p.giaTriDeNghi!), 0n).toString();
        return (
          <>
            {/* Bảng theo dõi: lũy kế thanh toán và tạm ứng còn lại (docs/43 mục 5). */}
            <KpiRow>
              <Kpi label="Lũy kế giá trị thực hiện" value={hidden ? HIDDEN_TEXT : `${formatMoney(last?.luyKeDenKyNay ?? '0')} đ`} note={`${live.length} kỳ chưa hủy`} icon={<Banknote />} />
              <Kpi label="Lũy kế giá trị đề nghị" value={requested === null ? (hidden ? HIDDEN_TEXT : '—') : `${formatMoney(requested)} đ`} tone="tin" note="sau thuế, đã trừ tạm ứng, giữ lại" icon={<Wallet />} />
              <Kpi label="Tạm ứng còn lại" value={balance === null ? (advances.error ? '—' : '…') : `${formatMoney(balance)} đ`} tone={balance !== null && balance !== '0' ? 'cho' : 'dat'} note="chưa thu hồi theo sổ" icon={<HandCoins />} />
              <Kpi label="Trần thanh toán hôm nay" value={ceiling.data ? (ceiling.data.tran ? `${formatMoney(ceiling.data.tran)} đ` : 'Chưa có') : '…'} tone="nhap" icon={<Landmark />} />
            </KpiRow>
            {canCreate && <PeriodCreateForm contractId={contractId} last={last ?? null} />}
            <DataTable
              caption="Các kỳ thanh toán của hợp đồng"
              columns={columns}
              rows={rows}
              rowKey={(p) => p.id}
              empty={{ title: 'Hợp đồng chưa có kỳ thanh toán.', hint: 'Lập kỳ đầu tiên: phần mềm lấy sẵn khối lượng đã nghiệm thu chưa thanh toán.' }}
            />
            {notAccepted > 0n && (
              <p>
                Lũy kế chưa được chấp nhận: <strong>{formatMoney(notAccepted.toString())} đồng</strong>.{' '}
                <span className="ui-chu-phu ui-chu-nho">Cộng phần chênh giữa số đề nghị và số được chấp nhận của các kỳ, chưa trừ phần đã đưa vào đề nghị của kỳ sau. Số này chỉ để theo dõi, không tính vào công nợ.</span>
              </p>
            )}
            {rows.some((p) => p.status === 'HUY') && (
              <p className="ui-chu-phu ui-chu-nho">
                Kỳ <Badge code="HUY" /> được giữ lại để tra cứu, không tính vào lũy kế.
              </p>
            )}
          </>
        );
      }}
    </Status>
  );
}

/** Lập kỳ mới: chỉ cần khoảng ngày; máy chủ lấy sẵn khối lượng đã nghiệm thu (biên bản đã ký) chưa thanh toán. */
function PeriodCreateForm({ contractId, last }: { contractId: string; last: PeriodRow | null }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  return (
    <Collapsible title="Lập kỳ thanh toán mới">
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <DateInput label="Từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} hint={last ? `Sau ngày cuối kỳ ${last.periodNo} (${formatDate(last.toDate)})` : undefined} />
        <DateInput label="Đến ngày" value={to} onChange={(e) => setTo(e.target.value)} />
        <TextInput label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
        <ActionButton
          action={async () => {
            if (!from || !to) throw new Error('Cần nhập ngày đầu kỳ và ngày cuối kỳ.');
            if (to < from) throw new Error('Ngày cuối kỳ không được trước ngày đầu kỳ.');
            return api.post<{ id: string }>(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: from, denNgay: to, ghiChu: note.trim() || null });
          }}
          onDone={(created) => goTo(`thanh-toan/${(created as { id: string }).id}`)}
        >
          Lập kỳ
        </ActionButton>
      </form>
    </Collapsible>
  );
}
