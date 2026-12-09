// docs/70: chấm vào / ra trên điện thoại. Vị trí lấy từ máy; ngoài bán kính do máy chủ gắn cờ, không chặn.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import { Card, DataTable, Notice, StatusBadge, TextArea, type Column } from '../components/ui';
import { currentPosition } from '../evidence/photo';
import { formatDate } from '../format';

export interface SiteCheckRow {
  id: string;
  nguoiDung: string | null;
  loai: 'VAO' | 'RA';
  luc: string;
  khoangCachM: number | null;
  banKinhM: number | null;
  ngoaiPhamVi: boolean;
  chuaDoiChieu: boolean;
  canhBao: string | null;
  daGhiNhan: boolean;
  lyDoGhiNhan: string | null;
}

export interface PositionReader {
  (): Promise<{ viDo: string; kinhDo: string; doChinhXacViTri: string | null } | null>;
}

export function SiteCheckPanel({ projectId, me, readPosition = currentPosition }: { projectId: string; me: Me | null; readPosition?: PositionReader }) {
  const canPunch = me ? canDo(me, 'CHAM_CONG_LAP', projectId) : false;
  const canOverride = me ? canDo(me, 'CHAM_CONG_DUYET', projectId) : false;
  const list = useLoad(() => api.get<SiteCheckRow[]>(`/du-an/${projectId}/cham-cong-vi-tri`), [projectId]);
  const [onlyOutside, setOnlyOutside] = useState(false);
  const rows = (list.data ?? []).filter((row) => !onlyOutside || row.ngoaiPhamVi);
  const punch = async (loai: 'VAO' | 'RA') => {
    const position = await readPosition();
    if (!position) throw new Error('Không lấy được vị trí. Hãy bật định vị cho trình duyệt rồi thử lại. Không chấm khi không có tọa độ.');
    await api.post(`/du-an/${projectId}/cham-cong-vi-tri`, {
      loai,
      viDo: Number(position.viDo),
      kinhDo: Number(position.kinhDo),
      doChinhXacM: position.doChinhXacViTri ? Number(position.doChinhXacViTri) : null,
    });
    list.reload();
  };
  const columns: Column<SiteCheckRow>[] = [
    { key: 'luc', header: 'Lúc', render: (row) => formatDate(row.luc) },
    { key: 'nguoi', header: 'Người', render: (row) => row.nguoiDung ?? '—' },
    { key: 'loai', header: 'Loại', render: (row) => (row.loai === 'VAO' ? 'Vào' : 'Ra') },
    { key: 'cach', header: 'Cách công trường', render: (row) => (row.khoangCachM === null ? 'Chưa đối chiếu' : `${row.khoangCachM.toLocaleString('vi-VN')} m`) },
    {
      key: 'co',
      header: 'Vị trí',
      render: (row) => (row.ngoaiPhamVi ? <StatusBadge tone="cho">Ngoài bán kính</StatusBadge> : row.chuaDoiChieu ? <StatusBadge tone="nhap">Chưa đối chiếu</StatusBadge> : <StatusBadge tone="dat">Trong bán kính</StatusBadge>),
    },
    {
      key: 'ghi',
      header: 'Ghi nhận',
      render: (row) =>
        row.daGhiNhan ? (
          row.lyDoGhiNhan ?? 'Đã ghi nhận'
        ) : row.ngoaiPhamVi && canOverride ? (
          <OverrideButton id={row.id} onDone={list.reload} />
        ) : (
          '—'
        ),
    },
  ];
  return (
    <Card title="Chấm vào / ra theo vị trí">
      <Notice passive>
        Bấm chấm trên điện thoại khi đang ở công trường. Nếu vị trí ngoài bán kính, phần mềm vẫn ghi và gắn cờ để chỉ huy xem — không chặn. Mất định vị thì không gửi lượt chấm.
      </Notice>
      {canPunch && (
        <div className="ui-thanh">
          <ActionButton action={() => punch('VAO')}>Chấm vào</ActionButton>
          <ActionButton variant="phu" action={() => punch('RA')}>Chấm ra</ActionButton>
        </div>
      )}
      <label className="ui-chu-phu">
        <input type="checkbox" checked={onlyOutside} onChange={(event) => setOnlyOutside(event.target.checked)} /> Chỉ lượt ngoài bán kính
      </label>
      <Status state={list}>
        {() => (
          <DataTable
            caption="Lượt chấm vào ra"
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            rowTone={(row) => (row.ngoaiPhamVi && !row.daGhiNhan ? 'cho' : undefined)}
            empty={{ title: 'Chưa có lượt chấm theo vị trí.', hint: 'Bấm Chấm vào khi tới công trường.' }}
          />
        )}
      </Status>
    </Card>
  );
}

function OverrideButton({ id, onDone }: { id: string; onDone: () => void }) {
  const [reason, setReason] = useState('Có mặt đúng công trường, định vị lệch (giả lập khi thử).');
  return (
    <div>
      <TextArea label={`Lý do ghi nhận lượt ${id.slice(0, 8)}`} value={reason} onChange={(event) => setReason(event.target.value)} />
      <ActionButton small variant="phu" action={() => api.post(`/cham-cong-vi-tri/${id}/ghi-nhan`, { lyDo: reason })} onDone={onDone}>
        Ghi nhận ngoại lệ
      </ActionButton>
    </div>
  );
}
