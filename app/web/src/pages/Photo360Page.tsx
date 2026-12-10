// docs/71: đặt ảnh 360 lên bản vẽ bằng tay, xem và so cùng một điểm qua các ngày. Bộ xem tải lười.
import { lazy, Suspense, useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Breadcrumb, Card, DateInput, Notice, PageHeader, SelectInput, TabButtons, tabPanelProps, TextInput } from '../components/ui';
import { CapturePoints } from '../photos/CapturePoints';
import { pinBasisPoints } from '../dossier/drawing-pins';

const Photo360View = lazy(() => import('../photos/Photo360View').then((mod) => ({ default: mod.Photo360View })));

interface Shot {
  id: string;
  phienBanId: string;
  xPhanVan: number;
  yPhanVan: number;
  diem: string;
  ngay: string;
  canhBaoTyLe: string | null;
}

interface Board {
  anh: Shot[];
  diem: { ten: string; anh: Shot[] }[];
}

export function Photo360Page({ projectId }: { projectId: string }) {
  const [tab, setTab] = useState<'tu-do' | 'co-dinh'>('tu-do');
  return (
    <section>
      <Breadcrumb items={[{ label: 'Ảnh 360' }]} />
      <PageHeader title="Ảnh 360" />
      <TabButtons
        label="Cách xem ảnh 360"
        idPrefix="anh-360"
        active={tab}
        onChange={setTab}
        items={[
          { id: 'tu-do', label: 'Đặt trên bản vẽ' },
          { id: 'co-dinh', label: 'Điểm chụp cố định' },
        ]}
      />
      <div {...tabPanelProps('anh-360', tab)}>
        {tab === 'tu-do' && <FreePlace projectId={projectId} />}
        {tab === 'co-dinh' && <CapturePoints projectId={projectId} />}
      </div>
    </section>
  );
}

function FreePlace({ projectId }: { projectId: string }) {
  const board = useLoad(() => api.get<Board>(`/du-an/${projectId}/anh-360`), [projectId]);
  const canPlace = usePermission('BAN_VE_SUA', projectId);
  const [revisionId, setRevisionId] = useState('');
  const [spot, setSpot] = useState('Điểm 1');
  const [day, setDay] = useState('2026-12-08');
  const [place, setPlace] = useState({ xPhanVan: 5000, yPhanVan: 5000 });
  const [file, setFile] = useState<File | null>(null);
  const [compareSpot, setCompareSpot] = useState('');
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const [openView, setOpenView] = useState(false);
  const shots = board.data?.diem.find((group) => group.ten === compareSpot)?.anh ?? [];
  return (
    <>
      <Notice passive>Đặt ảnh equirectangular bằng tay trên khung. Phần mềm không tự định vị. Cùng tên điểm thì so được các ngày. Bộ xem chỉ tải khi bấm xem.</Notice>
      {canPlace && (
        <Card title="Đặt ảnh">
          <TextInput label="Mã phiên bản bản vẽ" value={revisionId} onChange={(event) => setRevisionId(event.target.value)} hint="Mã phiên bản trong hồ sơ bản vẽ, không phải mã bản vẽ." />
          <TextInput label="Tên điểm" value={spot} onChange={(event) => setSpot(event.target.value)} />
          <DateInput label="Ngày chụp" value={day} onChange={(event) => setDay(event.target.value)} />
          <div
            role="application"
            aria-label="Khung đặt ảnh"
            style={{ position: 'relative', height: 180, border: '1px solid var(--vien)', background: '#e8eef5' }}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setPlace(pinBasisPoints(rect.width, rect.height, event.clientX - rect.left, event.clientY - rect.top));
            }}
          >
            <span style={{ position: 'absolute', left: `${place.xPhanVan / 100}%`, top: `${place.yPhanVan / 100}%` }}>●</span>
          </div>
          <p className="ui-chu-phu">
            Vị trí {place.xPhanVan} / {place.yPhanVan} phần vạn.
          </p>
          <input aria-label="Ảnh 360" type="file" accept="image/jpeg,image/png" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          <ActionButton
            action={async () => {
              if (!revisionId.trim()) throw new Error('Hãy nhập phiên bản bản vẽ.');
              if (!file) throw new Error('Hãy chọn ảnh JPEG hoặc PNG.');
              const form = new FormData();
              form.append('tep', file);
              form.append('diem', spot);
              form.append('xPhanVan', String(place.xPhanVan));
              form.append('yPhanVan', String(place.yPhanVan));
              form.append('ngay', day);
              await api.post(`/ban-ve/phien-ban/${revisionId.trim()}/anh-360`, form);
              board.reload();
            }}
          >
            Lưu ảnh
          </ActionButton>
        </Card>
      )}
      <Status state={board}>
        {(data) => (
          <Card title="So cùng một điểm">
            {data.anh.length === 0 && <p>Chưa có ảnh 360.</p>}
            <SelectInput label="Điểm" value={compareSpot} onChange={(event) => { setCompareSpot(event.target.value); setLeft(''); setRight(''); }}>
              <option value="">—</option>
              {data.diem.map((group) => (
                <option key={group.ten} value={group.ten}>
                  {group.ten} ({group.anh.length} ngày)
                </option>
              ))}
            </SelectInput>
            {shots.length > 0 && (
              <div className="ui-luoi-o">
                <SelectInput label="Ngày bên trái" value={left} onChange={(event) => setLeft(event.target.value)}>
                  <option value="">—</option>
                  {shots.map((shot) => (
                    <option key={shot.id} value={shot.id}>
                      {String(shot.ngay).slice(0, 10)}
                      {shot.canhBaoTyLe ? ' (tỷ lệ lệch)' : ''}
                    </option>
                  ))}
                </SelectInput>
                <SelectInput label="Ngày bên phải" value={right} onChange={(event) => setRight(event.target.value)}>
                  <option value="">—</option>
                  {shots.map((shot) => (
                    <option key={shot.id} value={shot.id}>
                      {String(shot.ngay).slice(0, 10)}
                    </option>
                  ))}
                </SelectInput>
              </div>
            )}
            {(left || right) && !openView && <ActionButton action={async () => setOpenView(true)}>Mở bộ xem 360</ActionButton>}
            {openView && (
              <Suspense fallback={<p>Đang tải bộ xem…</p>}>
                <div className="ui-luoi-o">
                  {left && <Photo360View photoId={left} label="Bên trái" />}
                  {right && <Photo360View photoId={right} label="Bên phải" />}
                </div>
              </Suspense>
            )}
          </Card>
        )}
      </Status>
    </>
  );
}
