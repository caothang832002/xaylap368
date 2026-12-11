// AI-4 (docs/75 mục AI-4): cảnh báo đơn giá bất thường trên dòng đơn mua — cờ vàng, đỏ kèm số liệu so sánh và chứng từ gốc;
// người duyệt ghi lý do chấp nhận. Chỉ là cảnh báo: không chặn lưu, trình, duyệt. Người không có quyền xem giá không mở được đơn mua
// nên không thấy cờ (máy chủ kiểm).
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
