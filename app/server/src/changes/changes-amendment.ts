// M11-2 (docs/47 mục 4.4): trạng thái của thay đổi hợp đồng đi theo phụ lục chứa nó.
// - Phụ lục HIEU_LUC → các thay đổi gắn với phụ lục chuyển DA_VAO_PHU_LUC.
// - Phụ lục HUY (kể cả hủy khi còn nháp) → các thay đổi quay về trạng thái đã chấp thuận (CHAP_THUAN hoặc CHAP_THUAN_MOT_PHAN, đúng
//   như kết quả quyết định đã ghi) và được gỡ khỏi phụ lục, để có thể đưa vào phụ lục khác. Một thay đổi chỉ thuộc một phụ lục chưa hủy.
// Gọi TRONG giao dịch đổi trạng thái phụ lục (src/contracts/versions.controller.ts). Tệp này không phụ thuộc controller nào.
import { writeAudit } from '../common/audit.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];

export async function syncChangesWithVersion(tx: Tx, version: { id: string; projectId: string; number: string | null; seq: number }, event: 'HIEU_LUC' | 'HUY', userId: string): Promise<number> {
  const changes = await tx.contractChange.findMany({ where: { contractVersionId: version.id } });
  const label = version.number ?? `số ${version.seq}`;
  for (const change of changes) {
    if (event === 'HIEU_LUC') {
      await tx.contractChange.update({ where: { id: change.id }, data: { status: 'DA_VAO_PHU_LUC' } });
      await writeAudit(tx, { entityType: 'ContractChange', entityId: change.id, action: 'VAO_PHU_LUC', projectId: change.projectId, userId, before: { trangThai: change.status }, after: { trangThai: 'DA_VAO_PHU_LUC', ghiChu: `Phụ lục ${label} có hiệu lực` } });
    } else {
      // Bản ghi cũ chưa có kết quả quyết định: suy từ số đề nghị và số chấp thuận.
      const back = change.decisionResult === 'CHAP_THUAN' || change.decisionResult === 'CHAP_THUAN_MOT_PHAN' ? change.decisionResult : change.approvedAmount === change.proposedAmount && change.approvedDays === change.proposedDays ? 'CHAP_THUAN' : 'CHAP_THUAN_MOT_PHAN';
      await tx.contractChange.update({ where: { id: change.id }, data: { status: back, contractVersionId: null } });
      await tx.contractChangeLine.updateMany({ where: { changeId: change.id }, data: { newLineKey: null } });
      await writeAudit(tx, { entityType: 'ContractChange', entityId: change.id, action: 'PHU_LUC_HUY', projectId: change.projectId, userId, before: { trangThai: change.status, phuLucId: version.id }, after: { trangThai: back, phuLucId: null, ghiChu: `Phụ lục ${label} bị hủy` } });
    }
  }
  return changes.length;
}
