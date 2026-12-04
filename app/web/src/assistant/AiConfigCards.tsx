// M22-5b (docs/55 mục 3.3, 3.4, 4.5, 4.6, 6.5; PL-16, PL-17, PL-18 — CHUA-DOI-CHIEU): phần còn lại của thẻ Quản trị → Trợ lý AI.
// - Cấu hình đọc phiếu `docPhieu` (GET/PUT /cau-hinh/doc-phieu): dịch vụ OCR (trống = tắt), dịch vụ ngoài (mặc định TẮT, còn cần từng dự án
//   bật — TC-PL-016), ngưỡng tô màu, giới hạn tệp, mẫu nhận trường, tiêu đề cột, đơn vị tương đương, dung sai, ngưỡng ghép tên.
//   Tiêu đề, từ khóa là cấu hình, không đặt ra cấu trúc phiếu theo trí nhớ (giá trị mặc định chỉ là điểm xuất phát, 368 chỉnh theo mẫu thật).
// - Cấu hình ảnh hiện trường `anhHienTruong` (GET/PUT /cau-hinh/anh-hien-truong): chứng từ cần chụp trong ứng dụng (chỉ cảnh báo, không chặn
//   — PL-16), ngưỡng lệch giờ, giờ tính gửi muộn, mẫu dấu (chọn và sắp thứ tự), in dấu bản xem.
// - Tỷ lệ đọc đúng theo nhà cung cấp đọc và nhà cung cấp hàng (GET /doc-phieu/quan-tri/ty-le-doc-dung) — máy chủ tính, giao diện chỉ hiện.
// Sửa cần AI_QUAN_TRI (máy chủ kiểm); lời báo lỗi của máy chủ hiện nguyên văn.
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, DateInput, FormActions, FormSection, Notice, TextArea, TextInput, type Column } from '../components/ui';
import { formatRateBp } from '../format';
import {
  anhHienTruongErrors, basisToPercentText, DOC_COLUMN_LABELS, DOC_KEYWORD_LABELS, docPhieuErrors, formatUnitGroups, intOf, joinList, parseUnitGroups,
  percentTextToBasis, PHOTO_ENTITY_LABELS, readerLabel, splitList, STAMP_PART_LABELS, STAMP_PARTS, toggleStampPart, topFieldsText,
  type AccuracyGroupView, type AccuracyReport, type AnhHienTruongConfig, type DocColumnKey, type DocKeywordKey, type DocPhieuConfig,
} from './ai-config';
import { moveItem } from './model';

// ---------------------------------------------------------------- Đọc phiếu

interface DocDraft {
  dichVuOcr: string;
  dichVuOcrNgoai: boolean;
  nguongVang: string;
  nguongDo: string;
  kichThuocToiDaMB: string;
  soTrangToiDa: string;
  doDaiMaSoThue: string;
  mauBienSo: string;
  tieuDeCot: Record<DocColumnKey, string>;
  tuKhoa: Record<DocKeywordKey, string>;
  donViTuongDuong: string;
  dungSaiTienDong: string;
  dungSaiDonGiaDong: string;
  dungSaiCanKg: string;
  nguongGhepTen: string;
  chenhGhepTen: string;
}

const mapValues = <K extends string, A, B>(rec: Record<K, A>, f: (a: A) => B): Record<K, B> => Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, f(v as A)])) as Record<K, B>;

export function toDocDraft(c: DocPhieuConfig): DocDraft {
  return {
    dichVuOcr: c.dichVuOcr,
    dichVuOcrNgoai: c.dichVuOcrNgoai,
    nguongVang: basisToPercentText(c.nguongVang),
    nguongDo: basisToPercentText(c.nguongDo),
    kichThuocToiDaMB: String(c.kichThuocToiDaMB),
    soTrangToiDa: String(c.soTrangToiDa),
    doDaiMaSoThue: c.doDaiMaSoThue.join(', '),
    mauBienSo: c.mauBienSo,
    tieuDeCot: mapValues(c.tieuDeCot, joinList),
    tuKhoa: mapValues(c.tuKhoa, joinList),
    donViTuongDuong: formatUnitGroups(c.donViTuongDuong),
    dungSaiTienDong: String(c.dungSaiTienDong),
    dungSaiDonGiaDong: String(c.dungSaiDonGiaDong),
    dungSaiCanKg: String(c.dungSaiCanKg),
    nguongGhepTen: basisToPercentText(c.nguongGhepTen),
    chenhGhepTen: basisToPercentText(c.chenhGhepTen),
  };
}

/** Bản nháp → cấu hình gửi máy chủ; ô số sai dạng trả lỗi tiếng Việt. */
export function fromDocDraft(d: DocDraft): { value: DocPhieuConfig | null; errors: string[] } {
  const errors: string[] = [];
  const pct = (text: string, label: string) => {
    const v = percentTextToBasis(text);
    if (v === null) errors.push(`${label}: nhập phần trăm từ 0 đến 100 (tối đa hai chữ số lẻ).`);
    return v ?? 0;
  };
  const int = (text: string, label: string) => {
    const v = intOf(text);
    if (v === null) errors.push(`${label}: nhập số nguyên không âm.`);
    return v ?? 0;
  };
  const taxLengths = splitList(d.doDaiMaSoThue).map((s) => intOf(s));
  if (taxLengths.some((n) => n === null)) errors.push('Độ dài mã số thuế: nhập các số nguyên cách nhau bằng dấu phẩy.');
  const value: DocPhieuConfig = {
    dichVuOcr: d.dichVuOcr.trim(),
    dichVuOcrNgoai: d.dichVuOcrNgoai,
    nguongVang: pct(d.nguongVang, 'Ngưỡng tô vàng'),
    nguongDo: pct(d.nguongDo, 'Ngưỡng tô đỏ'),
    kichThuocToiDaMB: int(d.kichThuocToiDaMB, 'Kích thước tệp tối đa'),
    soTrangToiDa: int(d.soTrangToiDa, 'Số trang tối đa'),
    doDaiMaSoThue: taxLengths.filter((n): n is number => n !== null),
    mauBienSo: d.mauBienSo,
    tieuDeCot: mapValues(d.tieuDeCot, splitList),
    tuKhoa: mapValues(d.tuKhoa, splitList),
    donViTuongDuong: parseUnitGroups(d.donViTuongDuong),
    dungSaiTienDong: int(d.dungSaiTienDong, 'Dung sai tổng tiền'),
    dungSaiDonGiaDong: int(d.dungSaiDonGiaDong, 'Dung sai đơn giá'),
    dungSaiCanKg: int(d.dungSaiCanKg, 'Dung sai cân'),
    nguongGhepTen: pct(d.nguongGhepTen, 'Độ giống tên tối thiểu'),
    chenhGhepTen: pct(d.chenhGhepTen, 'Chênh so với ứng viên thứ hai'),
  };
  if (errors.length) return { value: null, errors };
  const more = docPhieuErrors(value);
  return more.length ? { value: null, errors: more } : { value, errors: [] };
}

type WithDefault<T> = T & { macDinh: T };
const stripDefault = <T,>(c: WithDefault<T>): T => {
  const { macDinh: _ignored, ...rest } = c as WithDefault<T> & Record<string, unknown>;
  return rest as unknown as T;
};

export function DocPhieuConfigCard() {
  const config = useLoad(() => api.get<WithDefault<DocPhieuConfig>>('/cau-hinh/doc-phieu'), []);
  return (
    <Card title="Cấu hình đọc phiếu giao hàng, phiếu cân, hóa đơn">
      <Status state={config}>{(c) => <DocPhieuForm key={JSON.stringify(stripDefault(c))} initial={stripDefault(c)} defaults={c.macDinh} onSaved={config.reload} />}</Status>
    </Card>
  );
}

function DocPhieuForm({ initial, defaults, onSaved }: { initial: DocPhieuConfig; defaults: DocPhieuConfig; onSaved: () => void }) {
  const [draft, setDraft] = useState<DocDraft>(() => toDocDraft(initial));
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<DocDraft>) => {
    setSaved(false);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const { value, errors } = fromDocDraft(draft);
  const off = draft.dichVuOcr.trim() === '';
  return (
    <>
      {off ? (
        <Notice tone="cho" passive>Chưa cấu hình dịch vụ đọc chữ: nút "Đọc phiếu" đang ẩn, người dùng chỉ đính kèm ảnh vào chứng từ như hiện nay.</Notice>
      ) : (
        <p className="ui-chu-phu">AI chỉ đề xuất; người kiểm sửa rồi mới tạo phiếu nhập nháp hoặc hóa đơn. Ghi sổ, đối chiếu, duyệt trả vẫn do người làm.</p>
      )}
      <FormSection title="Dịch vụ đọc chữ (OCR)">
        <TextInput
          label="Địa chỉ dịch vụ OCR"
          value={draft.dichVuOcr}
          maxLength={500}
          onChange={(e) => set({ dichVuOcr: e.target.value })}
          hint='Địa chỉ tiến trình OCR tách rời trong mạng nội bộ của 368. Để trống = tắt chức năng đọc phiếu. "gia-lap" = bộ giả lập để thử.'
        />
        <CheckInput checked={draft.dichVuOcrNgoai} onChange={(e) => set({ dichVuOcrNgoai: e.target.checked })}>
          Dịch vụ OCR này nằm ngoài hệ thống của 368 (gửi ảnh phiếu ra ngoài)
        </CheckInput>
        <TextInput label="Kích thước tệp tối đa (MB)" inputMode="numeric" value={draft.kichThuocToiDaMB} onChange={(e) => set({ kichThuocToiDaMB: e.target.value })} />
        <TextInput label="Số trang tối đa mỗi lần đọc" inputMode="numeric" value={draft.soTrangToiDa} onChange={(e) => set({ soTrangToiDa: e.target.value })} />
      </FormSection>
      {draft.dichVuOcrNgoai && (
        <Notice tone="cho" passive>
          Dịch vụ ngoài chỉ được gọi với dự án đã bật cho phép gửi dữ liệu ra ngoài ở thẻ AI của dự án; dự án chưa bật thì máy chủ từ chối đọc. Ảnh phiếu có thể chứa
          tên người giao hàng, biển số xe (dữ liệu cá nhân).
        </Notice>
      )}
      <FormSection title="Tô màu theo độ tin cậy">
        <TextInput label="Dưới mức này tô vàng (%)" inputMode="decimal" value={draft.nguongVang} onChange={(e) => set({ nguongVang: e.target.value })} hint={`Mặc định ${basisToPercentText(defaults.nguongVang)}%.`} />
        <TextInput label="Dưới mức này tô đỏ (%)" inputMode="decimal" value={draft.nguongDo} onChange={(e) => set({ nguongDo: e.target.value })} hint={`Mặc định ${basisToPercentText(defaults.nguongDo)}%.`} />
      </FormSection>
      <FormSection title="Nhận trường trên phiếu">
        <TextInput label="Độ dài mã số thuế (số chữ số)" value={draft.doDaiMaSoThue} onChange={(e) => set({ doDaiMaSoThue: e.target.value })} hint="Cách nhau bằng dấu phẩy, ví dụ: 10, 13." />
        <TextInput label="Mẫu biển số xe (biểu thức chính quy)" value={draft.mauBienSo} maxLength={300} onChange={(e) => set({ mauBienSo: e.target.value })} />
        {(Object.keys(DOC_COLUMN_LABELS) as DocColumnKey[]).map((k) => (
          <TextInput key={k} label={DOC_COLUMN_LABELS[k]} value={draft.tieuDeCot[k]} onChange={(e) => set({ tieuDeCot: { ...draft.tieuDeCot, [k]: e.target.value } })} hint="Các tiêu đề cột có thể gặp, cách nhau bằng dấu phẩy (không phân biệt hoa thường, dấu)." />
        ))}
      </FormSection>
      <details className="tro-ly-nang-cao">
        <summary>Từ khóa nhận loại phiếu và từng trường (nâng cao)</summary>
        <div className="ui-luoi-o">
          {(Object.keys(DOC_KEYWORD_LABELS) as DocKeywordKey[]).map((k) => (
            <TextInput key={k} label={`Từ khóa: ${DOC_KEYWORD_LABELS[k]}`} value={draft.tuKhoa[k]} onChange={(e) => set({ tuKhoa: { ...draft.tuKhoa, [k]: e.target.value } })} />
          ))}
        </div>
      </details>
      <FormSection title="Ghép và cảnh báo">
        <TextArea
          label="Đơn vị tương đương"
          rows={5}
          value={draft.donViTuongDuong}
          onChange={(e) => set({ donViTuongDuong: e.target.value })}
          hint="Mỗi dòng một nhóm cách viết của cùng một đơn vị, cách nhau bằng dấu phẩy, ví dụ: m3, khối, mét khối."
        />
        <TextInput label="Dung sai tổng tiền (đồng)" inputMode="numeric" value={draft.dungSaiTienDong} onChange={(e) => set({ dungSaiTienDong: e.target.value })} />
        <TextInput label="Dung sai đơn giá so với đơn mua (đồng)" inputMode="numeric" value={draft.dungSaiDonGiaDong} onChange={(e) => set({ dungSaiDonGiaDong: e.target.value })} />
        <TextInput label="Dung sai cân: hàng so với cả bì trừ bì (kg)" inputMode="numeric" value={draft.dungSaiCanKg} onChange={(e) => set({ dungSaiCanKg: e.target.value })} />
        <TextInput label="Độ giống tên tối thiểu để ghép (%)" inputMode="decimal" value={draft.nguongGhepTen} onChange={(e) => set({ nguongGhepTen: e.target.value })} />
        <TextInput label="Chênh tối thiểu so với ứng viên thứ hai (%)" inputMode="decimal" value={draft.chenhGhepTen} onChange={(e) => set({ chenhGhepTen: e.target.value })} hint="Hai vật tư giống nhau ngang nhau thì không tự ghép." />
      </FormSection>
      {errors.length > 0 && (
        <Notice tone="loi" title="Chưa lưu được">
          {errors.slice(0, 5).join(' ')}
        </Notice>
      )}
      <FormActions>
        {value ? (
          <ActionButton action={() => api.put('/cau-hinh/doc-phieu', value)} onDone={() => { setSaved(true); onSaved(); }}>Lưu cấu hình đọc phiếu</ActionButton>
        ) : (
          <Button disabled>Lưu cấu hình đọc phiếu</Button>
        )}
        <Button variant="phu" onClick={() => set(toDocDraft(defaults))}>Đặt lại mặc định đọc phiếu</Button>
        {saved && <span role="status">Đã lưu cấu hình đọc phiếu.</span>}
      </FormActions>
    </>
  );
}

// ---------------------------------------------------------------- Ảnh hiện trường

export function PhotoConfigCard() {
  const config = useLoad(() => api.get<WithDefault<AnhHienTruongConfig> & { ghiChuDauThoiGian?: string }>('/cau-hinh/anh-hien-truong'), []);
  return (
    <Card title="Cấu hình ảnh hiện trường có dấu">
      <Status state={config}>
        {(c) => {
          const { ghiChuDauThoiGian, ...rest } = c;
          const initial = stripDefault(rest);
          return <PhotoForm key={JSON.stringify(initial)} initial={initial} defaults={c.macDinh} note={ghiChuDauThoiGian ?? null} onSaved={config.reload} />;
        }}
      </Status>
    </Card>
  );
}

function PhotoForm({ initial, defaults, note, onSaved }: { initial: AnhHienTruongConfig; defaults: AnhHienTruongConfig; note: string | null; onSaved: () => void }) {
  const [value, setValue] = useState<AnhHienTruongConfig>(initial);
  const [skew, setSkew] = useState(String(initial.nguongLechGioGiay));
  const [late, setLate] = useState(String(initial.guiMuonSauGio));
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<AnhHienTruongConfig>) => {
    setSaved(false);
    setValue((v) => ({ ...v, ...patch }));
  };
  const skewValue = intOf(skew);
  const lateValue = intOf(late);
  const payload: AnhHienTruongConfig = { ...value, nguongLechGioGiay: skewValue ?? -1, guiMuonSauGio: lateValue ?? -1 };
  const errors = anhHienTruongErrors(payload);
  // Loại chứng từ đã lưu mà giao diện chưa biết tên vẫn hiện để không mất khi lưu lại.
  const entityTypes = [...new Set([...Object.keys(PHOTO_ENTITY_LABELS), ...value.loaiCanChupTrongUngDung])];
  const unused = STAMP_PARTS.filter((p) => !value.mauDau.includes(p));
  return (
    <>
      <p className="ui-chu-phu">Mọi cảnh báo độ tin cậy ảnh chỉ để người xem cân nhắc, không chặn việc lưu chứng từ.{note ? ` ${note}` : ''}</p>
      <fieldset className="ui-nhom-o">
        <legend>Chứng từ cần ảnh chụp trong ứng dụng</legend>
        <p className="ui-chu-phu">Ảnh lấy từ thư viện hoặc tải lên ở các chứng từ được chọn sẽ hiện cảnh báo "ảnh không chụp trong ứng dụng".</p>
        <div className="ui-luoi-o">
          {entityTypes.map((t) => (
            <CheckInput
              key={t}
              checked={value.loaiCanChupTrongUngDung.includes(t)}
              onChange={(e) => set({ loaiCanChupTrongUngDung: e.target.checked ? [...value.loaiCanChupTrongUngDung, t] : value.loaiCanChupTrongUngDung.filter((x) => x !== t) })}
            >
              {PHOTO_ENTITY_LABELS[t] ?? t}
            </CheckInput>
          ))}
        </div>
      </fieldset>
      <FormSection title="Ngưỡng cảnh báo">
        <TextInput label="Giờ điện thoại lệch quá (giây) thì cảnh báo" inputMode="numeric" value={skew} onChange={(e) => { setSaved(false); setSkew(e.target.value); }} hint={`Mặc định ${defaults.nguongLechGioGiay} giây.`} />
        <TextInput label="Chụp khi mất mạng, gửi sau quá (giờ) thì cảnh báo gửi muộn" inputMode="numeric" value={late} onChange={(e) => { setSaved(false); setLate(e.target.value); }} hint={`Mặc định ${defaults.guiMuonSauGio} giờ.`} />
      </FormSection>
      <fieldset className="ui-nhom-o">
        <legend>Mẫu dấu in lên ảnh</legend>
        <CheckInput checked={value.inDauBanXem} onChange={(e) => set({ inDauBanXem: e.target.checked })}>In dấu lên bản xem của ảnh (tệp gốc luôn giữ nguyên)</CheckInput>
        <ol className="tro-ly-uu-tien">
          {value.mauDau.map((p, i) => (
            <li key={p}>
              <span>{STAMP_PART_LABELS[p] ?? p}</span>{' '}
              <Button small variant="chu" icon={<ArrowUp />} aria-label={`Đưa ${STAMP_PART_LABELS[p] ?? p} lên`} disabled={i === 0} onClick={() => set({ mauDau: moveItem(value.mauDau, i, -1) })} />
              <Button small variant="chu" icon={<ArrowDown />} aria-label={`Đưa ${STAMP_PART_LABELS[p] ?? p} xuống`} disabled={i === value.mauDau.length - 1} onClick={() => set({ mauDau: moveItem(value.mauDau, i, 1) })} />
              <Button small variant="chu" aria-label={`Bỏ ${STAMP_PART_LABELS[p] ?? p} khỏi dấu`} onClick={() => set({ mauDau: toggleStampPart(value.mauDau, p, false) })}>Bỏ</Button>
            </li>
          ))}
        </ol>
        {unused.length > 0 && (
          <p className="ui-chu-phu">
            Thêm vào dấu:{' '}
            {unused.map((p) => (
              <Button key={p} small variant="phu" onClick={() => set({ mauDau: toggleStampPart(value.mauDau, p, true) })}>{STAMP_PART_LABELS[p] ?? p}</Button>
            ))}
          </p>
        )}
      </fieldset>
      {errors.length > 0 && (
        <Notice tone="loi" title="Chưa lưu được">
          {errors.join(' ')}
        </Notice>
      )}
      <FormActions>
        {errors.length ? (
          <Button disabled>Lưu cấu hình ảnh hiện trường</Button>
        ) : (
          <ActionButton action={() => api.put('/cau-hinh/anh-hien-truong', payload)} onDone={() => { setSaved(true); onSaved(); }}>Lưu cấu hình ảnh hiện trường</ActionButton>
        )}
        <Button
          variant="phu"
          onClick={() => {
            set({ ...defaults });
            setSkew(String(defaults.nguongLechGioGiay));
            setLate(String(defaults.guiMuonSauGio));
          }}
        >
          Đặt lại mặc định ảnh hiện trường
        </Button>
        {saved && <span role="status">Đã lưu cấu hình ảnh hiện trường.</span>}
      </FormActions>
    </>
  );
}

// ---------------------------------------------------------------- Tỷ lệ đọc đúng

const baseColumns = (first: Column<AccuracyGroupView>): Column<AccuracyGroupView>[] => [
  first,
  { key: 'soLanDoc', header: 'Số lần đọc', render: (r) => r.soLanDoc },
  { key: 'daKiem', header: 'Đã kiểm, tạo nháp', render: (r) => r.daKiem },
  { key: 'boQua', header: 'Bỏ qua', render: (r) => r.boQua },
  { key: 'khongPhaiSua', header: 'Không phải sửa', render: (r) => r.khongPhaiSua },
  { key: 'o', header: 'Ô sai / ô kiểm', render: (r) => `${r.soOSai} / ${r.soOKiem}` },
  { key: 'tyLeDung', header: 'Tỷ lệ đọc đúng', render: (r) => (r.tyLeDung === null ? 'Chưa có lần nào được kiểm' : formatRateBp(r.tyLeDung)) },
  { key: 'truongHaySai', header: 'Hay phải sửa', wide: true, render: (r) => topFieldsText(r.truongHaySai) },
];

export function AccuracyCard() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const query = new URLSearchParams({ ...(from ? { tuNgay: from } : {}), ...(to ? { denNgay: to } : {}) }).toString();
  const report = useLoad(() => api.get<AccuracyReport>(`/doc-phieu/quan-tri/ty-le-doc-dung${query ? `?${query}` : ''}`), [query]);
  const readerColumns = baseColumns({ key: 'ma', header: 'Nhà cung cấp đọc', wide: true, render: (r) => readerLabel(r) });
  const supplierColumns = baseColumns({ key: 'ten', header: 'Nhà cung cấp hàng', wide: true, render: (r) => r.ten ?? (r.ma ? r.ma : 'Chưa ghép nhà cung cấp') });
  return (
    <Card title="Tỷ lệ đọc phiếu đúng">
      <div className="ui-luoi-o">
        <DateInput label="Từ ngày đọc" value={from} onChange={(e) => setFrom(e.target.value)} />
        <DateInput label="Đến ngày đọc" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <Status state={report}>
        {(r) => (
          <>
            <p className="ui-chu-phu">{r.cachTinh}</p>
            <DataTable caption="Theo nhà cung cấp đọc" columns={readerColumns} rows={r.theoNhaCungCapDoc} rowKey={(g) => `${g.ma}|${g.goiRaNgoai ? 1 : 0}`} empty={{ title: 'Chưa có lần đọc phiếu nào trong khoảng này.' }} />
            <DataTable caption="Theo nhà cung cấp hàng" columns={supplierColumns} rows={r.theoNhaCungCapHang} rowKey={(g) => g.ma ?? 'chua-ghep'} empty={{ title: 'Chưa có lần đọc phiếu nào trong khoảng này.' }} />
          </>
        )}
      </Status>
    </Card>
  );
}
