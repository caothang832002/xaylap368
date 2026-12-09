// docs/72 — đường đi tiền vốn đầu tư công và dự báo so với kế hoạch vốn năm.
// PL-83, PL-04 — CHUA-DOI-CHIEU: Nghị định 254/2025 (thay Nghị định 99/2021) được nêu trong đề xuất là không cho
// giải ngân vượt kế hoạch vốn năm. Chưa xác định số điều, chưa có bản gốc trong docs/van-ban-goc/. Không bịa số điều.
// Số ngày cơ quan thanh toán xử lý là cấu hình của 368 (có thể để trống). Không dùng số đó như thời hạn trong nghị định.
// Tiền là số nguyên đồng.

export const CAPITAL_LEGAL_NOTE =
  'Dự báo vốn nhà nước theo kế hoạch vốn năm do chủ đầu tư cung cấp (PL-83, liên quan PL-04 và Nghị định 254/2025). CHUA-DOI-CHIEU: chưa ghi số điều, cần luật sư đối chiếu. Máy chỉ cảnh báo khi khối lượng đã nghiệm thu vượt kế hoạch, không chặn lập hồ sơ. Số ngày cơ quan thanh toán, nếu có, là ước tính do 368 nhập, không phải thời hạn luật.';

/** Mốc cuối năm ngân sách dùng để báo sớm. Theo năm dương lịch trong đề xuất. CHUA-DOI-CHIEU, không phải điều khoản đã đối chiếu. */
export function fiscalYearEnd(year: number): string {
  return `${year}-12-31`;
}

export type CapitalLight = 'XANH' | 'VANG' | 'DO' | 'CHUA_RO';

export interface CapitalStep {
  buoc: 'NGHIEM_THU' | 'LAP_HO_SO' | 'GUI_CO_QUAN' | 'TIEN_VE';
  ten: string;
  soTienVnd: string;
}

export interface CapitalForecastInput {
  nam: number;
  /** null = chưa nhập kế hoạch. */
  keHoachVnd: bigint | null;
  daNghiemThuVnd: bigint;
  daLapHoSoVnd: bigint;
  daGuiCoQuanVnd: bigint;
  daVeVnd: bigint;
  /** Hồ sơ đã gửi cơ quan nhưng chưa ghi ngày tiền về. */
  hoSoChoTienVe: number;
  homNay: string;
  /** null = không đoán ngày tiền về. */
  soNgayCoQuan: number | null;
}

export interface CapitalForecast {
  den: CapitalLight;
  nhan: string;
  conLaiVnd: string | null;
  vuot: boolean;
  cacBuoc: CapitalStep[];
  canhBao: string[];
  ghiChuPhapLy: string;
}

function money(value: bigint): string {
  return value.toString();
}

/** So kế hoạch vốn năm với các mốc tiền. Không đọc cơ sở dữ liệu. */
export function forecastCapital(input: CapitalForecastInput): CapitalForecast {
  const cacBuoc: CapitalStep[] = [
    { buoc: 'NGHIEM_THU', ten: 'Đã nghiệm thu trong năm', soTienVnd: money(input.daNghiemThuVnd) },
    { buoc: 'LAP_HO_SO', ten: 'Đã lập hồ sơ thanh toán', soTienVnd: money(input.daLapHoSoVnd) },
    { buoc: 'GUI_CO_QUAN', ten: 'Chủ đầu tư đã gửi cơ quan thanh toán', soTienVnd: money(input.daGuiCoQuanVnd) },
    { buoc: 'TIEN_VE', ten: 'Tiền đã về', soTienVnd: money(input.daVeVnd) },
  ];
  const canhBao: string[] = [];
  if (input.keHoachVnd === null) {
    return {
      den: 'CHUA_RO',
      nhan: 'Chưa có kế hoạch vốn',
      conLaiVnd: null,
      vuot: false,
      cacBuoc,
      canhBao: ['Chưa nhập kế hoạch vốn năm. Cần chủ đầu tư cho số đã bố trí. Máy không tự lấy số này từ bên ngoài.'],
      ghiChuPhapLy: CAPITAL_LEGAL_NOTE,
    };
  }
  const conLai = input.keHoachVnd - input.daVeVnd;
  const vuot = input.daNghiemThuVnd > input.keHoachVnd;
  if (vuot) {
    canhBao.push(`Khối lượng đã nghiệm thu trong năm (${input.daNghiemThuVnd} đồng) vượt kế hoạch vốn năm (${input.keHoachVnd} đồng). Phần vượt có thể phải chờ năm sau. Đây là cảnh báo, không chặn hồ sơ.`);
  }
  const end = fiscalYearEnd(input.nam);
  const lateYear = input.homNay >= `${input.nam}-10-01` && input.homNay <= end;
  if (lateYear && input.hoSoChoTienVe > 0) {
    canhBao.push(`Còn ${input.hoSoChoTienVe} hồ sơ đã gửi cơ quan thanh toán mà chưa ghi tiền về, trong khi đã vào quý cuối năm (mốc cuối năm dương lịch ${end}, CHUA-DOI-CHIEU).`);
  }
  if (input.soNgayCoQuan === null) {
    canhBao.push('Chưa nhập số ngày ước tính cơ quan thanh toán xử lý, nên máy không đoán ngày tiền về. Số này do 368 nhập, không lấy từ nghị định.');
  }
  const den: CapitalLight = vuot ? 'DO' : canhBao.length > 1 || (lateYear && conLai > 0n && input.daNghiemThuVnd > input.daVeVnd) ? 'VANG' : 'XANH';
  const nhan = den === 'DO' ? 'Vượt kế hoạch vốn năm' : den === 'VANG' ? 'Cần theo dõi cuối năm' : 'Trong kế hoạch vốn';
  return { den, nhan, conLaiVnd: money(conLai), vuot, cacBuoc, canhBao, ghiChuPhapLy: CAPITAL_LEGAL_NOTE };
}
