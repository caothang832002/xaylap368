// CC-QR-1 (docs/76 mục 1): chỉ huy lập cổng chấm công, in tờ mã QR dán ở cổng, đổi mã, ngừng dùng.
// Trang mở ra khi quét mã cổng: GateCheckView (dùng nút chấm chung PunchButtons).
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad, type Me } from '../components/common';
import { Button, Card, DataTable, Notice, TextInput } from '../components/ui';
import { QrCode } from '../components/ui/QrCode';
import { formatDate } from '../format';
import { FaceConsentCard, useFaceStatus } from '../timesheet/face-photo';
import { PunchButtons } from './SiteCheckPanel';

export interface GateRow {
  id: string;
  ten: string;
  dangDung: boolean;
  lapLuc: string;
  maQr: string | null;
  duongDan: string | null;
}

/** Mã in ra là đường dẫn đầy đủ để camera điện thoại thường cũng mở được trang chấm công. */
export function gateUrl(duongDan: string, origin: string = typeof window === 'undefined' ? '' : window.location.origin): string {
  return `${origin}/#/${duongDan.replace(/^\/+/, '')}`;
}

export function GateCodesCard({ projectId, projectName }: { projectId: string; projectName?: string | null }) {
  const list = useLoad(() => api.get<GateRow[]>(`/du-an/${projectId}/cong-cham-cong`), [projectId]);
  const [name, setName] = useState('');
  const [printing, setPrinting] = useState<GateRow | null>(null);
  return (
    <Card title="Mã QR cổng chấm công">
      <Notice passive>
        In mã dán ở cổng công trường. Mỗi người có tài khoản tự quét bằng camera điện thoại rồi bấm Chấm vào hoặc Chấm ra. Phần mềm vẫn lấy vị trí điện thoại và gắn cờ nếu ở xa công trường, phòng khi tờ mã bị chụp lại mang đi nơi khác. Đổi mã thì tờ cũ hết tác dụng ngay.
      </Notice>
      <div className="ui-thanh">
        <TextInput label="Tên cổng mới" placeholder="Ví dụ: Cổng chính" value={name} onChange={(e) => setName(e.target.value)} />
        <ActionButton action={() => api.post(`/du-an/${projectId}/cong-cham-cong`, { ten: name })} onDone={() => { setName(''); list.reload(); }}>
          Lập cổng
        </ActionButton>
      </div>
      <Status state={list}>
        {(rows) => (
          <DataTable
            caption="Cổng chấm công"
            rows={rows}
            rowKey={(row) => row.id}
            empty={{ title: 'Chưa có cổng chấm công.', hint: 'Lập một cổng rồi in mã dán ở cổng.' }}
            columns={[
              { key: 'ten', header: 'Cổng', render: (row) => row.ten },
              { key: 'dung', header: 'Trạng thái', render: (row) => (row.dangDung ? 'Đang dùng' : 'Ngừng') },
              { key: 'lap', header: 'Lập lúc', render: (row) => formatDate(row.lapLuc) },
              {
                key: 'tac',
                header: 'Thao tác',
                render: (row) => (
                  <span className="ui-thanh">
                    {row.dangDung && row.duongDan && <Button small variant="phu" onClick={() => setPrinting(row)}>In mã</Button>}
                    <ActionButton small variant="phu" confirm="Đổi mã sẽ làm tờ mã đang dán không quét được nữa. Nhớ in tờ mới." action={() => api.post(`/cong-cham-cong/${row.id}/doi-ma`, {})} onDone={() => { setPrinting(null); list.reload(); }}>
                      Đổi mã
                    </ActionButton>
                    <ActionButton small variant="phu" action={() => api.patch(`/cong-cham-cong/${row.id}`, { dangDung: !row.dangDung })} onDone={() => { setPrinting(null); list.reload(); }}>
                      {row.dangDung ? 'Ngừng dùng' : 'Dùng lại'}
                    </ActionButton>
                  </span>
                ),
              },
            ]}
          />
        )}
      </Status>
      {printing?.duongDan && (
        <div className="ui-to-ma-cong">
          <h2>Quét mã để chấm công</h2>
          {projectName && <p>{projectName}</p>}
          <p><strong>{printing.ten}</strong></p>
          <QrCode value={gateUrl(printing.duongDan)} size={280} label={`Mã QR cổng ${printing.ten}`} />
          <p>Mở camera điện thoại, quét mã, đăng nhập phần mềm rồi bấm Chấm vào hoặc Chấm ra. Bật định vị cho trình duyệt.</p>
          <div className="ui-thanh">
            <Button
              onClick={() => {
                document.body.classList.add('ui-dang-in-cong');
                window.print();
                document.body.classList.remove('ui-dang-in-cong');
              }}
            >
              In tờ mã
            </Button>
            <Button variant="chu" onClick={() => setPrinting(null)}>Đóng</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

export interface GateScan {
  loai: 'CONG_CHAM_CONG';
  congId: string;
  tenCong: string;
  maCong: string;
  dangDung: boolean;
  duAnId: string;
  maDuAn: string;
  tenDuAn: string;
  anhKhuonMat: { bat: boolean; daDongY: boolean };
}

export function isGateScan(row: { loai?: string }): row is GateScan {
  return row.loai === 'CONG_CHAM_CONG';
}

/** Trang mở ra sau khi quét mã QR dán ở cổng. */
export function GateCheckView({ row, me }: { row: GateScan; me: (Me & { id?: string }) | null }) {
  const face = useFaceStatus(row.dangDung);
  const [last, setLast] = useState<string | null>(null);
  return (
    <>
      <Card title={`Chấm công tại ${row.tenCong}`}>
        <p>{row.maDuAn} — {row.tenDuAn}</p>
        {!row.dangDung ? (
          <Notice tone="cho">Cổng này đã ngừng dùng mã. Hãy quét mã đang dán ở cổng hoặc hỏi chỉ huy công trường.</Notice>
        ) : (
          <>
            <PunchButtons projectId={row.duAnId} me={me} gateCode={row.maCong} face={face.data ?? null} onPunched={() => setLast(new Date().toISOString())} />
            {last && <p className="ui-chu-phu">Xem các lượt đã chấm ở Chấm công của dự án, thẻ Vào / ra.</p>}
          </>
        )}
      </Card>
      {row.dangDung && face.data?.bat && <FaceConsentCard status={face.data} onChanged={face.reload} />}
    </>
  );
}
