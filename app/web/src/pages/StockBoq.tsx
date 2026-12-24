// M9-8 (docs/45 mục 5, 15): chọn dòng BOQ cho dòng đề xuất vật tư và dòng phiếu xuất ngay trên màn hình. Có dòng BOQ thì máy chủ
// mới đối chiếu định mức (STK-03, STK-04): đề xuất so với nhu cầu, phiếu xuất so với lượng được phép dùng. Không thêm API: dùng
// danh sách hợp đồng, BOQ theo ngày và bảng đối chiếu định mức đã có.
// Giao diện KHÔNG tự tính và không tự kết luận vượt định mức: dòng nhắc chỉ đọc lại số máy chủ trả về. Ô chọn không có đơn giá.
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { useState } from 'react';
import { api } from '../api';
import { canDo, useLoad, type Me } from '../components/common';
import { SelectInput } from '../components/ui';
import { flattenWbs, type WbsNode } from '../diary/model';
import { boqLineLabel, defaultBoqContract, normHint, uniqueBoqLines, type BoqLineOption, type NormComparison, type RequisitionForm } from '../stock/model';

export interface BoqContract {
  id: string;
  number: string;
  direction: string;
}

export interface BoqChoices {
  contracts: BoqContract[];
  /** Tải xong danh sách hợp đồng chưa (để phân biệt "dự án chưa có hợp đồng" với "đang tải"). */
  ready: boolean;
  contractId: string;
  setContractId: (id: string) => void;
  lines: BoqLineOption[];
  linesError: string | null;
  comparison: NormComparison | null;
}

/**
 * Dòng BOQ để chọn: của một hợp đồng trong dự án (mặc định hợp đồng nhận thầu đầu tiên), theo phiên bản có hiệu lực tại ngày chứng
 * từ — đúng phiên bản máy chủ dùng khi đối chiếu. Bảng đối chiếu định mức chỉ để hiện dòng nhắc; không tải được thì thôi, không chặn.
 */
export function useBoqChoices(projectId: string | null, date: string, initialContractId?: string | null): BoqChoices {
  const contracts = useLoad(() => (projectId ? api.get<BoqContract[]>(`/du-an/${projectId}/hop-dong`) : Promise.resolve([] as BoqContract[])), [projectId]);
  // M12-9b: mở từ "Lập nhanh" của công việc thì chọn sẵn hợp đồng của dòng BOQ công việc (không có trong dự án thì về mặc định).
  const [picked, setPicked] = useState(initialContractId ?? '');
  const list = contracts.data ?? [];
  const contractId = (list.some((c) => c.id === picked) ? picked : defaultBoqContract(list)?.id) ?? '';
  const query = date ? `?ngay=${date}` : '';
  const boq = useLoad(() => (contractId ? api.get<{ dong: BoqLineOption[] }>(`/hop-dong/${contractId}/boq${query}`) : Promise.resolve({ dong: [] as BoqLineOption[] })), [contractId, date]);
  // GY-0040 (bài 7i): bảng đối chiếu định mức cần quyền xem kho ở dự án (máy chủ: KHO_XEM). Người lập đơn mua không có quyền đó (đội
  // trưởng được cấp quyền lập đơn mua) thì không gọi, khỏi lỗi 403 ngầm; chờ biết quyền rồi mới gọi. Không tải được thông tin người dùng
  // thì gọi như cũ (máy chủ vẫn là nơi quyết định).
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canCompare = me.data ? Boolean(projectId) && canDo(me.data, 'KHO_XEM', projectId) : Boolean(me.error);
  const comparison = useLoad(
    () => (contractId && canCompare ? api.get<NormComparison>(`/hop-dong/${contractId}/dinh-muc/doi-chieu${query}`).catch(() => null) : Promise.resolve(null)),
    [contractId, date, canCompare],
  );
  return {
    contracts: list,
    ready: !contracts.loading,
    contractId,
    setContractId: setPicked,
    lines: uniqueBoqLines(boq.data?.dong ?? []),
    linesError: boq.error,
    comparison: comparison.data ?? null,
  };
}

/** Ô chọn hợp đồng lấy BOQ: chỉ hiện khi dự án có từ hai hợp đồng trở lên. */
export function BoqContractSelect({ choices }: { choices: BoqChoices }) {
  if (choices.contracts.length < 2) return null;
  return (
    <SelectInput label="Hợp đồng lấy dòng BOQ" value={choices.contractId} onChange={(e) => choices.setContractId(e.target.value)} hint="Định mức vật tư ghi theo dòng BOQ của hợp đồng này.">
      {choices.contracts.map((c) => (
        <option key={c.id} value={c.id}>
          {c.number}
        </option>
      ))}
    </SelectInput>
  );
}

/**
 * Ô chọn dòng BOQ của một dòng vật tư. Dòng đang gắn mà không có trong danh sách (thuộc hợp đồng khác, hoặc không còn ở phiên bản
 * tại ngày này) vẫn giữ nguyên, không tự bỏ.
 */
export function BoqLineSelect({ label, value, onChange, choices, materialId, purpose }: { label: string; value: string; onChange: (lineKey: string, line: BoqLineOption | null) => void; choices: BoqChoices; materialId: string; purpose: 'XUAT' | 'DE_XUAT' }) {
  const known = choices.lines.some((l) => l.lineKey === value);
  const hint = !choices.ready
    ? undefined
    : choices.contracts.length === 0
      ? 'Dự án chưa có hợp đồng nên chưa có dòng BOQ để chọn.'
      : choices.linesError
        ? `Chưa tải được dòng BOQ: ${choices.linesError}`
        : choices.lines.length === 0 && !value
          ? 'Hợp đồng chưa có dòng BOQ ở phiên bản có hiệu lực tại ngày này.'
          : normHint(choices.comparison, value, materialId, purpose);
  return (
    <SelectInput
      label={label}
      value={value}
      onChange={(e) => onChange(e.target.value, choices.lines.find((l) => l.lineKey === e.target.value) ?? null)}
      hint={hint}
    >
      <option value="">Không gắn dòng BOQ</option>
      {value && !known && <option value={value}>(dòng BOQ đang gắn, không có trong danh sách này)</option>}
      {choices.lines.map((l) => (
        <option key={l.lineKey} value={l.lineKey}>
          {boqLineLabel(l)}
        </option>
      ))}
    </SelectInput>
  );
}

/**
 * M9-8: hạng mục và dòng BOQ của một dòng đề xuất (dùng chung cho form lập và form sửa). Chọn dòng BOQ mà chưa chọn hạng mục thì
 * điền sẵn hạng mục của dòng BOQ đó (nếu dòng BOQ đã gắn hạng mục); người dùng đổi lại được.
 */
export function RequisitionLineLinks({ index, line, onChange, wbs, boq, edit = false }: { index: number; line: RequisitionForm['dong'][number]; onChange: (change: Partial<RequisitionForm['dong'][number]>) => void; wbs: WbsNode[]; boq: BoqChoices; edit?: boolean }) {
  const nodes = flattenWbs(wbs);
  const prefix = edit ? 'Sửa ' : '';
  const lower = (text: string) => (edit ? text.charAt(0).toLowerCase() + text.slice(1) : text);
  return (
    <>
      <SelectInput label={`${prefix}${lower('Hạng mục')} ${index + 1}`} value={line.hangMucId ?? ''} onChange={(e) => onChange({ hangMucId: e.target.value || null })}>
        <option value="">Không ghi hạng mục</option>
        {line.hangMucId && !nodes.some((n) => n.id === line.hangMucId) && <option value={line.hangMucId}>(hạng mục đang gắn)</option>}
        {nodes.map((n) => (
          <option key={n.id} value={n.id}>
            {n.label}
          </option>
        ))}
      </SelectInput>
      <BoqLineSelect
        label={`${prefix}${lower('Dùng cho dòng BOQ')} ${index + 1}`}
        value={line.dongBoqKey ?? ''}
        onChange={(dongBoqKey, picked) => onChange({ dongBoqKey: dongBoqKey || null, ...(picked?.wbsNodeId && !line.hangMucId && nodes.some((n) => n.id === picked.wbsNodeId) ? { hangMucId: picked.wbsNodeId } : {}) })}
        choices={boq}
        materialId={line.vatTuId}
        purpose="DE_XUAT"
      />
    </>
  );
}
