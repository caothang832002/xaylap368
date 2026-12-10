// TN-15, SX-2 (docs/71, docs/73): chọn bản vẽ rồi chọn phiên bản để đặt ảnh 360 — thay ô dán mã phiên bản (chủ dự án góp ý 10/12/2026).
// Liệt kê cả phiên bản chưa duyệt (ghi rõ "chưa duyệt"), bỏ phiên bản đã hủy. Mặc định chọn bản hiện hành, nếu chưa có thì bản mới nhất.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { useLoad } from '../components/common';
import { SelectInput } from '../components/ui';

interface DrawingHead {
  id: string;
  soHieu: string;
  ten: string;
}

export interface RevisionOption {
  id: string;
  thuTu: number;
  kyHieu: string;
  loai: 'THIET_KE' | 'DIEU_CHINH' | 'HOAN_CONG';
  trangThai: 'NHAP' | 'DA_DUYET' | 'HUY';
  laBanHienHanh?: boolean;
}

const KIND_LABEL: Record<RevisionOption['loai'], string> = { THIET_KE: 'thiết kế', DIEU_CHINH: 'điều chỉnh', HOAN_CONG: 'hoàn công' };

export function revisionLabel(r: RevisionOption): string {
  return `Phiên bản ${r.kyHieu} (${KIND_LABEL[r.loai] ?? r.loai}${r.trangThai === 'NHAP' ? ', chưa duyệt' : ''}${r.laBanHienHanh ? ', đang dùng' : ''})`;
}

/** Phiên bản dùng được (bỏ bản đã hủy), mới nhất lên trước; và phiên bản nên chọn sẵn. */
export function usableRevisions(list: RevisionOption[]): { options: RevisionOption[]; preferred: string } {
  const options = list.filter((r) => r.trangThai !== 'HUY').sort((a, b) => b.thuTu - a.thuTu);
  const preferred = options.find((r) => r.laBanHienHanh)?.id ?? options[0]?.id ?? '';
  return { options, preferred };
}

export function RevisionPicker({ projectId, drawingLabel = 'Bản vẽ', onChange }: { projectId: string; drawingLabel?: string; onChange: (revisionId: string) => void }) {
  const drawings = useLoad(() => api.get<DrawingHead[]>(`/du-an/${projectId}/ban-ve`), [projectId]);
  const [drawingId, setDrawingId] = useState('');
  const [revisionId, setRevisionId] = useState('');
  const detail = useLoad(async () => (drawingId ? api.get<{ phienBan: RevisionOption[] }>(`/ban-ve/${drawingId}`) : null), [drawingId]);
  const { options, preferred } = usableRevisions(detail.data?.phienBan ?? []);

  useEffect(() => {
    setRevisionId(preferred);
    onChange(preferred);
    // onChange do trang cha truyền vào; chỉ chạy lại khi đổi bản vẽ hoặc phiên bản nên chọn.
  }, [preferred, drawingId]);

  const list = drawings.data ?? [];
  if (drawings.data && list.length === 0) {
    return <p className="ui-chu-phu">Dự án chưa có bản vẽ nào. Thêm bản vẽ (mặt bằng) ở mục Bản vẽ của dự án trước rồi quay lại đặt ảnh.</p>;
  }
  return (
    <>
      <SelectInput label={drawingLabel} value={drawingId} onChange={(event) => setDrawingId(event.target.value)}>
        <option value="">— Chọn bản vẽ —</option>
        {list.map((d) => (
          <option key={d.id} value={d.id}>
            {d.soHieu} — {d.ten}
          </option>
        ))}
      </SelectInput>
      {drawingId && (
        <SelectInput
          label="Phiên bản"
          value={revisionId}
          hint={options.length === 0 ? 'Bản vẽ này chưa có phiên bản nào dùng được.' : undefined}
          onChange={(event) => {
            setRevisionId(event.target.value);
            onChange(event.target.value);
          }}
        >
          {options.map((r) => (
            <option key={r.id} value={r.id}>
              {revisionLabel(r)}
            </option>
          ))}
        </SelectInput>
      )}
    </>
  );
}
