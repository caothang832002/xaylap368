// M8-11 (docs/58 mục G.3): trang rút gọn cho NHÀ CUNG CẤP (theo khung M8-7) — menu "Báo giá", "Đơn mua".
// - Báo giá: danh sách yêu cầu báo giá mời mình (còn hạn chưa gửi, đã gửi, đã đóng); chi tiết có form nhập giá theo dòng
//   (máy tính: bảng; điện thoại: mỗi dòng một thẻ), gửi hoặc gửi lại trước hạn; các lần mình đã gửi.
// - Đơn mua: đơn đã duyệt trở đi của đối tác mình; nút "Xác nhận đơn", "Đề xuất lịch giao"; chi tiết có phần đã giao, kiểm nhận
//   (đạt, không đạt) và hóa đơn (chỉ khi dự án bật cờ `supplierPayables` — máy chủ trả `xemHoaDon`).
// Chỉ gọi đường dẫn `nha-cung-cap/...` (M8-10). Tiền do máy chủ tính; giao diện chỉ kiểm dạng ô nhập.
// Tệp báo giá (API của M8-10b): đính kèm vào lần gửi mới nhất khi yêu cầu còn hạn; tải lại tệp mình đã gửi ở mọi lần.
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, DataTable, DateInput, Dialog, FormActions, Notice, PageHeader, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import {
  buildDeliveryPlan, buildQuotePayload, initialQuoteForm, QUOTE_FILE_ACCEPT, quoteFileProblem, INSPECTION_RESULT_LABELS, materialName, ORDER_STATUS_LABELS, orderActions, PLAN_STATUS_LABELS, QUOTE_STATE_LABELS, QUOTE_TAB_LABELS, QUOTE_TABS, quoteTabOf,
  type OrderDetail, type OrderRow, type QuoteFile, type QuoteForm, type QuoteRequestDetail, type QuoteRequestRow, type QuoteTab, type SupplierInvoices,
} from '../external/supplier';
import { formatDate, formatMoney, formatQuantity, formatRateBp } from '../format';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';

const stateTone = (s: string) => (s === 'CON_HAN' ? 'cho' : s === 'DA_HUY' ? 'loi' : 'nhap');

function Problems({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <Notice tone="loi">
      <ul className="ui-ds-gon" aria-label="Lỗi cần sửa">
        {items.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </Notice>
  );
}

// ------------------------------------------------------------ Báo giá: danh sách

export function SupplierQuotesPage({ tab, id }: { tab: QuoteTab; id: string | null }) {
  if (id) return <QuoteRequestPage id={id} />;
  return <QuoteRequestList tab={tab} />;
}

function QuoteRequestList({ tab }: { tab: QuoteTab }) {
  const rows = useLoad(() => api.get<QuoteRequestRow[]>('/nha-cung-cap/yeu-cau-bao-gia'), []);
  const columns: Column<QuoteRequestRow>[] = [
    { key: 'so', header: 'Số yêu cầu', render: (r) => <a href={href(`nha-cung-cap/bao-gia/yeu-cau/${r.id}`)}>{r.so}</a> },
    { key: 'duAn', header: 'Dự án', wide: true, render: (r) => r.tenDuAn ?? 'Cấp công ty' },
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
    { key: 'han', header: 'Hạn nhận', render: (r) => formatDate(r.hanNhan) },
    { key: 'soDong', header: 'Số dòng', numeric: true, render: (r) => String(r.soDong) },
    { key: 'daGui', header: 'Lần đã gửi', numeric: true, render: (r) => String(r.soLanDaGui) },
    { key: 'trangThai', header: 'Trạng thái', render: (r) => <StatusBadge tone={stateTone(r.trangThai)}>{QUOTE_STATE_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge> },
  ];
  return (
    <section>
      <PageHeader title="Báo giá">
        <p className="ui-chu-phu">Các yêu cầu báo giá công ty mời đơn vị của bạn. Bạn chỉ thấy báo giá của chính mình.</p>
      </PageHeader>
      <Tabs label="Nhóm yêu cầu báo giá" active={tab} items={QUOTE_TABS.map((t) => ({ id: t, label: QUOTE_TAB_LABELS[t], href: href(`nha-cung-cap/bao-gia/${t}`) }))} />
      <Card title={QUOTE_TAB_LABELS[tab]}>
        <Status state={rows}>
          {(list) => (
            <DataTable
              caption={`Yêu cầu báo giá – ${QUOTE_TAB_LABELS[tab]}`}
              columns={columns}
              rows={list.filter((r) => quoteTabOf(r) === tab)}
              rowKey={(r) => r.id}
              empty={{ title: tab === 'con-han' ? 'Không có yêu cầu nào đang chờ bạn báo giá.' : tab === 'da-gui' ? 'Chưa gửi báo giá nào còn trong hạn.' : 'Chưa có yêu cầu nào đã đóng.' }}
            />
          )}
        </Status>
      </Card>
    </section>
  );
}

// ------------------------------------------------------------ Báo giá: chi tiết và form

function QuoteRequestPage({ id }: { id: string }) {
  const detail = useLoad(() => api.get<QuoteRequestDetail>(`/nha-cung-cap/yeu-cau-bao-gia/${id}`), [id]);
  return (
    <Status state={detail}>
      {(d) => (
        <section>
          <PageHeader title={`Yêu cầu báo giá ${d.so}`} status={<StatusBadge tone={stateTone(d.trangThai)}>{QUOTE_STATE_LABELS[d.trangThai] ?? d.trangThai}</StatusBadge>}>
            <p className="ui-chu-phu">
              <a href={href(`nha-cung-cap/bao-gia/${quoteTabOf({ trangThai: d.trangThai, soLanDaGui: d.baoGiaCuaToi.length })}`)}>← Về danh sách báo giá</a>
            </p>
          </PageHeader>
          <Card title="Thông tin yêu cầu">
            <dl className="ui-thong-tin">
              <dt>Dự án</dt>
              <dd>{d.tenDuAn ?? 'Cấp công ty'}</dd>
              <dt>Ngày yêu cầu</dt>
              <dd>{formatDate(d.ngay)}</dd>
              <dt>Hạn nhận báo giá</dt>
              <dd>{formatDate(d.hanNhan)}</dd>
              <dt>Nơi giao</dt>
              <dd>{d.noiGiao ?? '—'}</dd>
              <dt>Điều kiện giao</dt>
              <dd>{d.dieuKienGiao ?? '—'}</dd>
            </dl>
          </Card>
          {d.trangThai === 'CON_HAN' ? (
            <QuoteFormCard key={`${d.id}-${d.baoGiaCuaToi.length}`} detail={d} onSent={detail.reload} />
          ) : (
            <Card title="Các dòng vật tư">
              <Notice tone="tin" passive>
                Yêu cầu này không còn nhận báo giá.
              </Notice>
              <RequestLinesTable detail={d} />
            </Card>
          )}
          <SentQuotes detail={d} onChange={detail.reload} />
        </section>
      )}
    </Status>
  );
}

function RequestLinesTable({ detail }: { detail: QuoteRequestDetail }) {
  const columns: Column<QuoteRequestDetail['dong'][number]>[] = [
    { key: 'vatTu', header: 'Vật tư', wide: true, render: (l) => materialName(l.vatTu) },
    { key: 'donVi', header: 'Đơn vị', render: (l) => l.vatTu?.donVi ?? '' },
    { key: 'soLuong', header: 'Số lượng', numeric: true, render: (l) => formatQuantity(l.soLuong) },
    { key: 'ngayCan', header: 'Ngày cần', render: (l) => formatDate(l.ngayCan) },
    { key: 'ghiChu', header: 'Ghi chú', wide: true, render: (l) => l.ghiChu ?? '' },
  ];
  return <DataTable caption="Các dòng vật tư cần báo giá" columns={columns} rows={detail.dong} rowKey={(l) => l.id} />;
}

function QuoteFormCard({ detail, onSent }: { detail: QuoteRequestDetail; onSent: () => void }) {
  const narrow = useNarrow();
  const [form, setForm] = useState<QuoteForm>(() => initialQuoteForm(detail));
  const [problems, setProblems] = useState<string[]>([]);
  const resend = detail.baoGiaCuaToi.length > 0;
  const setLine = (lineId: string, patch: Partial<QuoteForm['dong'][string]>) => setForm({ ...form, dong: { ...form.dong, [lineId]: { ...form.dong[lineId]!, ...patch } } });
  const lineInputs = (line: QuoteRequestDetail['dong'][number], index: number) => {
    const value = form.dong[line.id]!;
    const name = `Dòng ${index + 1}`;
    return (
      <>
        <TextInput label={`${name}: đơn giá (đồng)`} inputMode="numeric" value={value.donGia} onChange={(e) => setLine(line.id, { donGia: e.target.value })} hint="Để trống nếu không báo giá dòng này." />
        <TextInput label={`${name}: số lượng cung cấp`} inputMode="decimal" value={value.soLuong} onChange={(e) => setLine(line.id, { soLuong: e.target.value })} />
        <TextInput label={`${name}: vật tư thay thế`} value={value.vatTuThayThe} onChange={(e) => setLine(line.id, { vatTuThayThe: e.target.value })} />
        <TextInput label={`${name}: ghi chú`} value={value.ghiChu} onChange={(e) => setLine(line.id, { ghiChu: e.target.value })} />
      </>
    );
  };
  return (
    <Card title={resend ? 'Gửi lại báo giá (bản mới, bản cũ vẫn giữ)' : 'Nhập báo giá'}>
      <form onSubmit={(e) => e.preventDefault()} aria-label="Form báo giá">
        {narrow ? (
          detail.dong.map((line, index) => (
            <div key={line.id} className="ui-the" role="group" aria-label={`Dòng ${index + 1}: ${materialName(line.vatTu)}`}>
              <p>
                <strong>{materialName(line.vatTu)}</strong> — cần {formatQuantity(line.soLuong)} {line.vatTu?.donVi ?? ''}
                {line.ngayCan ? `, ngày cần ${formatDate(line.ngayCan)}` : ''}
              </p>
              <div className="ui-luoi-o">{lineInputs(line, index)}</div>
            </div>
          ))
        ) : (
          <>
            <RequestLinesTable detail={detail} />
            {detail.dong.map((line, index) => (
              <fieldset key={line.id} className="ui-luoi-o">
                <legend>
                  Dòng {index + 1}: {materialName(line.vatTu)}
                </legend>
                {lineInputs(line, index)}
              </fieldset>
            ))}
          </>
        )}
        <div className="ui-luoi-o">
          <TextInput label="Thời gian giao (ngày)" required inputMode="numeric" value={form.thoiGianGiaoNgay} onChange={(e) => setForm({ ...form, thoiGianGiaoNgay: e.target.value })} />
          <DateInput label="Báo giá có hiệu lực đến" value={form.hieuLucDen} onChange={(e) => setForm({ ...form, hieuLucDen: e.target.value })} />
          <TextInput label="Thuế suất (%)" inputMode="decimal" value={form.thueSuat} onChange={(e) => setForm({ ...form, thueSuat: e.target.value })} hint="Ví dụ 8 hoặc 10. Để trống nếu không áp thuế." />
          <TextInput label="Số ngày nợ" inputMode="numeric" value={form.soNgayNo} onChange={(e) => setForm({ ...form, soNgayNo: e.target.value })} />
          <TextInput label="Điều khoản thanh toán" value={form.dieuKhoanThanhToan} onChange={(e) => setForm({ ...form, dieuKhoanThanhToan: e.target.value })} />
          <TextArea label="Ghi chú" value={form.ghiChu} onChange={(e) => setForm({ ...form, ghiChu: e.target.value })} />
        </div>
        <Problems items={problems} />
        <p className="ui-chu-phu">Tiền trước thuế, tiền thuế và tổng do hệ thống tính sau khi gửi. Gửi xong có thể đính kèm tệp báo giá (PDF, ảnh, Excel, Word) ở phần "Báo giá bạn đã gửi".</p>
        <FormActions>
          <ActionButton
            action={async () => {
              const { payload, problems: found } = buildQuotePayload(detail, form);
              setProblems(found);
              if (!payload) throw new Error('Báo giá chưa hợp lệ, xem các dòng báo lỗi.');
              return api.post(`/nha-cung-cap/yeu-cau-bao-gia/${detail.id}/bao-gia`, payload);
            }}
            onDone={onSent}
          >
            {resend ? 'Gửi lại báo giá' : 'Gửi báo giá'}
          </ActionButton>
        </FormActions>
      </form>
    </Card>
  );
}

function QuoteFiles({ quoteId, files, canAdd, onChange }: { quoteId: string; files: QuoteFile[]; canAdd: boolean; onChange: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [round, setRound] = useState(0);
  const [error, setError] = useState<string | null>(null);
  return (
    <div role="group" aria-label="Tệp báo giá">
      <strong>Tệp báo giá</strong>
      {files.length === 0 ? (
        <p className="ui-chu-phu">Chưa đính kèm tệp nào.</p>
      ) : (
        <ul className="ui-ds-gon">
          {files.map((f) => (
            <li key={f.id}>
              <Button variant="chu" small onClick={() => void downloadFile(`/nha-cung-cap/bao-gia/${quoteId}/tep/${f.id}`, f.tenTep).then(() => setError(null)).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được tệp.'))}>
                {f.tenTep}
              </Button>{' '}
              <span className="ui-chu-phu ui-chu-nho">{formatDate(f.taiLuc)}</span>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="ui-chu-loi" role="alert">
          {error}
        </p>
      )}
      {canAdd && (
        <div className="ui-thanh">
          <label>
            Chọn tệp báo giá
            {/* key đổi sau mỗi lần tải lên để ô chọn tệp trống lại */}
            <input key={round} type="file" accept={QUOTE_FILE_ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <ActionButton
            variant="phu"
            action={() => {
              if (!file) return Promise.reject(new Error('Chưa chọn tệp.'));
              const problem = quoteFileProblem(file.name);
              if (problem) return Promise.reject(new Error(problem));
              const form = new FormData();
              form.append('tep', file);
              return api.upload(`/nha-cung-cap/bao-gia/${quoteId}/tep`, form);
            }}
            onDone={() => {
              setFile(null);
              setRound((n) => n + 1);
              onChange();
            }}
          >
            Đính kèm tệp
          </ActionButton>
        </div>
      )}
    </div>
  );
}

function SentQuotes({ detail, onChange }: { detail: QuoteRequestDetail; onChange: () => void }) {
  if (detail.baoGiaCuaToi.length === 0) return null;
  const lineName = new Map(detail.dong.map((l) => [l.id, materialName(l.vatTu)]));
  return (
    <Card title="Báo giá bạn đã gửi">
      {detail.baoGiaCuaToi.map((q) => (
        <div key={q.id} role="group" aria-label={`Lần gửi ${q.phienBan}`}>
          <h3>
            Lần {q.phienBan} – gửi ngày {formatDate(q.guiLuc)} {q.banMoiNhat && <StatusBadge tone="tin">Bản đang dùng</StatusBadge>}
          </h3>
          <DataTable
            caption={`Lần gửi ${q.phienBan}`}
            columns={[
              { key: 'vatTu', header: 'Vật tư', wide: true, render: (l) => lineName.get(l.dongYeuCauId) ?? 'Vật tư' },
              { key: 'soLuong', header: 'Số lượng', numeric: true, render: (l) => formatQuantity(l.soLuongCungCap) },
              { key: 'donGia', header: 'Đơn giá', numeric: true, render: (l) => formatMoney(l.donGia) },
              { key: 'thanhTien', header: 'Thành tiền', numeric: true, render: (l) => formatMoney(l.thanhTien) },
              { key: 'thayThe', header: 'Thay thế', render: (l) => l.vatTuThayThe ?? '' },
            ]}
            rows={q.dong}
            rowKey={(l) => l.dongYeuCauId}
          />
          <p>
            Trước thuế {formatMoney(q.tienTruocThue)} · Thuế {q.thueSuatPhanVan === null ? '—' : formatRateBp(q.thueSuatPhanVan)} = {formatMoney(q.tienThue)} · Tổng <strong>{formatMoney(q.tongTien)}</strong> · Giao trong {q.thoiGianGiaoNgay ?? '—'} ngày
          </p>
          {q.lyDoLoai && <Notice tone="cho" passive>Không được xét: {q.lyDoLoai}</Notice>}
          <QuoteFiles quoteId={q.id} files={q.tep ?? []} canAdd={q.banMoiNhat && detail.trangThai === 'CON_HAN'} onChange={onChange} />
        </div>
      ))}
    </Card>
  );
}

// ------------------------------------------------------------ Đơn mua

export function SupplierOrdersPage({ id }: { id: string | null }) {
  return id ? <OrderPage id={id} /> : <OrderList />;
}

function OrderList() {
  const rows = useLoad(() => api.get<OrderRow[]>('/nha-cung-cap/don-mua'), []);
  const columns: Column<OrderRow>[] = [
    { key: 'so', header: 'Số đơn', render: (o) => <a href={href(`nha-cung-cap/don-mua/${o.id}`)}>{o.so}</a> },
    { key: 'duAn', header: 'Dự án', wide: true, render: (o) => o.tenDuAn ?? '—' },
    { key: 'ngay', header: 'Ngày đơn', render: (o) => formatDate(o.ngay) },
    { key: 'giao', header: 'Ngày giao dự kiến', render: (o) => formatDate(o.ngayGiaoDuKien) },
    { key: 'tong', header: 'Tổng tiền', numeric: true, render: (o) => formatMoney(o.tongTien) },
    { key: 'trangThai', header: 'Trạng thái', render: (o) => <StatusBadge tone={o.trangThai === 'DA_DUYET' ? 'tin' : 'nhap'}>{ORDER_STATUS_LABELS[o.trangThai] ?? o.trangThai}</StatusBadge> },
    { key: 'xacNhan', header: 'Đã xác nhận', render: (o) => (o.daXacNhan ? `Có (${formatDate(o.xacNhanLuc)})` : o.trangThai === 'DA_DUYET' ? <StatusBadge tone="cho">Chưa xác nhận</StatusBadge> : '—') },
  ];
  return (
    <section>
      <PageHeader title="Đơn mua">
        <p className="ui-chu-phu">Đơn mua đã duyệt của đơn vị bạn. Bấm số đơn để xác nhận, đề xuất lịch giao và xem phần đã giao.</p>
      </PageHeader>
      <Card title="Đơn mua">
        <Status state={rows}>{(list) => <DataTable caption="Đơn mua của đơn vị tôi" columns={columns} rows={list} rowKey={(o) => o.id} rowTone={(o) => (o.trangThai === 'DA_DUYET' && !o.daXacNhan ? 'cho' : undefined)} empty={{ title: 'Chưa có đơn mua nào đã duyệt.' }} />}</Status>
      </Card>
    </section>
  );
}

function OrderPage({ id }: { id: string }) {
  const order = useLoad(() => api.get<OrderDetail>(`/nha-cung-cap/don-mua/${id}`), [id]);
  const [dialog, setDialog] = useState<'xac-nhan' | 'lich-giao' | null>(null);
  return (
    <Status state={order}>
      {(o) => {
        const can = orderActions(o);
        const lineName = new Map(o.dong.map((l) => [l.id, materialName(l.vatTu)]));
        return (
          <section>
            <PageHeader
              title={`Đơn mua ${o.so}`}
              status={<StatusBadge tone={o.trangThai === 'DA_DUYET' ? 'tin' : 'nhap'}>{ORDER_STATUS_LABELS[o.trangThai] ?? o.trangThai}</StatusBadge>}
              actions={
                <>
                  {can.xacNhan && <Button onClick={() => setDialog('xac-nhan')}>Xác nhận đơn</Button>}
                  {can.lichGiao && (
                    <Button variant="phu" onClick={() => setDialog('lich-giao')}>
                      Đề xuất lịch giao
                    </Button>
                  )}
                </>
              }
            >
              <p className="ui-chu-phu">
                <a href={href('nha-cung-cap/don-mua')}>← Về danh sách đơn mua</a>
              </p>
            </PageHeader>
            <Card title="Thông tin đơn">
              <dl className="ui-thong-tin">
                <dt>Ngày đơn</dt>
                <dd>{formatDate(o.ngay)}</dd>
                <dt>Ngày giao dự kiến</dt>
                <dd>{formatDate(o.ngayGiaoDuKien)}</dd>
                <dt>Điều kiện giao</dt>
                <dd>{o.dieuKienGiao ?? '—'}</dd>
                <dt>Điều khoản thanh toán</dt>
                <dd>{o.dieuKhoanThanhToan ?? '—'}</dd>
                <dt>Tổng tiền</dt>
                <dd>
                  {formatMoney(o.tienTruocThue)} + thuế {formatMoney(o.tienThue)} = <strong>{formatMoney(o.tongTien)}</strong>
                </dd>
                <dt>Xác nhận của bạn</dt>
                <dd>{o.daXacNhan ? `Đã xác nhận ngày ${formatDate(o.xacNhanLuc)}${o.ghiChuXacNhan ? ` – ${o.ghiChuXacNhan}` : ''}` : 'Chưa xác nhận'}</dd>
              </dl>
              <DataTable
                caption="Các dòng của đơn mua"
                columns={[
                  { key: 'vatTu', header: 'Vật tư', wide: true, render: (l) => materialName(l.vatTu) },
                  { key: 'donVi', header: 'Đơn vị', render: (l) => l.vatTu?.donVi ?? '' },
                  { key: 'soLuong', header: 'Số lượng đặt', numeric: true, render: (l) => formatQuantity(l.soLuong) },
                  { key: 'donGia', header: 'Đơn giá', numeric: true, render: (l) => formatMoney(l.donGia) },
                  { key: 'thanhTien', header: 'Thành tiền', numeric: true, render: (l) => formatMoney(l.thanhTien) },
                  { key: 'daNhan', header: 'Đã nhận', numeric: true, render: (l) => formatQuantity(l.daNhan) },
                ]}
                rows={o.dong}
                rowKey={(l) => l.id}
              />
            </Card>
            <Card title="Lịch giao đã đề xuất">
              <p className="ui-chu-phu">Ngày giao dự kiến của đơn chỉ đổi khi phòng vật tư chấp nhận lịch giao.</p>
              <DataTable
                caption="Lịch giao đã đề xuất"
                columns={[
                  { key: 'dot', header: 'Đợt', render: (p) => `Đợt ${p.dot}` },
                  { key: 'ngay', header: 'Ngày giao', render: (p) => formatDate(p.ngay) },
                  { key: 'dong', header: 'Vật tư', wide: true, render: (p) => p.dong.map((d) => `${lineName.get(d.dongDonMuaId) ?? 'Vật tư'}: ${formatQuantity(d.soLuong)}`).join('; ') },
                  { key: 'trangThai', header: 'Trạng thái', render: (p) => <StatusBadge tone={p.trangThai === 'CHAP_NHAN' ? 'dat' : p.trangThai === 'TU_CHOI' ? 'loi' : 'cho'}>{PLAN_STATUS_LABELS[p.trangThai] ?? p.trangThai}</StatusBadge> },
                  { key: 'ghiChu', header: 'Ghi chú', wide: true, render: (p) => [p.ghiChu, p.ghiChuXuLy ? `Phòng vật tư: ${p.ghiChuXuLy}` : null].filter(Boolean).join(' · ') },
                ]}
                rows={o.lichGiao}
                rowKey={(p) => p.id}
                empty={{ title: 'Chưa đề xuất lịch giao nào.' }}
              />
            </Card>
            <Card title="Đã giao và kiểm nhận">
              <DataTable
                caption="Phiếu nhập đã ghi sổ"
                columns={[
                  { key: 'so', header: 'Số phiếu nhập', render: (v) => v.soPhieu },
                  { key: 'ngay', header: 'Ngày', render: (v) => formatDate(v.ngay) },
                  { key: 'dong', header: 'Vật tư đã nhận', wide: true, render: (v) => v.dong.map((d) => `${materialName(d.vatTu)}: ${formatQuantity(d.soLuong)}`).join('; ') },
                ]}
                rows={o.daGiao}
                rowKey={(v) => v.soPhieu}
                empty={{ title: 'Chưa có phiếu nhập nào ghi sổ cho đơn này.' }}
              />
              {o.kiemNhan.map((k) => (
                <div key={k.so} role="group" aria-label={`Biên bản kiểm nhận ${k.so}`}>
                  <h3>
                    Biên bản kiểm nhận {k.so} – {formatDate(k.luc)} <StatusBadge tone={k.ketQua === 'DAT' ? 'dat' : k.ketQua === 'KHONG_DAT' ? 'loi' : 'cho'}>{INSPECTION_RESULT_LABELS[k.ketQua] ?? k.ketQua}</StatusBadge>
                  </h3>
                  <DataTable
                    caption={`Kiểm nhận ${k.so}`}
                    columns={[
                      { key: 'vatTu', header: 'Vật tư', wide: true, render: (l) => materialName(l.vatTu) },
                      { key: 'giao', header: 'Giao', numeric: true, render: (l) => formatQuantity(l.soLuongGiao) },
                      { key: 'dat', header: 'Đạt', numeric: true, render: (l) => formatQuantity(l.soLuongDat) },
                      { key: 'khongDat', header: 'Không đạt', numeric: true, render: (l) => formatQuantity(l.soLuongKhongDat) },
                      { key: 'lyDo', header: 'Lý do không đạt', wide: true, render: (l) => [l.lyDoKhongDat, l.ghiChuKhongDat].filter(Boolean).join(' – ') },
                    ]}
                    rows={k.dong}
                    rowKey={(_, i) => String(i)}
                  />
                </div>
              ))}
            </Card>
            {o.xemHoaDon && <InvoicesCard orderId={o.id} />}
            <Dialog open={dialog === 'xac-nhan'} title={`Xác nhận đơn ${o.so}`} onClose={() => setDialog(null)}>
              <ConfirmOrderForm
                order={o}
                onDone={() => {
                  setDialog(null);
                  order.reload();
                }}
              />
            </Dialog>
            <Dialog open={dialog === 'lich-giao'} title={`Đề xuất lịch giao cho đơn ${o.so}`} onClose={() => setDialog(null)}>
              <DeliveryPlanForm
                order={o}
                onDone={() => {
                  setDialog(null);
                  order.reload();
                }}
              />
            </Dialog>
          </section>
        );
      }}
    </Status>
  );
}

function ConfirmOrderForm({ order, onDone }: { order: OrderDetail; onDone: () => void }) {
  const [note, setNote] = useState('');
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <p>Xác nhận bạn nhận đơn mua này với số lượng, đơn giá như trên. Chỉ xác nhận được một lần; ngày giao đề xuất riêng ở nút "Đề xuất lịch giao".</p>
      <TextArea label="Ghi chú (không bắt buộc)" value={note} onChange={(e) => setNote(e.target.value)} />
      <FormActions>
        <ActionButton action={() => api.post(`/nha-cung-cap/don-mua/${order.id}/xac-nhan`, { ghiChu: note.trim() || null })} onDone={onDone}>
          Xác nhận đơn
        </ActionButton>
      </FormActions>
    </form>
  );
}

function DeliveryPlanForm({ order, onDone }: { order: OrderDetail; onDone: () => void }) {
  const [form, setForm] = useState<{ ngay: string; ghiChu: string; soLuong: Record<string, string> }>({ ngay: '', ghiChu: '', soLuong: {} });
  const [problems, setProblems] = useState<string[]>([]);
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <p className="ui-chu-phu">Mỗi lần đề xuất là một đợt giao. Phòng vật tư xem và chấp nhận thì ngày giao dự kiến của đơn mới đổi.</p>
      <div className="ui-luoi-o">
        <DateInput label="Ngày giao" required value={form.ngay} onChange={(e) => setForm({ ...form, ngay: e.target.value })} />
        {order.dong.map((line, index) => (
          <TextInput
            key={line.id}
            label={`Dòng ${index + 1}: ${materialName(line.vatTu)} (đặt ${formatQuantity(line.soLuong)} ${line.vatTu?.donVi ?? ''})`.replace(/\s+\)/, ')')}
            inputMode="decimal"
            value={form.soLuong[line.id] ?? ''}
            onChange={(e) => setForm({ ...form, soLuong: { ...form.soLuong, [line.id]: e.target.value } })}
            hint="Để trống nếu đợt này không giao dòng này."
          />
        ))}
        <TextArea label="Ghi chú" value={form.ghiChu} onChange={(e) => setForm({ ...form, ghiChu: e.target.value })} />
      </div>
      <Problems items={problems} />
      <FormActions>
        <ActionButton
          action={async () => {
            const { payload, problems: found } = buildDeliveryPlan(order, form);
            setProblems(found);
            if (!payload) throw new Error('Lịch giao chưa hợp lệ, xem các dòng báo lỗi.');
            return api.post(`/nha-cung-cap/don-mua/${order.id}/lich-giao`, payload);
          }}
          onDone={onDone}
        >
          Gửi đề xuất lịch giao
        </ActionButton>
      </FormActions>
    </form>
  );
}

function InvoicesCard({ orderId }: { orderId: string }) {
  const invoices = useLoad(() => api.get<SupplierInvoices>(`/nha-cung-cap/don-mua/${orderId}/hoa-don`), [orderId]);
  return (
    <Card title="Hóa đơn và thanh toán">
      <Status state={invoices}>
        {(v) => (
          <>
            <DataTable
              caption="Hóa đơn của đơn mua"
              columns={[
                { key: 'so', header: 'Số hóa đơn', render: (h) => [h.kyHieu, h.so].filter(Boolean).join(' ') },
                { key: 'ngay', header: 'Ngày', render: (h) => formatDate(h.ngay) },
                { key: 'tong', header: 'Tổng tiền', numeric: true, render: (h) => formatMoney(h.tongTien) },
                { key: 'doiChieu', header: 'Đối chiếu', wide: true, render: (h) => (h.doiChieu === 'KHOP' ? <StatusBadge tone="dat">Khớp</StatusBadge> : <><StatusBadge tone="cho">Bị giữ</StatusBadge> {h.lyDoGiu}</>) },
                { key: 'daTra', header: 'Đã trả', numeric: true, render: (h) => formatMoney(h.daTra) },
                { key: 'conPhaiTra', header: 'Còn phải trả', numeric: true, render: (h) => formatMoney(h.conPhaiTra) },
              ]}
              rows={v.hoaDon}
              rowKey={(h) => h.id}
              empty={{ title: 'Chưa có hóa đơn nào ghi nhận cho đơn này.' }}
            />
            {v.hoaDon.length > 0 && (
              <p>
                Tổng hóa đơn <strong>{formatMoney(v.tong.tongTien)}</strong> · Đã trả <strong>{formatMoney(v.tong.daTra)}</strong> · Còn phải trả <strong>{formatMoney(v.tong.conPhaiTra)}</strong>
              </p>
            )}
          </>
        )}
      </Status>
    </Card>
  );
}

