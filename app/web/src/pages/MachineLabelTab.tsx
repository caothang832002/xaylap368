// Tem QR của một máy: in, bàn giao, xem hạn kiểm định. Mã QR không chứa biển số.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import { Button, Card, Notice, PrintLabel, QrCode, scanUrl, TextInput } from '../components/ui';
import { formatDate } from '../format';

interface Label {
  ma: string;
  ten: string;
  loaiMay: string;
  bienSo: string | null;
  maQr: string | null;
  duongDan: string | null;
  hanKiemDinh: string | null;
  hetHanKiemDinh: boolean;
  canhBao: string | null;
  lichSu: { loai: string; ghiChu: string | null; nguoiNhan: string | null; luc: string; han?: string | null }[];
}

export function MachineLabelTab({ machineId, me }: { machineId: string; me: Me | null }) {
  const label = useLoad(() => api.get<Label>(`/may/${machineId}/nhan`).catch((error: { status?: number }) => (error.status === 409 ? null : Promise.reject(error))), [machineId]);
  const [holder, setHolder] = useState('');
  const canEdit = me ? canDo(me, 'MAY_SUA', 'BAT_KY') : false;
  const canHandover = canEdit || (me ? canDo(me, 'DIEU_PHOI_SUA', 'BAT_KY') : false);
  return (
    <Card title="Tem QR">
      <Notice passive tone="tin">Tem chỉ chứa mã ngẫu nhiên. Quét để xem lịch sử, bàn giao và hạn kiểm định. Hết hạn là cảnh báo.</Notice>
      <Status state={label}>
        {(data) => !data ? (
          canEdit ? <ActionButton action={() => api.post(`/may/${machineId}/qr`, {})} onDone={() => label.reload()}>Cấp tem QR</ActionButton> : <p>Máy chưa có tem.</p>
        ) : (
          <div className="ui-nhan-in">
            {data.maQr && <QrCode value={data.duongDan ? scanUrl(data.duongDan) : data.maQr} label={`Tem máy ${data.ma}`} size={160} />}
            <p><strong>{data.ma}</strong> — {data.ten}</p>
            <p>{data.loaiMay}{data.bienSo ? ` · ${data.bienSo}` : ''}</p>
            <p>Hạn kiểm định: {data.hanKiemDinh ? formatDate(data.hanKiemDinh) : 'Chưa có'}{data.hetHanKiemDinh ? ' — đã quá hạn' : ''}</p>
            {data.canhBao && <Notice tone="cho">{data.canhBao}</Notice>}
            {canEdit && <ActionButton variant="phu" confirm="Đổi mã sẽ làm tem đã in không quét được nữa." action={() => api.post(`/may/${machineId}/qr`, {})} onDone={() => label.reload()}>Đổi mã (thu hồi tem cũ)</ActionButton>}
            {canHandover && (
              <>
                <TextInput label="Người hoặc tổ nhận bàn giao" value={holder} onChange={(e) => setHolder(e.target.value)} />
                <ActionButton action={() => api.post(`/may/${machineId}/ban-giao`, { tenNguoiNhan: holder })} onDone={() => { setHolder(''); label.reload(); }}>Ghi bàn giao</ActionButton>
              </>
            )}
            <ul>{data.lichSu.slice(0, 12).map((row, i) => <li key={`${row.loai}-${i}`}>{row.loai}: {row.ghiChu ?? row.nguoiNhan ?? '—'} · {formatDate(row.luc)}</li>)}</ul>
            <Button variant="phu" onClick={() => window.print()}>In tem</Button>
            {data.duongDan && <PrintLabel duongDan={data.duongDan} title={`${data.ma} — ${data.ten}`}><p>{data.loaiMay}</p></PrintLabel>}
          </div>
        )}
      </Status>
    </Card>
  );
}
