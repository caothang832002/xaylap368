// PL-13, docs/40 mục 4.1 — xác định quy định áp dụng cho hợp đồng (hàm thuần).
// Phần mềm chỉ GỢI Ý từ nguồn vốn và các mốc; người có quyền xác nhận. Mốc chuyển tiếp lấy từ quy tắc
// PL-13-MOC-CHUYEN-TIEP (bộ quy tắc pháp lý), không viết cứng.
// Phạm vi: chỉ quy định về HỢP ĐỒNG XÂY DỰNG. Hóa đơn, thuế, an toàn luôn theo quy định hiệu lực tại ngày
// phát sinh nghĩa vụ, nên không bị khối này chặn (contractGates).

export type RegimeSuggestion = 'QUY_DINH_TRUOC_MOC_CHUYEN_TIEP' | 'QUY_DINH_TU_MOC_CHUYEN_TIEP' | 'CAN_XEM_XET';

export interface RegimeInputs {
  fundingSource: 'DAU_TU_CONG' | 'PPP' | 'TU_NHAN' | 'HON_HOP' | null;
  hsmtApprovedDate: Date | null;
  hsmtIssuedDate: Date | null;
  bidClosingDate: Date | null;
  signedDate: Date;
}

export interface RegimeSuggestionResult {
  goiY: RegimeSuggestion;
  lyDo: string[];
}

function fmt(date: Date): string {
  return date.toISOString().slice(0, 10).split('-').reverse().join('/');
}

export function suggestRegime(inputs: RegimeInputs, cutoff: Date): RegimeSuggestionResult {
  const reasons: string[] = [];
  const milestones: [string, Date | null][] = [
    ['phê duyệt hồ sơ mời thầu', inputs.hsmtApprovedDate],
    ['phát hành hồ sơ mời thầu', inputs.hsmtIssuedDate],
    ['đóng thầu', inputs.bidClosingDate],
    ['ký hợp đồng', inputs.signedDate],
  ];
  const known = milestones.filter((m): m is [string, Date] => m[1] !== null);
  const before = known.filter(([, d]) => d < cutoff);
  const missing = milestones.filter(([, d]) => d === null).map(([name]) => name);

  if (inputs.fundingSource === null) reasons.push('Chưa có nguồn vốn: cần bổ sung để xét điều khoản chuyển tiếp.');
  if (missing.length) reasons.push(`Thiếu mốc: ${missing.join(', ')}.`);
  for (const [name, date] of known) {
    reasons.push(`Mốc ${name} ${fmt(date)} ${date < cutoff ? 'trước' : 'từ'} mốc chuyển tiếp ${fmt(cutoff)}.`);
  }

  if (inputs.signedDate < cutoff) {
    reasons.push('Hợp đồng ký trước mốc chuyển tiếp: không tự áp quy định mới (TC-PL-001).');
    return { goiY: 'QUY_DINH_TRUOC_MOC_CHUYEN_TIEP', lyDo: reasons };
  }
  if (before.length > 0 || missing.length > 0 || inputs.fundingSource === null) {
    reasons.push(
      'Ký sau mốc nhưng có mốc đấu thầu trước mốc (hoặc thiếu dữ liệu): phụ thuộc điều khoản chuyển tiếp, nguồn vốn và thỏa thuận các bên — cần người có quyền xem xét (TC-PL-002).',
    );
    return { goiY: 'CAN_XEM_XET', lyDo: reasons };
  }
  return { goiY: 'QUY_DINH_TU_MOC_CHUYEN_TIEP', lyDo: reasons };
}

export interface ContractGate {
  choPhep: boolean;
  lyDo: string | null;
}

/**
 * Ràng buộc nghiệp vụ theo trạng thái quy định áp dụng (mục 4.1):
 * - Chưa DA_XAC_NHAN: KHÔNG cho phát hành hồ sơ thanh toán (M4 phải gọi hàm này).
 * - KHÔNG được chặn lập hóa đơn, ghi nhận sự cố an toàn hay nghĩa vụ pháp lý khác.
 */
export function contractGates(contract: { regimeStatus: 'CHUA_XAC_DINH' | 'DANG_XEM_XET' | 'DA_XAC_NHAN' }) {
  const confirmed = contract.regimeStatus === 'DA_XAC_NHAN';
  return {
    phatHanhHoSoThanhToan: {
      choPhep: confirmed,
      lyDo: confirmed ? null : 'Chưa xác nhận quy định áp dụng cho hợp đồng (PL-13).',
    } satisfies ContractGate,
    lapHoaDon: { choPhep: true, lyDo: null } satisfies ContractGate,
    ghiNhanSuCoAnToan: { choPhep: true, lyDo: null } satisfies ContractGate,
  };
}
