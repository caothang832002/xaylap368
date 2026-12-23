// Việc M8-1 (docs/46): form lập mới trên giao diện cho các đối tượng M1 — dự án, hợp đồng, tạm ứng, bảo lãnh,
// nhân sự chủ chốt (form lập phụ lục đã có ở thẻ "Phiên bản, phụ lục").
// Giao diện chỉ kiểm tra các ô bắt buộc cho đỡ gõ lại; quyền, quy tắc pháp lý và mọi ràng buộc do máy chủ quyết định.
// Tiền gửi dạng chuỗi số nguyên đồng, tỷ lệ gửi dạng phần vạn (docs/40 mục 4.2).
import { useState, type ReactNode } from 'react';
import { api } from '../api';
import { ActionButton, useLoad, usePermission, Warnings, type CheckView } from '../components/common';
import { Button, Collapsible, Notice, SelectInput, TextArea, TextInput } from '../components/ui';
import { projectCodeWarning, type ProjectCodeConvention } from '../admin/config-template-model';
import { formatMoney, label, parsePercentBp } from '../format';
import { href } from '../router';
import { PartnerRatingHint } from '../quality/EvalWidgets';

interface Partner {
  id: string;
  code: string;
  name: string;
  roles: string[];
}

function required(value: string, fieldName: string): string {
  const text = value.trim();
  if (!text) throw new Error(`Cần nhập ${fieldName}.`);
  return text;
}

const orNull = (value: string) => (value.trim() === '' ? null : value.trim());

function Text({ label: text, value, onChange, type = 'text' }: { label: string; value: string; onChange: (v: string) => void; type?: 'text' | 'date' }) {
  return <TextInput label={text} type={type} value={value} onChange={(e) => onChange(e.target.value)} />;
}

/** Ô số nguyên (tiền, số ngày, số tháng): chỉ nhận chữ số. Tiền hiện kèm dạng có dấu chấm để soát. */
function Digits({ label: text, value, onChange, money = false }: { label: string; value: string; onChange: (v: string) => void; money?: boolean }) {
  return <TextInput label={text} inputMode="numeric" value={value} hint={money && value ? `${formatMoney(value)} đồng` : undefined} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />;
}

function Choice({ label: text, value, onChange, options, empty }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; empty: string }) {
  return (
    <SelectInput label={text} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {options.map(([v, t]) => (
        <option key={v} value={v}>
          {t}
        </option>
      ))}
    </SelectInput>
  );
}

const codes = (list: string[]): [string, string][] => list.map((c) => [c, label(c)]);
const partnerOptions = (list: Partner[] | null, role?: string): [string, string][] =>
  (list ?? []).filter((p) => !role || p.roles.includes(role)).map((p) => [p.id, `${p.code} — ${p.name}`]);

function usePartners() {
  return useLoad(() => api.get<Partner[]>('/doi-tac'), []).data;
}

// GD-3 (docs/60 mục 3): form lập mới nằm trong khối gập mở của bộ thành phần chung; ô nhập xếp lưới, nhãn trên ô.
function CreateBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Collapsible title={title}>
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        {children}
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Dự án

const PROJECT_EMPTY = { ma: '', ten: '', diaDiem: '', tinh: '', loaiCongTrinh: '', capCongTrinh: '', nguonVon: '', nguonVonChiTiet: '', chuDauTuId: '', banQuanLyId: '', tuVanGiamSatId: '', ngayQuyetDinhDauTu: '' };

export function ProjectCreateForm({ onCreated }: { onCreated?: (project: { id: string }) => void }) {
  const allowed = usePermission('DU_AN_SUA', null);
  const partners = usePartners();
  // GL-2b (docs/59 mục 3): nguồn vốn chi tiết theo danh mục cấu hình; chọn chi tiết thì nhóm nguồn vốn tự theo.
  const funding = useLoad(() => api.get<{ danhSach: { ma: string; ten: string; nhom: string; dangDung: boolean }[] }>('/cau-hinh-nguon-von-chi-tiet'), []);
  // M32-6 (docs/67 mục 4.3 điểm 5, 6.6): ô mã dự án cảnh báo vàng ngay khi gõ mã không theo quy ước (cấu hình `maCongTrinh`).
  // Không đọc được quy ước thì không cảnh báo trước; máy chủ vẫn kiểm khi lưu (bắt buộc → lỗi, chỉ cảnh báo → trả `canhBaoMa`).
  // GD-14b (docs/60 mục 15.8): tỉnh, thành phố theo danh mục cấu hình `danhMucTinh`. Không đọc được thì ẩn ô (máy chủ cũ).
  const provinces = useLoad(() => api.get<{ danhSach: { ma: string; ten: string; dangDung: boolean }[] }>('/cau-hinh-danh-muc-tinh').catch(() => null), []);
  const convention = useLoad(() => (allowed ? api.get<ProjectCodeConvention>('/cau-hinh/ma-cong-trinh/quy-uoc').catch(() => null) : Promise.resolve(null)), [allowed]); // chỉ người lập dự án mới đọc được quy ước
  const [f, setF] = useState(PROJECT_EMPTY);
  const [savedWarning, setSavedWarning] = useState<string | null>(null);
  const set = (key: keyof typeof PROJECT_EMPTY) => (v: string) => setF((old) => ({ ...old, [key]: v }));
  const codeWarning = projectCodeWarning(convention.data, f.ma);
  const details = (funding.data?.danhSach ?? []).filter((x) => x.dangDung && (!f.nguonVon || x.nhom === f.nguonVon));
  if (!allowed) return null;
  return (
    <CreateBox title="Lập dự án mới">
      <Text label="Mã dự án" value={f.ma} onChange={set('ma')} />
      {codeWarning && (
        <Notice tone="cho">
          {codeWarning}
          {convention.data?.batBuoc ? ' Quy ước đang đặt bắt buộc: sửa mã thì mới lập được dự án.' : ' Vẫn lập được dự án.'}
        </Notice>
      )}
      <Text label="Tên dự án" value={f.ten} onChange={set('ten')} />
      <Text label="Địa điểm" value={f.diaDiem} onChange={set('diaDiem')} />
      {provinces.data && (
        <Choice
          label="Tỉnh, thành phố"
          value={f.tinh}
          onChange={set('tinh')}
          options={provinces.data.danhSach.filter((x) => x.dangDung).map((x) => [x.ma, x.ten])}
          empty="Chưa chọn"
        />
      )}
      <Text label="Loại công trình" value={f.loaiCongTrinh} onChange={set('loaiCongTrinh')} />
      <Choice label="Cấp công trình" value={f.capCongTrinh} onChange={set('capCongTrinh')} options={codes(['DAC_BIET', 'I', 'II', 'III', 'IV'])} empty="Chưa rõ" />
      {/* PL-13: nguồn vốn là đầu vào để gợi ý quy định áp dụng cho hợp đồng. */}
      <Choice label="Nguồn vốn" value={f.nguonVon} onChange={(v) => setF((old) => ({ ...old, nguonVon: v, nguonVonChiTiet: '' }))} options={codes(['DAU_TU_CONG', 'PPP', 'TU_NHAN', 'HON_HOP'])} empty="Chưa rõ" />
      {details.length > 0 && (
        <Choice
          label="Nguồn vốn chi tiết"
          value={f.nguonVonChiTiet}
          onChange={(v) => setF((old) => ({ ...old, nguonVonChiTiet: v, nguonVon: funding.data?.danhSach.find((x) => x.ma === v)?.nhom ?? old.nguonVon }))}
          options={details.map((x) => [x.ma, x.ten])}
          empty="Chưa rõ"
        />
      )}
      <Choice label="Chủ đầu tư" value={f.chuDauTuId} onChange={set('chuDauTuId')} options={partnerOptions(partners, 'CHU_DAU_TU')} empty="Chưa chọn" />
      <Choice label="Ban quản lý dự án" value={f.banQuanLyId} onChange={set('banQuanLyId')} options={partnerOptions(partners, 'BAN_QUAN_LY')} empty="Chưa chọn" />
      <Choice label="Tư vấn giám sát" value={f.tuVanGiamSatId} onChange={set('tuVanGiamSatId')} options={partnerOptions(partners, 'TU_VAN')} empty="Chưa chọn" />
      <Text label="Ngày quyết định đầu tư" type="date" value={f.ngayQuyetDinhDauTu} onChange={set('ngayQuyetDinhDauTu')} />
      <ActionButton
        action={async () =>
          api.post<{ id: string }>('/du-an', {
            ma: required(f.ma, 'mã dự án'),
            ten: required(f.ten, 'tên dự án'),
            diaDiem: orNull(f.diaDiem),
            ...(f.tinh ? { tinh: f.tinh } : {}),
            loaiCongTrinh: orNull(f.loaiCongTrinh),
            capCongTrinh: orNull(f.capCongTrinh),
            nguonVon: orNull(f.nguonVon),
            ...(f.nguonVonChiTiet ? { nguonVonChiTiet: f.nguonVonChiTiet } : {}),
            chuDauTuId: orNull(f.chuDauTuId),
            banQuanLyId: orNull(f.banQuanLyId),
            tuVanGiamSatId: orNull(f.tuVanGiamSatId),
            ngayQuyetDinhDauTu: orNull(f.ngayQuyetDinhDauTu),
          })
        }
        onDone={(result) => {
          setF(PROJECT_EMPTY);
          setSavedWarning((result as { canhBaoMa?: string | null }).canhBaoMa ?? null);
          onCreated?.(result as { id: string });
        }}
      >
        Lập dự án
      </ActionButton>
      {savedWarning && <Notice tone="cho">Đã lập dự án. {savedWarning}</Notice>}
    </CreateBox>
  );
}

// ---------------------------------------------------------------- Hợp đồng

const PRICE_TYPES = ['TRON_GOI', 'DON_GIA_CO_DINH', 'DON_GIA_DIEU_CHINH', 'THEO_THOI_GIAN'];
const CONTRACT_EMPTY = {
  chieu: '', so: '', tieuDe: '', goiThauId: '', ngayKy: '', ngayHieuLuc: '', benGiaoId: '', benNhanId: '', giaTri: '', thueGtgt: '', thoiHanNgay: '',
  dieuKhoanThanhToan: '', hopDongChaId: '', lamTronCach: 'HALF_UP', lamTronDonVi: '1',
};
const PART_EMPTY = { ma: '', ten: '', loaiGia: '' };

export function ContractCreateForm({
  projectId,
  bidPackages,
  contracts,
  onCreated,
}: {
  projectId: string;
  bidPackages: { id: string; code: string; name: string }[];
  contracts: { id: string; number: string; direction: string }[];
  onCreated?: (contract: { id: string }) => void;
}) {
  const allowed = usePermission('HOP_DONG_SUA', projectId);
  const partners = usePartners();
  const [f, setF] = useState(CONTRACT_EMPTY);
  const [parts, setParts] = useState([PART_EMPTY]);
  const set = (key: keyof typeof CONTRACT_EMPTY) => (v: string) => setF((old) => ({ ...old, [key]: v }));
  const setPart = (i: number, key: keyof typeof PART_EMPTY) => (v: string) => setParts((old) => old.map((p, j) => (j === i ? { ...p, [key]: v } : p)));
  if (!allowed) return null;
  return (
    <CreateBox title="Lập hợp đồng mới">
      <Choice label="Chiều hợp đồng" value={f.chieu} onChange={set('chieu')} options={codes(['NHAN_THAU', 'GIAO_THAU'])} empty="Chọn" />
      <Text label="Số hợp đồng" value={f.so} onChange={set('so')} />
      <Text label="Tiêu đề" value={f.tieuDe} onChange={set('tieuDe')} />
      <Choice label="Gói thầu" value={f.goiThauId} onChange={set('goiThauId')} options={bidPackages.map((b) => [b.id, `${b.code} — ${b.name}`])} empty="Không gắn gói thầu" />
      {f.chieu === 'GIAO_THAU' && (
        <Choice
          label="Hợp đồng nhận thầu (hợp đồng cha)"
          value={f.hopDongChaId}
          onChange={set('hopDongChaId')}
          options={contracts.filter((c) => c.direction === 'NHAN_THAU').map((c) => [c.id, c.number])}
          empty="Chọn"
        />
      )}
      <Choice label="Bên giao" value={f.benGiaoId} onChange={set('benGiaoId')} options={partnerOptions(partners)} empty="Chọn" />
      <Choice label="Bên nhận" value={f.benNhanId} onChange={set('benNhanId')} options={partnerOptions(partners)} empty="Chọn" />
      {/* M31-9 (docs/64 mục 4.6): hợp đồng giao thầu — bên nhận là thầu phụ; hiện huy hiệu và cảnh báo xếp loại, KHÔNG chặn lưu. */}
      {f.chieu === 'GIAO_THAU' && f.benNhanId && <PartnerRatingHint partnerId={f.benNhanId} />}
      <Text label="Ngày ký" type="date" value={f.ngayKy} onChange={set('ngayKy')} />
      <Text label="Ngày hiệu lực" type="date" value={f.ngayHieuLuc} onChange={set('ngayHieuLuc')} />
      <Digits label="Giá trị hợp đồng (đồng)" money value={f.giaTri} onChange={set('giaTri')} />
      <Text label="Thuế GTGT (%)" value={f.thueGtgt} onChange={set('thueGtgt')} />
      <Digits label="Thời hạn (ngày)" value={f.thoiHanNgay} onChange={set('thoiHanNgay')} />
      {/* Làm tròn theo điều khoản của hợp đồng (docs/40 mục 4.2); mặc định nửa lên đến 1 đồng như máy chủ. */}
      <Choice label="Cách làm tròn theo hợp đồng" value={f.lamTronCach} onChange={set('lamTronCach')} options={codes(['HALF_UP', 'DOWN', 'UP'])} empty="Chọn" />
      <Digits label="Làm tròn đến (đồng)" value={f.lamTronDonVi} onChange={set('lamTronDonVi')} />
      <TextArea label="Điều khoản thanh toán" value={f.dieuKhoanThanhToan} onChange={(e) => set('dieuKhoanThanhToan')(e.target.value)} />
      <div className="ui-dong-lap">
        <strong>Phần hợp đồng (mỗi phần một loại giá)</strong>
        {parts.map((p, i) => (
          <div key={i} className="ui-luoi-o">
            <Text label={`Mã phần ${i + 1}`} value={p.ma} onChange={setPart(i, 'ma')} />
            <Text label={`Tên phần ${i + 1}`} value={p.ten} onChange={setPart(i, 'ten')} />
            <Choice label={`Loại giá phần ${i + 1}`} value={p.loaiGia} onChange={setPart(i, 'loaiGia')} options={codes(PRICE_TYPES)} empty="Chọn" />
            {parts.length > 1 && (
              <Button variant="phu" onClick={() => setParts(parts.filter((_, j) => j !== i))}>
                Bỏ phần {i + 1}
              </Button>
            )}
          </div>
        ))}
        <Button variant="phu" onClick={() => setParts([...parts, PART_EMPTY])}>
          Thêm phần
        </Button>
      </div>
      <ActionButton
        action={async () => {
          const chieu = required(f.chieu, 'chiều hợp đồng');
          if (chieu === 'GIAO_THAU') required(f.hopDongChaId, 'hợp đồng nhận thầu (hợp đồng cha)');
          return api.post<{ id: string }>(`/du-an/${projectId}/hop-dong`, {
            chieu,
            so: required(f.so, 'số hợp đồng'),
            ...(f.tieuDe.trim() ? { tieuDe: f.tieuDe.trim() } : {}),
            goiThauId: orNull(f.goiThauId),
            ngayKy: required(f.ngayKy, 'ngày ký'),
            ngayHieuLuc: orNull(f.ngayHieuLuc),
            benGiaoId: required(f.benGiaoId, 'bên giao'),
            benNhanId: required(f.benNhanId, 'bên nhận'),
            giaTri: required(f.giaTri, 'giá trị hợp đồng'),
            thueGtgtPhanVan: parsePercentBp(f.thueGtgt, 'Thuế GTGT'),
            thoiHanNgay: f.thoiHanNgay ? Number(f.thoiHanNgay) : null,
            dieuKhoanThanhToan: orNull(f.dieuKhoanThanhToan),
            hopDongChaId: chieu === 'GIAO_THAU' ? f.hopDongChaId : null,
            lamTron: { cach: required(f.lamTronCach, 'cách làm tròn'), donVi: required(f.lamTronDonVi, 'đơn vị làm tròn') },
            phan: parts.map((p, i) => ({
              ma: required(p.ma, `mã phần ${i + 1}`),
              ten: required(p.ten, `tên phần ${i + 1}`),
              loaiGia: required(p.loaiGia, `loại giá phần ${i + 1}`),
            })),
          });
        }}
        onDone={(result) => {
          setF(CONTRACT_EMPTY);
          setParts([PART_EMPTY]);
          onCreated?.(result as { id: string });
        }}
      >
        Lập hợp đồng
      </ActionButton>
    </CreateBox>
  );
}

// ---------------------------------------------------------------- Tạm ứng

const ADVANCE_EMPTY = { giaTri: '', cachThuHoi: '', tyLeThuHoi: '', batDauThuHoi: '', ketThucThuHoi: '', baoLanhId: '', quyetDinhVuotMuc: '', ghiChu: '' };
const MILESTONE_EMPTY = { ma: '', moTa: '', soTien: '' };
const PERIOD_EMPTY = { ky: '', soTien: '' };

export function AdvanceCreateForm({
  contractId,
  projectId,
  guarantees,
  onCreated,
}: {
  contractId: string;
  projectId: string;
  /** Bảo lãnh tạm ứng của hợp đồng, để gắn vào khoản tạm ứng. */
  guarantees: { id: string; letterNumber: string }[];
  onCreated?: () => void;
}) {
  const allowed = usePermission('TAM_UNG_SUA', projectId);
  const [f, setF] = useState(ADVANCE_EMPTY);
  const [milestones, setMilestones] = useState([MILESTONE_EMPTY]);
  const [periods, setPeriods] = useState([PERIOD_EMPTY]);
  const [checks, setChecks] = useState<CheckView[]>([]);
  const set = (key: keyof typeof ADVANCE_EMPTY) => (v: string) => setF((old) => ({ ...old, [key]: v }));
  if (!allowed) return null;
  return (
    <>
      {/* Kết quả kiểm tra pháp lý của khoản vừa lập: chỉ cảnh báo, không chặn khi quy tắc chưa được pháp chế xác nhận. */}
      <Warnings checks={checks} />
      <CreateBox title="Lập tạm ứng mới">
        <Digits label="Giá trị tạm ứng theo hợp đồng (đồng)" money value={f.giaTri} onChange={set('giaTri')} />
        <Choice label="Cách thu hồi" value={f.cachThuHoi} onChange={set('cachThuHoi')} options={codes(['THEO_TY_LE', 'THEO_MOC', 'NHAP_TAY'])} empty="Chọn" />
        {f.cachThuHoi === 'THEO_TY_LE' && (
          <>
            <Text label="Tỷ lệ thu hồi mỗi kỳ (%)" value={f.tyLeThuHoi} onChange={set('tyLeThuHoi')} />
            <Text label="Bắt đầu thu hồi khi thanh toán đạt (%)" value={f.batDauThuHoi} onChange={set('batDauThuHoi')} />
            <Text label="Thu hồi hết khi thanh toán đạt (%)" value={f.ketThucThuHoi} onChange={set('ketThucThuHoi')} />
          </>
        )}
        {f.cachThuHoi === 'THEO_MOC' && (
          <div className="ui-dong-lap">
            <strong>Các mốc thu hồi</strong>
            {milestones.map((m, i) => (
              <div key={i} className="ui-luoi-o">
                <Text label={`Mã mốc ${i + 1}`} value={m.ma} onChange={(v) => setMilestones(milestones.map((x, j) => (j === i ? { ...x, ma: v } : x)))} />
                <Text label={`Mô tả mốc ${i + 1}`} value={m.moTa} onChange={(v) => setMilestones(milestones.map((x, j) => (j === i ? { ...x, moTa: v } : x)))} />
                <Digits label={`Số tiền thu hồi mốc ${i + 1} (đồng)`} money value={m.soTien} onChange={(v) => setMilestones(milestones.map((x, j) => (j === i ? { ...x, soTien: v } : x)))} />
              </div>
            ))}
            <Button variant="phu" onClick={() => setMilestones([...milestones, MILESTONE_EMPTY])}>
              Thêm mốc
            </Button>
          </div>
        )}
        {f.cachThuHoi === 'NHAP_TAY' && (
          <div className="ui-dong-lap">
            <strong>Lịch thu hồi theo kỳ thanh toán</strong>
            {periods.map((p, i) => (
              <div key={i} className="ui-luoi-o">
                <Digits label={`Kỳ thanh toán số (dòng ${i + 1})`} value={p.ky} onChange={(v) => setPeriods(periods.map((x, j) => (j === i ? { ...x, ky: v } : x)))} />
                <Digits label={`Số tiền thu hồi (dòng ${i + 1}, đồng)`} money value={p.soTien} onChange={(v) => setPeriods(periods.map((x, j) => (j === i ? { ...x, soTien: v } : x)))} />
              </div>
            ))}
            <Button variant="phu" onClick={() => setPeriods([...periods, PERIOD_EMPTY])}>
              Thêm kỳ
            </Button>
          </div>
        )}
        <Choice label="Bảo lãnh tạm ứng" value={f.baoLanhId} onChange={set('baoLanhId')} options={guarantees.map((g) => [g.id, g.letterNumber])} empty="Chưa có" />
        <Text label="Quyết định cho phép vượt mức (nếu có)" value={f.quyetDinhVuotMuc} onChange={set('quyetDinhVuotMuc')} />
        <Text label="Ghi chú" value={f.ghiChu} onChange={set('ghiChu')} />
        <ActionButton
          action={async () => {
            const giaTri = required(f.giaTri, 'giá trị tạm ứng');
            const cachThuHoi = required(f.cachThuHoi, 'cách thu hồi');
            const body: Record<string, unknown> = { giaTri, cachThuHoi, baoLanhId: orNull(f.baoLanhId), quyetDinhVuotMuc: orNull(f.quyetDinhVuotMuc), ghiChu: orNull(f.ghiChu) };
            if (cachThuHoi === 'THEO_TY_LE') {
              body.tyLeThuHoiPhanVan = parsePercentBp(required(f.tyLeThuHoi, 'tỷ lệ thu hồi'), 'Tỷ lệ thu hồi');
              body.batDauThuHoiPhanVan = parsePercentBp(f.batDauThuHoi, 'Mốc bắt đầu thu hồi');
              body.ketThucThuHoiPhanVan = parsePercentBp(f.ketThucThuHoi, 'Mốc thu hồi hết');
            }
            if (cachThuHoi === 'THEO_MOC') {
              body.cacMoc = milestones.map((m, i) => ({
                ma: required(m.ma, `mã mốc ${i + 1}`),
                ...(m.moTa.trim() ? { moTa: m.moTa.trim() } : {}),
                soTien: required(m.soTien, `số tiền thu hồi mốc ${i + 1}`),
              }));
            }
            if (cachThuHoi === 'NHAP_TAY') {
              body.lichNhapTay = periods.map((p, i) => ({ ky: Number(required(p.ky, `kỳ thanh toán dòng ${i + 1}`)), soTien: required(p.soTien, `số tiền thu hồi dòng ${i + 1}`) }));
            }
            return api.post<{ canhBao?: CheckView[] }>(`/hop-dong/${contractId}/tam-ung`, body);
          }}
          onDone={(result) => {
            setChecks((result as { canhBao?: CheckView[] }).canhBao ?? []);
            setF(ADVANCE_EMPTY);
            setMilestones([MILESTONE_EMPTY]);
            setPeriods([PERIOD_EMPTY]);
            onCreated?.();
          }}
        >
          Lập tạm ứng
        </ActionButton>
      </CreateBox>
    </>
  );
}

// ---------------------------------------------------------------- Bảo lãnh

const GUARANTEE_EMPTY = { duAnId: '', hopDongId: '', loai: '', nganHangId: '', soThu: '', benNhanId: '', giaTri: '', ngayPhatHanh: '', ngayHetHan: '', ghiChu: '' };

/** Lập bảo lãnh. Trong thẻ của hợp đồng thì dự án, hợp đồng đã biết; ở sổ bảo lãnh thì người dùng chọn dự án. */
export function GuaranteeCreateForm({ projectId, contractId, onCreated }: { projectId?: string; contractId?: string; onCreated?: () => void }) {
  const allowed = usePermission('BAO_LANH_SUA', projectId ?? 'BAT_KY');
  const partners = usePartners();
  const [f, setF] = useState(GUARANTEE_EMPTY);
  const set = (key: keyof typeof GUARANTEE_EMPTY) => (v: string) => setF((old) => ({ ...old, [key]: v }));
  const chosenProject = projectId ?? f.duAnId;
  const projects = useLoad(() => (projectId ? Promise.resolve([]) : api.get<{ id: string; code: string; name: string }[]>('/du-an')), [projectId]);
  const contracts = useLoad(
    () => (contractId || !chosenProject ? Promise.resolve([]) : api.get<{ id: string; number: string }[]>(`/du-an/${chosenProject}/hop-dong`)),
    [contractId, chosenProject],
  );
  if (!allowed) return null;
  return (
    <CreateBox title="Lập bảo lãnh mới">
      {!projectId && (
        <Choice label="Dự án" value={f.duAnId} onChange={(v) => setF((old) => ({ ...old, duAnId: v, hopDongId: '' }))} options={(projects.data ?? []).map((p) => [p.id, `${p.code} — ${p.name}`])} empty="Chọn" />
      )}
      {!contractId && (
        <Choice label="Hợp đồng" value={f.hopDongId} onChange={set('hopDongId')} options={(contracts.data ?? []).map((c) => [c.id, c.number])} empty="Không gắn hợp đồng (ví dụ bảo lãnh dự thầu)" />
      )}
      <Choice label="Loại bảo lãnh" value={f.loai} onChange={set('loai')} options={codes(['DU_THAU', 'THUC_HIEN_HD', 'TAM_UNG', 'BAO_HANH'])} empty="Chọn" />
      <Choice label="Ngân hàng phát hành" value={f.nganHangId} onChange={set('nganHangId')} options={partnerOptions(partners, 'NGAN_HANG')} empty="Chọn" />
      <Text label="Số thư bảo lãnh" value={f.soThu} onChange={set('soThu')} />
      <Choice label="Bên nhận bảo lãnh" value={f.benNhanId} onChange={set('benNhanId')} options={partnerOptions(partners)} empty="Chọn" />
      <Digits label="Giá trị bảo lãnh (đồng)" money value={f.giaTri} onChange={set('giaTri')} />
      <Text label="Ngày phát hành" type="date" value={f.ngayPhatHanh} onChange={set('ngayPhatHanh')} />
      <Text label="Ngày hết hạn" type="date" value={f.ngayHetHan} onChange={set('ngayHetHan')} />
      <Text label="Ghi chú" value={f.ghiChu} onChange={set('ghiChu')} />
      <ActionButton
        action={async () => {
          const body = {
            duAnId: required(chosenProject, 'dự án'),
            hopDongId: contractId ?? orNull(f.hopDongId),
            loai: required(f.loai, 'loại bảo lãnh'),
            nganHangId: required(f.nganHangId, 'ngân hàng phát hành'),
            soThu: required(f.soThu, 'số thư bảo lãnh'),
            benNhanId: required(f.benNhanId, 'bên nhận bảo lãnh'),
            giaTri: required(f.giaTri, 'giá trị bảo lãnh'),
            ngayPhatHanh: required(f.ngayPhatHanh, 'ngày phát hành'),
            ngayHetHan: required(f.ngayHetHan, 'ngày hết hạn'),
            ghiChu: orNull(f.ghiChu),
          };
          if (body.ngayHetHan < body.ngayPhatHanh) throw new Error('Ngày hết hạn phải sau ngày phát hành.');
          return api.post('/bao-lanh', body);
        }}
        onDone={() => {
          setF(GUARANTEE_EMPTY);
          onCreated?.();
        }}
      >
        Lập bảo lãnh
      </ActionButton>
    </CreateBox>
  );
}

// ---------------------------------------------------------------- Nhân sự chủ chốt (PL-09)

const PERSON_EMPTY = {
  hoTen: '', vaiTro: '', quyetDinhGiao: '', trinhDo: '', chuyenNganh: '', soThangKinhNghiem: '', linhVucChungChi: '', hangChungChi: '', soChungChi: '', hanChungChi: '',
  hangYeuCau: '', nguoiTrongHoSoDuThau: '',
};
const GRADES = codes(['I', 'II', 'III']);

/** PL-09: khai nhân sự chủ chốt; máy chủ đối chiếu điều kiện và trả cảnh báo, giao diện chỉ hiển thị lại. */
export function PersonnelCreateForm({ projectId, onCreated }: { projectId: string; onCreated?: () => void }) {
  const allowed = usePermission('NHAN_SU_SUA', projectId);
  const [f, setF] = useState(PERSON_EMPTY);
  const [checks, setChecks] = useState<CheckView[]>([]);
  const set = (key: keyof typeof PERSON_EMPTY) => (v: string) => setF((old) => ({ ...old, [key]: v }));
  if (!allowed) return null;
  return (
    <>
      <Warnings checks={checks} />
      <CreateBox title="Thêm nhân sự chủ chốt">
        <Text label="Họ tên" value={f.hoTen} onChange={set('hoTen')} />
        <Choice label="Vai trò" value={f.vaiTro} onChange={set('vaiTro')} options={codes(['CHI_HUY_TRUONG', 'PHU_TRACH_AN_TOAN', 'PHU_TRACH_KY_THUAT', 'PHU_TRACH_CHAT_LUONG', 'KHAC'])} empty="Chọn" />
        <Text label="Quyết định giao nhiệm vụ" value={f.quyetDinhGiao} onChange={set('quyetDinhGiao')} />
        <Choice label="Trình độ" value={f.trinhDo} onChange={set('trinhDo')} options={codes(['TRUNG_CAP', 'CAO_DANG', 'DAI_HOC', 'THAC_SI', 'TIEN_SI'])} empty="Chưa rõ" />
        <Text label="Chuyên ngành" value={f.chuyenNganh} onChange={set('chuyenNganh')} />
        <Digits label="Số tháng kinh nghiệm" value={f.soThangKinhNghiem} onChange={set('soThangKinhNghiem')} />
        <Text label="Lĩnh vực chứng chỉ" value={f.linhVucChungChi} onChange={set('linhVucChungChi')} />
        <Choice label="Hạng chứng chỉ" value={f.hangChungChi} onChange={set('hangChungChi')} options={GRADES} empty="Chưa có" />
        <Text label="Số chứng chỉ" value={f.soChungChi} onChange={set('soChungChi')} />
        <Text label="Hạn chứng chỉ" type="date" value={f.hanChungChi} onChange={set('hanChungChi')} />
        <Choice label="Hạng yêu cầu của công trình" value={f.hangYeuCau} onChange={set('hangYeuCau')} options={GRADES} empty="Chưa rõ" />
        <Text label="Người nêu trong hồ sơ dự thầu" value={f.nguoiTrongHoSoDuThau} onChange={set('nguoiTrongHoSoDuThau')} />
        <ActionButton
          action={async () =>
            api.post<{ canhBao?: CheckView[] }>(`/du-an/${projectId}/nhan-su`, {
              hoTen: required(f.hoTen, 'họ tên'),
              vaiTro: required(f.vaiTro, 'vai trò'),
              quyetDinhGiao: orNull(f.quyetDinhGiao),
              trinhDo: orNull(f.trinhDo),
              chuyenNganh: orNull(f.chuyenNganh),
              soThangKinhNghiem: f.soThangKinhNghiem ? Number(f.soThangKinhNghiem) : null,
              linhVucChungChi: orNull(f.linhVucChungChi),
              hangChungChi: orNull(f.hangChungChi),
              soChungChi: orNull(f.soChungChi),
              hanChungChi: orNull(f.hanChungChi),
              hangYeuCau: orNull(f.hangYeuCau),
              nguoiTrongHoSoDuThau: orNull(f.nguoiTrongHoSoDuThau),
            })
          }
          onDone={(result) => {
            setChecks((result as { canhBao?: CheckView[] }).canhBao ?? []);
            setF(PERSON_EMPTY);
            onCreated?.();
          }}
        >
          Thêm nhân sự
        </ActionButton>
      </CreateBox>
    </>
  );
}

/** Mở màn hình của đối tượng vừa lập. */
export function goTo(path: string): void {
  window.location.hash = href(path);
}
