// docs/73 SX-2: điểm chụp cố định trên mặt bằng, xem ảnh 360 theo ngày, so hai ngày cạnh nhau.
// Bộ xem three chỉ tải khi bấm xem.
import { lazy, Suspense, useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Button, Card, DataTable, DateInput, EmptyState, Field, Notice, SelectInput, TextInput } from '../components/ui';
import { pinBasisPoints } from '../dossier/drawing-pins';

const Photo360View = lazy(() => import('./Photo360View').then((mod) => ({ default: mod.Photo360View })));

interface Shot {
  id: string;
  ngay: string;
  canhBaoTyLe: string | null;
}

interface Point {
  id: string;
  ten: string;
  phienBanId: string;
  xPhanVan: number;
  yPhanVan: number;
  ghiChu: string | null;
  anh: Shot[];
}

interface DrawingHead {
  id: string;
  soHieu: string;
  ten: string;
  banHienHanh: { id: string; kyHieu: string } | null;
}

interface DayPoint {
  id: string;
  ten: string;
  anh: Shot | null;
}

interface Compare {
  diem: { ten: string };
  trai: Shot | null;
  phai: Shot | null;
}

function dayText(value: string): string {
  return String(value).slice(0, 10);
}

export function CapturePoints({ projectId }: { projectId: string }) {
  const canPlace = usePermission('BAN_VE_SUA', projectId);
  const [tick, setTick] = useState(0);
  const reload = () => setTick((value) => value + 1);
  const points = useLoad(() => api.get<{ diem: Point[] }>(`/du-an/${projectId}/diem-chup-360`), [projectId, tick]);
  const drawings = useLoad(() => api.get<DrawingHead[]>(`/du-an/${projectId}/ban-ve`), [projectId]);
  const [revisionId, setRevisionId] = useState('');
  const [drawingChoice, setDrawingChoice] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [place, setPlace] = useState({ xPhanVan: 5000, yPhanVan: 5000 });
  const [pointId, setPointId] = useState('');
  const [shotDay, setShotDay] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [viewDay, setViewDay] = useState('');
  const [leftDay, setLeftDay] = useState('');
  const [rightDay, setRightDay] = useState('');
  const [pair, setPair] = useState<Compare | null>(null);
  const [single, setSingle] = useState<{ id: string; label: string } | null>(null);
  const dayBoard = useLoad(async () => {
    if (!viewDay) return null;
    const query = new URLSearchParams({ ngay: viewDay });
    if (revisionId.trim()) query.set('phienBanId', revisionId.trim());
    return api.get<{ ngay: string; diem: DayPoint[] }>(`/du-an/${projectId}/diem-chup-360/theo-ngay?${query}`);
  }, [projectId, viewDay, revisionId, tick]);
  const plans = (drawings.data ?? []).filter((drawing) => drawing.banHienHanh);
  const onPlan = (points.data?.diem ?? []).filter((point) => !revisionId.trim() || point.phienBanId === revisionId.trim());
  const selected = (points.data?.diem ?? []).find((point) => point.id === pointId) ?? null;
  const openViewers = Boolean(pair || single);
  return (
    <>
      <Notice passive>Ghim mỗi chỗ một lần trên mặt bằng. Ảnh sau đó gắn vào đúng điểm và đúng ngày. Chọn hai ngày để xem trước và sau cạnh nhau.</Notice>
      {canPlace && (
        <Card title="Ghim điểm trên mặt bằng">
          <SelectInput
            label="Mặt bằng đã duyệt"
            value={drawingChoice}
            onChange={(event) => {
              const id = event.target.value;
              setDrawingChoice(id);
              const found = plans.find((drawing) => drawing.id === id);
              if (found?.banHienHanh) setRevisionId(found.banHienHanh.id);
            }}
          >
            <option value="">— Chưa chọn —</option>
            {plans.map((drawing) => (
              <option key={drawing.id} value={drawing.id}>
                {drawing.soHieu} — {drawing.ten} ({drawing.banHienHanh?.kyHieu})
              </option>
            ))}
          </SelectInput>
          <TextInput
            label="Mã phiên bản mặt bằng"
            value={revisionId}
            hint="Mã phiên bản trong hồ sơ bản vẽ. Bản nháp chưa duyệt thì dán mã vào đây."
            onChange={(event) => {
              setRevisionId(event.target.value);
              setDrawingChoice('');
            }}
          />
          <TextInput label="Tên điểm" value={name} onChange={(event) => setName(event.target.value)} />
          <TextInput label="Ghi chú" value={note} onChange={(event) => setNote(event.target.value)} />
          <div className="ui-mat-bang">
            <div
              className="ui-mat-bang-lop"
              role="application"
              aria-label="Mặt bằng"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setPlace(pinBasisPoints(rect.width, rect.height, event.clientX - rect.left, event.clientY - rect.top));
              }}
            />
            {onPlan.map((point) => (
              <Button
                key={point.id}
                variant="chu"
                className="ui-diem-chup"
                aria-label={point.ten}
                aria-pressed={point.id === pointId}
                style={{ left: `${point.xPhanVan / 100}%`, top: `${point.yPhanVan / 100}%` }}
                onClick={(event) => {
                  event.stopPropagation();
                  setPointId(point.id);
                  setPair(null);
                  setSingle(null);
                  setLeftDay('');
                  setRightDay('');
                }}
              />
            ))}
            <span className="ui-diem-chup-nhap" style={{ left: `${place.xPhanVan / 100}%`, top: `${place.yPhanVan / 100}%` }} aria-hidden="true" />
          </div>
          <p className="ui-chu-phu">
            Vị trí sẽ ghim: {place.xPhanVan} / {place.yPhanVan} phần vạn.
            {selected ? ` Đang chọn: ${selected.ten}.` : ' Bấm chấm trên mặt bằng để chọn điểm đã có.'}
          </p>
          <ActionButton
            action={async () => {
              if (!revisionId.trim()) throw new Error('Hãy chọn mặt bằng hoặc dán mã phiên bản.');
              if (!name.trim()) throw new Error('Hãy ghi tên điểm.');
              await api.post(`/du-an/${projectId}/diem-chup-360`, {
                phienBanId: revisionId.trim(),
                ten: name.trim(),
                xPhanVan: place.xPhanVan,
                yPhanVan: place.yPhanVan,
                ghiChu: note.trim() || undefined,
              });
              setName('');
              setNote('');
              reload();
            }}
          >
            Ghim điểm
          </ActionButton>
        </Card>
      )}
      <Status state={points}>
        {(data) => (
          <Card title="Điểm đã ghim">
            {data.diem.length === 0 && <EmptyState title="Chưa có điểm chụp" hint="Ghim một điểm trên mặt bằng, rồi tải ảnh từng ngày tại đúng điểm đó." />}
            {data.diem.length > 0 && (
              <DataTable
                caption="Điểm chụp cố định"
                rows={data.diem}
                rowKey={(row) => row.id}
                columns={[
                  { key: 'ten', header: 'Điểm', wide: true, render: (row) => row.ten },
                  {
                    key: 'ngay',
                    header: 'Ngày đã chụp',
                    render: (row) => (row.anh.length === 0 ? 'Chưa có ảnh' : row.anh.map((shot) => dayText(shot.ngay)).join(', ')),
                  },
                  {
                    key: 'chon',
                    header: 'Chọn',
                    render: (row) => (
                      <Button variant={row.id === pointId ? 'chinh' : 'phu'} small aria-pressed={row.id === pointId} onClick={() => { setPointId(row.id); setPair(null); setSingle(null); setLeftDay(''); setRightDay(''); }}>
                        {row.id === pointId ? 'Đang chọn' : 'Chọn'}
                      </Button>
                    ),
                  },
                ]}
              />
            )}
          </Card>
        )}
      </Status>
      {selected && canPlace && (
        <Card title={`Ảnh tại ${selected.ten}`}>
          <DateInput label="Ngày chụp" value={shotDay} onChange={(event) => setShotDay(event.target.value)} />
          <Field label="Ảnh 360" hint="JPEG hoặc PNG equirectangular. Vị trí lấy từ điểm đã ghim, không đặt lại.">
            <input aria-label="Ảnh 360 của điểm" type="file" accept="image/jpeg,image/png" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </Field>
          <ActionButton
            action={async () => {
              if (!shotDay) throw new Error('Hãy chọn ngày chụp.');
              if (!file) throw new Error('Hãy chọn ảnh JPEG hoặc PNG.');
              const form = new FormData();
              form.append('tep', file);
              form.append('ngay', shotDay);
              await api.post(`/diem-chup-360/${selected.id}/anh`, form);
              setFile(null);
              reload();
            }}
          >
            Lưu ảnh ngày này
          </ActionButton>
        </Card>
      )}
      <Card title="Xem theo ngày">
        <DateInput label="Ngày muốn xem" value={viewDay} onChange={(event) => { setViewDay(event.target.value); setSingle(null); }} />
        {viewDay && (
          <Status state={dayBoard}>
            {(data) =>
              data ? (
                data.diem.length === 0 ? (
                  <EmptyState title="Ngày này chưa có điểm trên mặt bằng đang chọn" hint="Bỏ mã phiên bản để xem mọi điểm, hoặc ghim điểm trước." />
                ) : (
                  <ul className="ui-ds-gon">
                    {data.diem.map((point) => (
                      <li key={point.id}>
                        <span>
                          {point.ten}: {point.anh ? 'có ảnh' : 'chưa chụp'}
                          {point.anh?.canhBaoTyLe ? ' (tỷ lệ lệch)' : ''}
                        </span>
                        {point.anh && (
                          <Button
                            variant="phu"
                            small
                            aria-label={`Xem ảnh ${point.ten}`}
                            onClick={() => {
                              setPair(null);
                              setSingle({ id: point.anh!.id, label: `${point.ten} · ${dayText(point.anh!.ngay)}` });
                            }}
                          >
                            Xem
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )
              ) : null
            }
          </Status>
        )}
      </Card>
      <Card title="So hai ngày">
        {!selected && <p className="ui-chu-phu">Hãy chọn một điểm đã ghim.</p>}
        {selected && selected.anh.length < 2 && <p className="ui-chu-phu">Cần ít nhất hai ngày đã chụp tại điểm này để so trước và sau.</p>}
        {selected && selected.anh.length >= 2 && (
          <div className="ui-luoi-o">
            <SelectInput label="Ngày trước" value={leftDay} onChange={(event) => { setLeftDay(event.target.value); setPair(null); }}>
              <option value="">—</option>
              {selected.anh.map((shot) => (
                <option key={shot.id} value={dayText(shot.ngay)}>
                  {dayText(shot.ngay)}
                  {shot.canhBaoTyLe ? ' (tỷ lệ lệch)' : ''}
                </option>
              ))}
            </SelectInput>
            <SelectInput label="Ngày sau" value={rightDay} onChange={(event) => { setRightDay(event.target.value); setPair(null); }}>
              <option value="">—</option>
              {selected.anh.map((shot) => (
                <option key={shot.id} value={dayText(shot.ngay)}>
                  {dayText(shot.ngay)}
                </option>
              ))}
            </SelectInput>
          </div>
        )}
        {selected && selected.anh.length >= 2 && (
          <ActionButton
            action={async () => {
              if (!leftDay || !rightDay) throw new Error('Hãy chọn hai ngày.');
              if (leftDay === rightDay) throw new Error('Hai ngày so sánh phải khác nhau.');
              const result = await api.get<Compare>(`/diem-chup-360/${selected.id}/so?ngayTrai=${leftDay}&ngayPhai=${rightDay}`);
              setSingle(null);
              setPair(result);
            }}
          >
            Mở so hai ngày
          </ActionButton>
        )}
        {pair && (
          <>
            <p className="ui-chu-phu">So điểm {pair.diem.ten}.</p>
            {!pair.trai && <Notice passive>Ngày trước chưa có ảnh tại điểm này.</Notice>}
            {!pair.phai && <Notice passive>Ngày sau chưa có ảnh tại điểm này.</Notice>}
          </>
        )}
        {openViewers && (
          <Suspense fallback={<p>Đang tải bộ xem…</p>}>
            <div className="ui-luoi-o">
              {pair?.trai && <Photo360View photoId={pair.trai.id} label={`Ngày trước ${dayText(pair.trai.ngay)}`} />}
              {pair?.phai && <Photo360View photoId={pair.phai.id} label={`Ngày sau ${dayText(pair.phai.ngay)}`} />}
              {single && <Photo360View photoId={single.id} label={single.label} />}
            </div>
          </Suspense>
        )}
      </Card>
    </>
  );
}
