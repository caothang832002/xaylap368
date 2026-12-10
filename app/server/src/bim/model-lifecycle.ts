// VC-1c (docs/74; PL-85 CHUA-DOI-CHIEU; PL-07 áp như bản vẽ): vòng đời thông tin bốn trạng thái cho mô hình IFC (TN-8, docs/71).
// Mô hình có phiên bản theo chuỗi (`seriesId`, `seq`) và ghi nhận duyệt theo văn bản như phiên bản bản vẽ M6-2. Dùng lại đúng
// hàm của bản vẽ (VC-1): trạng thái sử dụng suy ra → `cdeState` → Đang soạn / Chia sẻ / Phát hành / Lưu trữ; không có quy tắc mới.
// Bản 1 của chuỗi coi như bản thiết kế gốc, bản 2 trở đi coi như bản điều chỉnh: người tải bản điều chỉnh không tự ghi nhận duyệt.
import { cdeState, CDE_STATE_LABELS, drawingUseStatus, selfApprovalBlocked, usableForConstruction, type CdeState, type DrawingKind, type DrawingUseStatus, type RevisionStatus } from '../completion/records-calc.js';

export interface ModelVersionState {
  id: string;
  seq: number;
  status: RevisionStatus;
  sharedAt: Date | null;
}

/** Bản 1 là bản thiết kế gốc; các bản sau là bản điều chỉnh của mô hình. */
export const modelVersionKind = (seq: number): DrawingKind => (seq <= 1 ? 'THIET_KE' : 'DIEU_CHINH');

/** Trạng thái sử dụng của từng phiên bản trong một chuỗi mô hình: bản đã duyệt mới nhất là bản hiện hành (DANG_THI_CONG), bản đã duyệt cũ hơn bị thay thế. */
export function modelUseStatus<T extends ModelVersionState>(versions: readonly T[]): Map<string, DrawingUseStatus> {
  const use = drawingUseStatus(versions.map((v) => ({ id: v.id, seq: v.seq, status: v.status, kind: modelVersionKind(v.seq) })));
  return new Map([...use].map(([id, value]) => [id, value.trangThai]));
}

export interface ModelLifecycleView {
  trangThaiVongDoi: CdeState;
  nhanTrangThaiVongDoi: string;
  duocDungThiCong: boolean;
  laBanHienHanh: boolean;
}

export function modelLifecycle(use: DrawingUseStatus, sharedAt: Date | null): ModelLifecycleView {
  const state = cdeState(use, sharedAt);
  return { trangThaiVongDoi: state, nhanTrangThaiVongDoi: CDE_STATE_LABELS[state], duocDungThiCong: usableForConstruction(use), laBanHienHanh: use === 'DANG_THI_CONG' };
}

/** PL-07, IAM-02: người tải bản điều chỉnh (bản 2 trở đi) không tự ghi nhận duyệt cho bản của mình. */
export const modelSelfApprovalBlocked = (seq: number, creatorId: string | null, recorderId: string): boolean => selfApprovalBlocked(modelVersionKind(seq), creatorId, recorderId);

/** Không ghi nhận duyệt bản cũ hơn bản đang hiện hành của chuỗi (bản đó sẽ thành Lưu trữ ngay, dễ hiểu nhầm). */
export function olderThanCurrent<T extends ModelVersionState>(versions: readonly T[], seq: number): boolean {
  return versions.some((v) => v.status === 'DA_DUYET' && v.seq > seq);
}
