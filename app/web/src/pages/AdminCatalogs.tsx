// GL-2b (docs/59 mục 2–3): hai thẻ cấu hình của trang Quản trị.
// - "Ca làm việc" (quyền MAY_CAU_HINH toàn công ty): danh mục ca dùng cho nhật ký và chấm công. Hệ số làm đêm để trống là
//   "chưa nhập" — CHUA-DOI-CHIEU với quy định lao động, phần mềm không tự đặt mức.
// - "Nguồn vốn chi tiết" (quyền DU_AN_SUA toàn công ty): mỗi mục gắn một nhóm nguồn vốn; quy tắc pháp lý chỉ đọc nhóm.
// Ca, nguồn vốn đã có dữ liệu thì máy chủ không cho xóa (chỉ ngừng dùng) và không cho đổi nghĩa; giao diện chỉ hiện lỗi máy chủ trả.
// Giao diện theo docs/60, bộ thành phần components/ui.
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, CheckInput, FormActions, Notice, SelectInput, TextInput } from '../components/ui';
import { label } from '../format';
import type { ShiftItem } from '../shifts';

interface ShiftConfigView {
  danhSach: ShiftItem[];
  ghiChuPhapLy: string;
}

interface FundingItem {
  ma: string;
  ten: string;
  nhom: string;
  dangDung: boolean;
}

const FUNDING_GROUPS = ['DAU_TU_CONG', 'PPP', 'TU_NHAN', 'HON_HOP'];

/** Hệ số phần vạn ↔ chuỗi nhập dạng "1,3" (để trống = chưa nhập). Không dùng số thực khi lưu. */
export function factorText(bp: number | null): string {
  if (bp === null) return '';
  const whole = Math.floor(bp / 10_000);
  const frac = String(bp % 10_000).padStart(4, '0').replace(/0+$/, '');
  return frac ? `${whole},${frac}` : String(whole);
}
export function parseFactor(text: string): number | null | 'loi' {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  const m = /^(\d{1,2})(?:\.(\d{1,4}))?$/.exec(t);
  if (!m) return 'loi';
  return Number(m[1]) * 10_000 + Number((m[2] ?? '').padEnd(4, '0'));
}

export function ShiftConfigTab() {
  const [version, setVersion] = useState(0);
  const state = useLoad(() => api.get<ShiftConfigView>('/cau-hinh-ca-lam-viec'), [version]);
  return <Status state={state}>{(cfg) => <ShiftEditor key={version} cfg={cfg} onSaved={() => setVersion((v) => v + 1)} />}</Status>;
}

function ShiftEditor({ cfg, onSaved }: { cfg: ShiftConfigView; onSaved: () => void }) {
  const [rows, setRows] = useState(() => cfg.danhSach.map((s) => ({ ...s, heSo: factorText(s.heSoLamDemPhanVan) })));
  const setRow = (i: number, change: Partial<(typeof rows)[number]>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...change } : r)));
  const save = async () => {
    const danhSach = rows.map(({ heSo, ...r }) => {
      const factor = parseFactor(heSo);
      if (factor === 'loi') throw new Error(`${r.ten}: hệ số làm đêm ghi dạng 1,3 (hoặc để trống).`);
      return { ...r, heSoLamDemPhanVan: factor };
    });
    return api.put('/cau-hinh-ca-lam-viec', { danhSach });
  };
  return (
    <>
      <Notice tone="cho" passive>
        {cfg.ghiChuPhapLy}
      </Notice>
      <p className="ui-chu-phu">Danh mục ca dùng cho nhật ký thi công và thẻ chấm công. Ca đã có dữ liệu thì không xóa được, chỉ ngừng dùng. Ca ứng với ca ngày, ca đêm của dữ liệu cũ không đổi được.</p>
      <ul className="ui-ds-the" aria-label="Danh sách ca">
        {rows.map((r, i) => (
          <li key={i} className="ui-the">
            <div className="ui-luoi-o">
              <TextInput label="Mã ca" value={r.ma} disabled={cfg.danhSach.some((s) => s.ma === r.ma) && i < cfg.danhSach.length} onChange={(e) => setRow(i, { ma: e.target.value.toUpperCase() })} hint="Chữ in hoa không dấu, số, gạch dưới." />
              <TextInput label="Tên ca" value={r.ten} onChange={(e) => setRow(i, { ten: e.target.value })} />
              <TextInput label="Giờ bắt đầu" value={r.gioBatDau} onChange={(e) => setRow(i, { gioBatDau: e.target.value })} hint="HH:MM" />
              <TextInput label="Giờ kết thúc" value={r.gioKetThuc} onChange={(e) => setRow(i, { gioKetThuc: e.target.value })} hint="HH:MM; ca qua nửa đêm thì nhỏ hơn giờ bắt đầu." />
              <TextInput label="Hệ số làm đêm" value={r.heSo} onChange={(e) => setRow(i, { heSo: e.target.value })} hint="Để trống = chưa nhập (CHUA-DOI-CHIEU)." />
            </div>
            <div className="ui-thanh">
              <CheckInput checked={r.laCaDem} onChange={(e) => setRow(i, { laCaDem: e.target.checked })}>Ca đêm</CheckInput>
              <CheckInput checked={r.dangDung} onChange={(e) => setRow(i, { dangDung: e.target.checked })}>Đang dùng</CheckInput>
              {r.tuongThich && <span className="ui-chu-phu ui-chu-nho">Ứng với {r.tuongThich === 'CA_NGAY' ? 'ca ngày' : 'ca đêm'} của dữ liệu cũ</span>}
            </div>
          </li>
        ))}
      </ul>
      <FormActions>
        <Button variant="phu" disabled={rows.length >= 6} onClick={() => setRows([...rows, { ma: `CA_${rows.length + 1}`, ten: `Ca ${rows.length + 1}`, gioBatDau: '06:00', gioKetThuc: '14:00', laCaDem: false, heSoLamDemPhanVan: null, heSo: '', tuongThich: null, dangDung: true }])}>
          <Plus size={16} aria-hidden="true" /> Thêm ca
        </Button>
        <ActionButton action={save} onDone={onSaved}>
          Lưu danh mục ca
        </ActionButton>
      </FormActions>
    </>
  );
}

export function FundingDetailTab() {
  const [version, setVersion] = useState(0);
  const state = useLoad(() => api.get<{ danhSach: FundingItem[]; ghiChuPhapLy: string }>('/cau-hinh-nguon-von-chi-tiet'), [version]);
  return <Status state={state}>{(cfg) => <FundingEditor key={version} cfg={cfg} onSaved={() => setVersion((v) => v + 1)} />}</Status>;
}

function FundingEditor({ cfg, onSaved }: { cfg: { danhSach: FundingItem[]; ghiChuPhapLy: string }; onSaved: () => void }) {
  const [rows, setRows] = useState(cfg.danhSach);
  const setRow = (i: number, change: Partial<FundingItem>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...change } : r)));
  const saved = new Set(cfg.danhSach.map((x) => x.ma));
  return (
    <>
      <Notice tone="cho" passive>
        {cfg.ghiChuPhapLy}
      </Notice>
      <p className="ui-chu-phu">Mỗi nguồn vốn chi tiết thuộc một nhóm nguồn vốn. Khi lập dự án chọn nguồn vốn chi tiết thì nhóm tự lấy theo danh mục. Mục đã có dự án dùng thì không xóa, không đổi nhóm được — chỉ đổi tên hoặc ngừng dùng.</p>
      <ul className="ui-ds-the" aria-label="Danh sách nguồn vốn chi tiết">
        {rows.map((r, i) => (
          <li key={i} className="ui-the">
            <div className="ui-luoi-o">
              <TextInput label="Mã" value={r.ma} disabled={saved.has(r.ma) && i < cfg.danhSach.length} onChange={(e) => setRow(i, { ma: e.target.value.toUpperCase() })} />
              <TextInput label="Tên nguồn vốn" value={r.ten} onChange={(e) => setRow(i, { ten: e.target.value })} />
              <SelectInput label="Nhóm nguồn vốn" value={r.nhom} onChange={(e) => setRow(i, { nhom: e.target.value })}>
                {FUNDING_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {label(g)}
                  </option>
                ))}
              </SelectInput>
            </div>
            <div className="ui-thanh">
              <CheckInput checked={r.dangDung} onChange={(e) => setRow(i, { dangDung: e.target.checked })}>Đang dùng</CheckInput>
              {!saved.has(r.ma) || i >= cfg.danhSach.length ? (
                <Button small variant="chu" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                  Bỏ dòng
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <FormActions>
        <Button variant="phu" onClick={() => setRows([...rows, { ma: '', ten: '', nhom: 'DAU_TU_CONG', dangDung: true }])}>
          <Plus size={16} aria-hidden="true" /> Thêm nguồn vốn
        </Button>
        <ActionButton action={() => api.put('/cau-hinh-nguon-von-chi-tiet', { danhSach: rows })} onDone={onSaved}>
          Lưu danh mục nguồn vốn
        </ActionButton>
      </FormActions>
    </>
  );
}
