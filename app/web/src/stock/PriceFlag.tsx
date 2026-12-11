// AI-4 (docs/75 mục AI-4): cảnh báo đơn giá bất thường trên dòng đơn mua — cờ vàng, đỏ kèm số liệu so sánh và chứng từ gốc;
// người duyệt ghi lý do chấp nhận. Chỉ là cảnh báo: không chặn lưu, trình, duyệt. Người không có quyền xem giá không mở được đơn mua
// nên không thấy cờ (máy chủ kiểm).
// AI-4c: thêm ghi chú cờ so với dòng BOQ (hợp đồng giao thầu, dự toán nội bộ) và giá tham khảo ở đề xuất vật tư.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import { Collapsible, StatusBadge, TextInput } from '../components/ui';
import { formatDate, formatMoney, formatRateBp } from '../format';
import { href } from '../router';
import { bpToInput, requiredPercentBp } from './model';

export interface PriceFlagSource {
  donMuaId: string;
  soDonMua: string;
  ngay: string;
  donGia: string;
  projectId: string;
}

export interface PriceFlag {
  muc: 'VANG' | 'DO' | null;
  noiDung: string;
  soVoiTrungVi: { soLanMua: number; trungVi: string | null; lechPhanVan: number | null; muc: 'VANG' | 'DO' | null; chungTu: PriceFlagSource[] };
  soVoiDuToan: { donGiaDuToan: string; lechPhanVan: number | null; muc: 'VANG' | 'DO' | null } | null;
  chapNhan: { lyDo: string; mucLucChapNhan: string; nguoiChapNhanId: string; luc: string } | null;
}

export interface PriceAnomalyConfig {
  nguongVangPhanVan: number;
  nguongDoPhanVan: number;
  soLanMuaToiThieu: number;
  soThangSoSanh: number;
}

export const FLAG_LABEL: Record<'VANG' | 'DO', string> = { VANG: 'Cờ vàng', DO: 'Cờ đỏ' };

/** Lý do chấp nhận: hỏi bằng hộp nhập; trống là lỗi. */
function askAcceptReason(): string {
  const text = window.prompt('Lý do chấp nhận đơn giá này:');
  if (!text?.trim()) throw new Error('Cần ghi lý do chấp nhận.');
  return text.trim();
}

/** Ghi chú cờ đơn giá dưới tên vật tư. `canAccept`: đơn đang chờ duyệt (máy chủ còn kiểm đúng người đang duyệt). */
export function PriceFlagNote({ orderId, lineId, flag, canAccept, onDone }: { orderId: string; lineId: string; flag: PriceFlag | null; canAccept: boolean; onDone: () => void }) {
  if (!flag) return null;
  const sources = flag.soVoiTrungVi.chungTu;
  return (
    <div className="ui-chu-nho">
      {flag.muc && <StatusBadge tone={flag.muc === 'DO' ? 'loi' : 'cho'}>{FLAG_LABEL[flag.muc]}</StatusBadge>} <span className={flag.muc ? undefined : 'ui-chu-phu'}>{flag.noiDung}</span>
      {sources.length > 0 && (
        <details>
          <summary>Các lần mua đem so ({sources.length})</summary>
          <ul>
            {sources.map((s) => (
              <li key={s.donMuaId}>
                <a href={href(`du-an/${s.projectId}/kho/don-mua/${s.donMuaId}`)}>{s.soDonMua}</a> · {formatDate(s.ngay)} · {formatMoney(s.donGia)} đ
              </li>
            ))}
          </ul>
        </details>
      )}
      {flag.chapNhan && (
        <div className="ui-chu-phu">
          Người duyệt đã chấp nhận ({FLAG_LABEL[flag.chapNhan.mucLucChapNhan as 'VANG' | 'DO'] ?? flag.chapNhan.mucLucChapNhan}, {formatDate(flag.chapNhan.luc)}): {flag.chapNhan.lyDo}
        </div>
      )}
      {flag.muc && canAccept && (
        <ActionButton variant="chu" small action={async () => api.post(`/don-mua/${orderId}/dong/${lineId}/chap-nhan-gia`, { lyDo: askAcceptReason() })} onDone={onDone}>
          {flag.chapNhan ? 'Sửa lý do chấp nhận' : 'Ghi lý do chấp nhận giá'}
        </ActionButton>
      )}
    </div>
  );
}

/**
 * AI-4b, AI-4c (docs/75 mục AI-4): cờ so với đơn giá dòng BOQ — dòng giao thầu so dòng BOQ cha (`GET /phien-ban/:id/canh-bao-don-gia`),
 * đơn giá nội bộ của dòng dự toán so dòng BOQ đã gắn (`canhBaoGia` của `GET /du-toan-chi-phi/:id`). Máy chủ tính cờ và chỉ trả cho người
 * được xem giá.
 */
export interface EstimatePriceFlag {
  muc: 'VANG' | 'DO' | null;
  noiDung: string;
  soVoiDuToan: { donGiaDuToan: string; lechPhanVan: number | null; muc: 'VANG' | 'DO' | null } | null;
  dongBoq: { lineKey: string; ma: string | null; noiDung: string; hopDongId: string };
  chapNhan: PriceFlag['chapNhan'];
}

/**
 * Ghi chú cờ so với dòng BOQ. `acceptUrl`: đường dẫn ghi lý do chấp nhận khi chứng từ đang chờ duyệt, chờ ký (null thì không có nút;
 * máy chủ còn kiểm đúng người duyệt).
 */
export function EstimateFlagNote({ flag, acceptUrl, onDone }: { flag: EstimatePriceFlag | null | undefined; acceptUrl: string | null; onDone: () => void }) {
  if (!flag) return null;
  return (
    <div className="ui-chu-nho">
      {flag.muc && <StatusBadge tone={flag.muc === 'DO' ? 'loi' : 'cho'}>{FLAG_LABEL[flag.muc]}</StatusBadge>} <span className={flag.muc ? undefined : 'ui-chu-phu'}>{flag.noiDung}</span>
      {flag.soVoiDuToan && (
        <div className="ui-chu-phu">
          Dòng BOQ đem so: <a href={href(`hop-dong/${flag.dongBoq.hopDongId}/boq`)}>{flag.dongBoq.ma ? `${flag.dongBoq.ma} ` : ''}{flag.dongBoq.noiDung}</a> · đơn giá {formatMoney(flag.soVoiDuToan.donGiaDuToan)} đ
        </div>
      )}
      {flag.chapNhan && (
        <div className="ui-chu-phu">
          Người duyệt đã chấp nhận ({FLAG_LABEL[flag.chapNhan.mucLucChapNhan as 'VANG' | 'DO'] ?? flag.chapNhan.mucLucChapNhan}, {formatDate(flag.chapNhan.luc)}): {flag.chapNhan.lyDo}
        </div>
      )}
      {flag.muc && acceptUrl && (
        <ActionButton variant="chu" small action={async () => api.post(acceptUrl, { lyDo: askAcceptReason() })} onDone={onDone}>
          {flag.chapNhan ? 'Sửa lý do chấp nhận' : 'Ghi lý do chấp nhận giá'}
        </ActionButton>
      )}
    </div>
  );
}

/** AI-4b, AI-4c: giá tham khảo của dòng đề xuất vật tư (chưa có đơn giá nên không có cờ). Chỉ người xem được giá mua nhận được số liệu. */
export interface ReferencePrice {
  soLanMua: number;
  trungVi: string | null;
  noiDung: string;
  chungTu: { donMuaId: string; soDonMua: string; ngay: string; donGia: string; projectId: string }[];
}

export function ReferencePriceNote({ price }: { price: ReferencePrice | null | undefined }) {
  if (!price) return null;
  return (
    <div className="ui-chu-nho ui-chu-phu">
      {price.trungVi !== null && <strong>Giá tham khảo {formatMoney(price.trungVi)} đ. </strong>}
      {price.noiDung}
      {price.chungTu.length > 0 && (
        <details>
          <summary>Các lần mua ({price.chungTu.length})</summary>
          <ul>
            {price.chungTu.map((s) => (
              <li key={s.donMuaId}>
                <a href={href(`du-an/${s.projectId}/kho/don-mua/${s.donMuaId}`)}>{s.soDonMua}</a> · {formatDate(s.ngay)} · {formatMoney(s.donGia)} đ
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Cấu hình ngưỡng cờ (toàn công ty). Quản trị sửa được. */
export function PriceAnomalyConfigCard() {
  const config = useLoad(() => api.get<PriceAnomalyConfig>('/cau-hinh/canh-bao-don-gia'), []);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canEdit = me.data ? canDo(me.data, 'NGUOI_DUNG_QUAN_LY', null) : false;
  return (
    <Collapsible title="Cấu hình cảnh báo đơn giá bất thường">
      <Status state={config}>
        {(c) => (
          <>
            <p>
              So đơn giá với trung vị các lần mua cùng vật tư trong {c.soThangSoSanh} tháng (cần ít nhất {c.soLanMuaToiThieu} lần mua): lệch quá {formatRateBp(c.nguongVangPhanVan)} gắn cờ vàng,
              quá {formatRateBp(c.nguongDoPhanVan)} gắn cờ đỏ.
            </p>
            <p className="ui-chu-phu ui-chu-nho">Cờ chỉ là cảnh báo cho người lập và người duyệt, không chặn lưu, không chặn duyệt. Áp dụng toàn công ty; chỉ quản trị sửa được, có lưu vết.</p>
            {canEdit && <PriceAnomalyConfigForm key={JSON.stringify(c)} config={c} onDone={config.reload} />}
          </>
        )}
      </Status>
    </Collapsible>
  );
}

/** Ô số nguyên dương. */
function requiredCount(text: string, fieldName: string, max: number): number {
  const v = text.trim();
  if (!/^\d{1,4}$/.test(v) || Number(v) < 1 || Number(v) > max) throw new Error(`${fieldName} phải là số nguyên từ 1 đến ${max}.`);
  return Number(v);
}

export function toPriceAnomalyPayload(form: { vang: string; do: string; soLan: string; soThang: string }): PriceAnomalyConfig {
  const nguongVangPhanVan = requiredPercentBp(form.vang, 'Ngưỡng cờ vàng');
  const nguongDoPhanVan = requiredPercentBp(form.do, 'Ngưỡng cờ đỏ');
  if (nguongDoPhanVan < nguongVangPhanVan) throw new Error('Ngưỡng cờ đỏ phải lớn hơn hoặc bằng ngưỡng cờ vàng.');
  return { nguongVangPhanVan, nguongDoPhanVan, soLanMuaToiThieu: requiredCount(form.soLan, 'Số lần mua tối thiểu', 1000), soThangSoSanh: requiredCount(form.soThang, 'Số tháng so sánh', 120) };
}

function PriceAnomalyConfigForm({ config, onDone }: { config: PriceAnomalyConfig; onDone: () => void }) {
  const [form, setForm] = useState(() => ({ vang: bpToInput(config.nguongVangPhanVan), do: bpToInput(config.nguongDoPhanVan), soLan: String(config.soLanMuaToiThieu), soThang: String(config.soThangSoSanh) }));
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <div className="ui-luoi-o">
        <TextInput label="Ngưỡng cờ vàng (%)" inputMode="decimal" value={form.vang} onChange={(e) => set({ vang: e.target.value })} />
        <TextInput label="Ngưỡng cờ đỏ (%)" inputMode="decimal" value={form.do} onChange={(e) => set({ do: e.target.value })} />
        <TextInput label="Số lần mua tối thiểu" inputMode="numeric" value={form.soLan} onChange={(e) => set({ soLan: e.target.value })} />
        <TextInput label="Số tháng so sánh" inputMode="numeric" value={form.soThang} onChange={(e) => set({ soThang: e.target.value })} />
      </div>
      <div className="ui-thanh">
        <ActionButton action={async () => api.put('/cau-hinh/canh-bao-don-gia', toPriceAnomalyPayload(form))} onDone={onDone} confirm="Lưu cấu hình cảnh báo đơn giá cho toàn công ty?">
          Lưu cấu hình cảnh báo đơn giá
        </ActionButton>
      </div>
    </form>
  );
}
