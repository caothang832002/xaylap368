// Bản nháp tóm tắt tuần. Người lập sửa rồi mới gửi bằng nút gửi của báo cáo. Không tự gửi.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton } from '../components/common';
import { Card, Notice, TextArea } from '../components/ui';
import type { ReportDetail } from '../work/periodic-report-model';

const SOURCE: Record<string, string> = {
  MAU: 'Câu mẫu từ số liệu (chưa dùng AI)',
  TRO_LY: 'Trợ lý đã viết lại từ số liệu',
  SUA_TAY: 'Người lập đã sửa',
};

export function WeeklySummaryCard({ report, ownerId, onSaved }: { report: ReportDetail; ownerId: string | null; onSaved: () => void }) {
  const [text, setText] = useState(report.tomTat?.vanBan ?? '');
  const [source, setSource] = useState(report.tomTat?.nguon ?? null);
  const [note, setNote] = useState<string | null>(null);
  if (report.doiTuong !== 'DU_AN' || !report.duAnId) return null;
  const mine = ownerId !== null && report.nguoiLap?.id === ownerId;
  return (
    <Card title="Tóm tắt cho chủ đầu tư và giám sát">
      <Notice passive tone="cho">Bản nháp để chỉ huy đọc và sửa. Phần mềm không tự gửi. Mẫu báo cáo tuần là mẫu nội bộ, chưa đối chiếu văn bản gốc (PL-71).</Notice>
      {source && <p className="ui-chu-phu">{SOURCE[source] ?? source}. Chưa gửi.</p>}
      <TextArea label="Nội dung nháp" rows={8} value={text} onChange={(e) => setText(e.target.value)} readOnly={!mine} />
      {note && <Notice passive tone="tin">{note}</Notice>}
      {mine && (
        <div className="ui-thanh">
          <ActionButton
            action={async () => {
              const result = await api.post<{ vanBan: string; nguon: string; ghiChu: string }>(`/du-an/${report.duAnId}/bao-cao-tuan/tom-tat`, { tuan: report.tuNgay, baoCaoId: report.id });
              setText(result.vanBan);
              setSource(result.nguon);
              setNote(result.ghiChu);
              onSaved();
              return result;
            }}
          >
            Lập bản nháp từ số liệu tuần
          </ActionButton>
          <ActionButton
            variant="phu"
            action={async () => {
              const result = await api.put<{ vanBan: string; nguon: string }>(`/bao-cao-dinh-ky/${report.id}/tom-tat`, { vanBan: text });
              setSource(result.nguon);
              setNote('Đã lưu bản người lập sửa. Chưa gửi.');
              onSaved();
              return result;
            }}
          >
            Lưu bản đã sửa
          </ActionButton>
        </div>
      )}
    </Card>
  );
}
