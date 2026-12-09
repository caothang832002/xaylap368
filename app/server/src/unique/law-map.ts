// docs/72 — bản đồ hợp đồng và mẫu biểu khi một nghị định mới có hiệu lực.
// PL-13, PL-84 — CHUA-DOI-CHIEU. Phần mềm chỉ đọc trạng thái quy định áp dụng đã có (PL-13) và nội dung luật do pháp chế nhập.
// Không tự kết luận điều khoản chuyển tiếp. Không bịa số điều.

export const LAW_MAP_LEGAL_NOTE =
  'Bản đồ chuyển tiếp đọc quy định áp dụng của từng hợp đồng (PL-13) và danh mục văn bản do pháp chế nhập. CHUA-DOI-CHIEU (PL-84): cần luật sư nhập và đối chiếu điều khoản chuyển tiếp. Máy không tự bịa điều khoản.';

export interface LawChangeRow {
  ma: string;
  ten: string;
  thayCho: string | null;
  hieuLuc: string;
  mauBieu: string;
  dieuKhoanChuyenTiep: string | null;
}

export interface ContractRegimeRow {
  hopDongId: string;
  soHopDong: string;
  ngayKy: string;
  nguonVon: string | null;
  trangThai: 'CHUA_XAC_DINH' | 'DANG_XEM_XET' | 'DA_XAC_NHAN';
  quyDinh: 'QUY_DINH_TRUOC_MOC_CHUYEN_TIEP' | 'QUY_DINH_TU_MOC_CHUYEN_TIEP' | 'THEO_THOA_THUAN_CAC_BEN' | null;
}

export interface LawContractGroup {
  hopDongId: string;
  soHopDong: string;
  lyDo: string;
}

export interface LawImpact {
  ma: string;
  ten: string;
  hieuLuc: string;
  thayCho: string | null;
  mauBieu: string;
  dieuKhoanChuyenTiep: string | null;
  conTheoLuatCu: LawContractGroup[];
  theoLuatMoi: LawContractGroup[];
  canXemXet: LawContractGroup[];
}

function group(row: ContractRegimeRow, lyDo: string): LawContractGroup {
  return { hopDongId: row.hopDongId, soHopDong: row.soHopDong, lyDo };
}

/** Xếp hợp đồng theo ngày ký và trạng thái PL-13 so với ngày hiệu lực văn bản đã nhập. */
export function mapLawChanges(changes: readonly LawChangeRow[], contracts: readonly ContractRegimeRow[]): { vanBan: LawImpact[]; ghiChuPhapLy: string } {
  const vanBan = changes.map((change) => {
    const conTheoLuatCu: LawContractGroup[] = [];
    const theoLuatMoi: LawContractGroup[] = [];
    const canXemXet: LawContractGroup[] = [];
    for (const contract of contracts) {
      const signedBefore = contract.ngayKy < change.hieuLuc;
      if (contract.trangThai !== 'DA_XAC_NHAN' || contract.quyDinh === null) {
        canXemXet.push(group(contract, signedBefore
          ? `Ký ${contract.ngayKy} trước ngày hiệu lực ${change.hieuLuc} nhưng chưa xác nhận quy định áp dụng (PL-13).`
          : `Ký ${contract.ngayKy} từ ngày hiệu lực ${change.hieuLuc} nhưng chưa xác nhận quy định áp dụng (PL-13).`));
        continue;
      }
      if (contract.quyDinh === 'QUY_DINH_TRUOC_MOC_CHUYEN_TIEP' || (signedBefore && contract.quyDinh === 'THEO_THOA_THUAN_CAC_BEN')) {
        conTheoLuatCu.push(group(contract, `Đã xác nhận ${contract.quyDinh}. Ký ${contract.ngayKy}. Vẫn theo thỏa thuận hoặc quy định trước, cho đến khi pháp chế nói khác.`));
        continue;
      }
      if (contract.quyDinh === 'QUY_DINH_TU_MOC_CHUYEN_TIEP' && !signedBefore) {
        theoLuatMoi.push(group(contract, `Đã xác nhận quy định từ mốc chuyển tiếp và ký ${contract.ngayKy} từ ngày hiệu lực. Mẫu biểu cần đối chiếu: ${change.mauBieu}`));
        continue;
      }
      canXemXet.push(group(contract, `Ký ${contract.ngayKy}, quy định đã chọn là ${contract.quyDinh}. Cần pháp chế xem điều khoản chuyển tiếp đã nhập${change.dieuKhoanChuyenTiep ? '' : ' (hiện chưa nhập)'}.`));
    }
    return { ...change, conTheoLuatCu, theoLuatMoi, canXemXet };
  });
  return { vanBan, ghiChuPhapLy: LAW_MAP_LEGAL_NOTE };
}
