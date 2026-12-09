// docs/70: thả ghim lên bản xem PDF hoặc ảnh, gắn với một tồn tại hoặc phiếu hỏi đáp.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, DataTable, Notice, SelectInput, StatusBadge, type Column } from '../components/ui';
import { PIN_KIND_LABELS, PIN_STATUS_LABELS, pinBasisPoints } from '../dossier/drawing-pins';
import { type FileFlags } from '../dossier/drawing-catalog';
import { FileViewer } from './DrawingCatalog';

interface Pin {
  id: string;
  loai: string;
  trangThai: string;
  tieuDe: string;
  xPhanVan: number;
  yPhanVan: number;
  trang: number;
  nguoiXuLy: string | null;
  soAnh: number;
  tonTaiId: string | null;
  hoiDapId: string | null;
}

interface Option {
  id: string;
  so: string;
  tieuDe: string;
}

export function DrawingPins({ projectId, revisionId, label }: { projectId: string; revisionId: string; label: string }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button variant="phu" onClick={() => setOpen(true)}>{`Ghim trên phiên bản ${label}`}</Button>
    );
  }
  return <DrawingPinBoard projectId={projectId} revisionId={revisionId} label={label} onClose={() => setOpen(false)} />;
}

function DrawingPinBoard({ projectId, revisionId, label, onClose }: { projectId: string; revisionId: string; label: string; onClose: () => void }) {
  const pins = useLoad(() => api.get<Pin[]>(`/ban-ve/phien-ban/${revisionId}/ghim`), [revisionId]);
  const issues = useLoad(() => api.get<Option[]>(`/du-an/${projectId}/ton-tai`).catch(() => []), [projectId]);
  const rfis = useLoad(() => api.get<Option[]>(`/du-an/${projectId}/hoi-dap`).catch(() => []), [projectId]);
  const files = useLoad(() => api.get<FileFlags>(`/ban-ve/phien-ban/${revisionId}/tep`), [revisionId]);
  const [kind, setKind] = useState<'TON_TAI' | 'HOI_DAP'>('TON_TAI');
  const [target, setTarget] = useState('');
  const [filter, setFilter] = useState('');
  const [placing, setPlacing] = useState(false);
  const [spot, setSpot] = useState<{ xPhanVan: number; yPhanVan: number } | null>(null);
  const file = files.data?.tep.find((item) => item.xemTrucTuyen) ?? null;
  const options = kind === 'TON_TAI' ? (issues.data ?? []) : (rfis.data ?? []);
  const shown = (pins.data ?? []).filter((pin) => !filter || pin.trangThai === filter || pin.loai === filter);
  const columns: Column<Pin>[] = [
    { key: 'loai', header: 'Loại', render: (pin) => PIN_KIND_LABELS[pin.loai] ?? pin.loai },
    { key: 'tieuDe', header: 'Nội dung', wide: true, render: (pin) => pin.tieuDe },
    { key: 'trangThai', header: 'Trạng thái', render: (pin) => <StatusBadge tone={pin.trangThai === 'DONG' ? 'dat' : pin.trangThai === 'HUY' ? 'nhap' : 'cho'}>{PIN_STATUS_LABELS[pin.trangThai] ?? pin.trangThai}</StatusBadge> },
    { key: 'viTri', header: 'Vị trí', render: (pin) => `Trang ${pin.trang}, ${pin.xPhanVan / 100}% / ${pin.yPhanVan / 100}%` },
    { key: 'nguoi', header: 'Người xử lý', render: (pin) => pin.nguoiXuLy ?? '—' },
    { key: 'anh', header: 'Ảnh', render: (pin) => String(pin.soAnh) },
  ];
  return (
    <Card title={`Ghim trên phiên bản ${label}`} actions={<Button variant="chu" onClick={onClose}>Đóng ghim</Button>}>
      <p className="ui-chu-phu">Bấm trên bản xem để thả ghim, rồi chọn tồn tại hoặc hỏi đáp. Ảnh đính kèm thêm ở mục tệp của ghim sau khi tạo (đối tượng DrawingPin).</p>
      <div className="ui-thanh">
        <SelectInput label="Lọc ghim" value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="">Tất cả</option>
          <option value="MO">Đang mở</option>
          <option value="DONG">Đã đóng</option>
          <option value="TON_TAI">Tồn tại</option>
          <option value="HOI_DAP">Hỏi đáp</option>
        </SelectInput>
      </div>
      <Status state={pins}>
        {() => (
          <DataTable caption="Danh sách ghim" columns={columns} rows={shown} rowKey={(pin) => pin.id} empty={{ title: 'Chưa có ghim.', hint: 'Mở bản xem và bấm Thả ghim.' }} />
        )}
      </Status>
      {file ? (
        <>
          <Button variant={placing ? 'chinh' : 'phu'} onClick={() => { setPlacing((value) => !value); setSpot(null); }}>
            {placing ? 'Đang thả ghim — bấm lên bản vẽ' : 'Thả ghim'}
          </Button>
          <div className="ui-ban-ve-khung-ghim">
            <FileViewer revisionId={revisionId} fileId={file.id} mime={file.loaiTep} name={file.tenTep} replaced={files.data?.daBiThayThe ?? false} />
            {placing && (
              <div
                className="ui-ban-ve-lop-ghim"
                role="button"
                tabIndex={0}
                aria-label="Chọn vị trí ghim trên bản vẽ"
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  setSpot(pinBasisPoints(rect.width, rect.height, event.clientX - rect.left, event.clientY - rect.top));
                }}
              />
            )}
            {shown.map((pin) => (
              <span key={pin.id} className="ui-ghim-diem" style={{ left: `${pin.xPhanVan / 100}%`, top: `${pin.yPhanVan / 100}%` }} title={pin.tieuDe} />
            ))}
          </div>
        </>
      ) : (
        <Notice passive>Phiên bản này chưa có tệp PDF hoặc ảnh để thả ghim. Vẫn xem được danh sách ghim.</Notice>
      )}
      {spot && (
        <form
          className="ui-luoi-o"
          onSubmit={(event) => {
            event.preventDefault();
          }}
        >
          <p className="ui-chu-phu">Vị trí đã chọn: {spot.xPhanVan / 100}% ngang, {spot.yPhanVan / 100}% dọc.</p>
          <SelectInput label="Gắn với" value={kind} onChange={(event) => { setKind(event.target.value as 'TON_TAI' | 'HOI_DAP'); setTarget(''); }}>
            <option value="TON_TAI">Tồn tại hiện trường</option>
            <option value="HOI_DAP">Hỏi đáp kỹ thuật</option>
          </SelectInput>
          <SelectInput label="Bản ghi" value={target} onChange={(event) => setTarget(event.target.value)}>
            <option value="">— Chọn —</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>{`${option.so} ${option.tieuDe}`}</option>
            ))}
          </SelectInput>
          <ActionButton
            action={async () => {
              if (!target) throw new Error(kind === 'TON_TAI' ? 'Hãy chọn một tồn tại.' : 'Hãy chọn một phiếu hỏi đáp.');
              await api.post(`/ban-ve/phien-ban/${revisionId}/ghim`, {
                loai: kind,
                tonTaiId: kind === 'TON_TAI' ? target : null,
                hoiDapId: kind === 'HOI_DAP' ? target : null,
                xPhanVan: spot.xPhanVan,
                yPhanVan: spot.yPhanVan,
              });
              setSpot(null);
              setPlacing(false);
              pins.reload();
            }}
          >
            Lưu ghim
          </ActionButton>
        </form>
      )}
    </Card>
  );
}
