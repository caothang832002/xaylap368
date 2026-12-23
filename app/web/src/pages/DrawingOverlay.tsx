// SX-8 (docs/73): so sánh chồng lớp hai phiên bản PDF (tô chỗ khác do máy chủ trả) và ghi chú, đánh dấu trên bản vẽ.
// Không tự tìm chỗ khác, không sửa tệp gốc. Dùng bộ thành phần chung.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import { Button, Card, DataTable, Dialog, Notice, SelectInput, TextArea, TextInput, type Column } from '../components/ui';
import { type FileFlags, viewPath } from '../dossier/drawing-catalog';
import {
  boxFromCorners, DIFF_LABELS, MARKUP_COLOR_CLASS, MARKUP_COLOR_LABELS, MARKUP_KIND_LABELS, markTooSmall, overlayPair, pageNumber, percentBox,
  type OverlayRevision,
} from '../dossier/drawing-compare';
import { pinBasisPoints } from '../dossier/drawing-pins';
import { FileViewer } from './DrawingCatalog';
import { PdfPageCanvas } from './PdfPageCanvas';

interface DiffRegion {
  loai: string;
  chu: string;
  xPhanVan: number;
  yPhanVan: number;
  rongPhanVan: number;
  caoPhanVan: number;
  tuXPhanVan: number | null;
  tuYPhanVan: number | null;
}

interface CompareResult {
  phienA: { id: string; kyHieu: string; tepId?: string; tenTep: string };
  phienB: { id: string; kyHieu: string; tepId?: string; tenTep: string };
  coLopChu: boolean;
  ghiChu: string;
  tomTat: { them: number; mat: number; doi: number };
  trang: { soTrang: number; rong: number; cao: number; vung: DiffRegion[] }[];
}

interface Mark {
  id: string;
  loai: string;
  mau: string;
  trang: number;
  xPhanVan: number;
  yPhanVan: number;
  rongPhanVan: number;
  caoPhanVan: number;
  x2PhanVan: number | null;
  y2PhanVan: number | null;
  noiDung: string | null;
  nguoiTao: string | null;
  xoaDuoc: boolean;
}

type MarkTool = 'GHI_CHU' | 'KHUNG' | 'TO' | 'MUI_TEN';
type Spot = { xPhanVan: number; yPhanVan: number };

const REGION_CLASS: Record<string, string> = { THEM: 'ui-ban-ve-vung-them', MAT: 'ui-ban-ve-vung-mat', DOI: 'ui-ban-ve-vung-doi' };

export function DrawingOverlayCompare({ drawingId, revisions }: { drawingId: string; revisions: OverlayRevision[] }) {
  const pair = overlayPair(revisions);
  const choices = revisions.filter((row) => row.trangThai !== 'HUY');
  const [left, setLeft] = useState(pair?.[0] ?? '');
  const [right, setRight] = useState(pair?.[1] ?? '');
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  // GY-0033: hình nền là trang của bản mới (thấy chỗ thêm) hoặc bản cũ (thấy chữ đã mất).
  const [under, setUnder] = useState<'moi' | 'cu'>('moi');
  const [result, setResult] = useState<CompareResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  if (!pair) return null;
  const run = async () => {
    if (!left || !right || left === right) {
      setResult(null);
      setError('Hãy chọn hai phiên bản khác nhau.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<CompareResult>(`/ban-ve/${drawingId}/so-sanh-pdf?phienA=${left}&phienB=${right}`);
      setResult(data);
      setPage(0);
    } catch (e: unknown) {
      setResult(null);
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  };
  const sheet = result?.trang[page];
  const shownRev = result ? (under === 'moi' ? result.phienB : result.phienA) : null;
  // Có hình nền thì mỗi bên chỉ tô chỗ của bên đó: chữ mới không đè lên chữ cũ ở cùng vị trí.
  const regionShown = (kind: string) => !shownRev?.tepId || (kind === 'MAT') === (under === 'cu');
  return (
    <details className="ui-the ui-gap-mo" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>So sánh chồng lớp (tô chỗ khác)</summary>
      {open && (
        <>
          <p className="ui-chu-phu ui-chu-nho">Chồng hai phiên bản theo lớp chữ và tô chỗ thêm, mất hoặc dời. Tệp PDF gốc không bị sửa. Nét vẽ không có chữ thì không tô được.</p>
          <div className="ui-luoi-o">
            <SelectInput label="Phiên bản cũ" value={left} onChange={(event) => { setLeft(event.target.value); setResult(null); }}>
              {choices.map((row) => <option key={row.id} value={row.id}>{`Phiên bản ${row.kyHieu}`}</option>)}
            </SelectInput>
            <SelectInput label="Phiên bản mới" value={right} onChange={(event) => { setRight(event.target.value); setResult(null); }}>
              {choices.map((row) => <option key={row.id} value={row.id}>{`Phiên bản ${row.kyHieu}`}</option>)}
            </SelectInput>
          </div>
          <Button variant="chinh" disabled={loading} onClick={() => void run()}>{loading ? 'Đang tô chỗ khác…' : 'Tô chỗ khác'}</Button>
          {error && <Notice tone="loi">{error}</Notice>}
          {result && (
            <>
              <Notice passive tone={result.coLopChu ? undefined : 'cho'}>{result.ghiChu}</Notice>
              <p className="ui-chu-phu ui-chu-nho">{`Tệp cũ: ${result.phienA.tenTep} (${result.phienA.kyHieu}). Tệp mới: ${result.phienB.tenTep} (${result.phienB.kyHieu}).`}</p>
              <ul className="ui-ds-gon" aria-label="Chú giải chỗ khác">
                <li><span className="ui-ban-ve-mau ui-ban-ve-vung-them" /> Thêm</li>
                <li><span className="ui-ban-ve-mau ui-ban-ve-vung-mat" /> Mất</li>
                <li><span className="ui-ban-ve-mau ui-ban-ve-vung-doi" /> Dời chỗ</li>
              </ul>
              {result.trang.length > 1 && (
                <div className="ui-thanh">
                  {result.trang.map((row, index) => (
                    <Button key={row.soTrang} small variant={index === page ? 'chinh' : 'phu'} aria-pressed={index === page} onClick={() => setPage(index)}>{`Trang ${row.soTrang}`}</Button>
                  ))}
                </div>
              )}
              {sheet && (
                <>
                  <div className="ui-thanh" role="group" aria-label="Hình nền">
                    <Button small variant={under === 'moi' ? 'chinh' : 'phu'} aria-pressed={under === 'moi'} onClick={() => setUnder('moi')}>{`Bản mới (${result.phienB.kyHieu}): chỗ thêm, dời`}</Button>
                    <Button small variant={under === 'cu' ? 'chinh' : 'phu'} aria-pressed={under === 'cu'} onClick={() => setUnder('cu')}>{`Bản cũ (${result.phienA.kyHieu}): chỗ đã mất`}</Button>
                  </div>
                  <div className="ui-ban-ve-trang" style={{ aspectRatio: `${Math.max(sheet.rong, 1)} / ${Math.max(sheet.cao, 1)}` }} aria-label={`Trang so sánh ${sheet.soTrang}`}>
                    {shownRev?.tepId && <PdfPageCanvas path={viewPath(shownRev.id, shownRev.tepId)} page={sheet.soTrang} label={`Hình bản vẽ phiên bản ${shownRev.kyHieu}, trang ${sheet.soTrang}`} />}
                    {sheet.vung.filter((region) => regionShown(region.loai)).map((region, index) => (
                      <div
                        key={`${region.loai}-${region.xPhanVan}-${region.yPhanVan}-${index}`}
                        className={`ui-ban-ve-vung ${REGION_CLASS[region.loai] ?? ''}`}
                        style={percentBox(region.xPhanVan, region.yPhanVan, region.rongPhanVan, region.caoPhanVan)}
                        role="img"
                        aria-label={`${DIFF_LABELS[region.loai] ?? region.loai}: ${region.chu}`}
                      />
                    ))}
                  </div>
                  <ul className="ui-ds-gon" aria-label="Chỗ khác trên trang">
                    {sheet.vung.map((region, index) => (
                      <li key={`${region.chu}-${index}`}>
                        {`${DIFF_LABELS[region.loai] ?? region.loai}: ${region.chu}`}
                        {region.loai === 'DOI' && region.tuXPhanVan !== null && region.tuYPhanVan !== null ? ` (từ ${region.tuXPhanVan / 100}% ngang, ${region.tuYPhanVan / 100}% dọc)` : ''}
                      </li>
                    ))}
                    {sheet.vung.length === 0 && <li>Trang này không có chỗ chữ khác.</li>}
                  </ul>
                </>
              )}
            </>
          )}
        </>
      )}
    </details>
  );
}

export function DrawingMarkup({ revisionId, label, canMark }: { revisionId: string; label: string; canMark: boolean }) {
  const [open, setOpen] = useState(false);
  if (!open) return <Button variant="phu" onClick={() => setOpen(true)}>{`Ghi chú và đánh dấu trên phiên bản ${label}`}</Button>;
  return <MarkupBoard revisionId={revisionId} label={label} canMark={canMark} onClose={() => setOpen(false)} />;
}

function MarkupBoard({ revisionId, label, canMark, onClose }: { revisionId: string; label: string; canMark: boolean; onClose: () => void }) {
  const marks = useLoad(() => api.get<Mark[]>(`/ban-ve/phien-ban/${revisionId}/danh-dau`), [revisionId]);
  const files = useLoad(() => api.get<FileFlags>(`/ban-ve/phien-ban/${revisionId}/tep`), [revisionId]);
  const [tool, setTool] = useState<MarkTool>('GHI_CHU');
  const [color, setColor] = useState('VANG');
  const [pageText, setPageText] = useState('1');
  const [anchor, setAnchor] = useState<Spot | null>(null);
  const [draft, setDraft] = useState<Spot | null>(null);
  const [note, setNote] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const page = pageNumber(pageText);
  const file = files.data?.tep.find((item) => item.xemTrucTuyen) ?? null;
  const shown = (marks.data ?? []).filter((mark) => mark.trang === page);
  const place = async (spot: Spot) => {
    if (tool === 'GHI_CHU') {
      setDraft(spot);
      setNote('');
      setLocalError(null);
      return;
    }
    if (!anchor) {
      setAnchor(spot);
      setLocalError(null);
      return;
    }
    const box = boxFromCorners(anchor, spot);
    if (markTooSmall(tool, box)) {
      setLocalError(tool === 'MUI_TEN' ? 'Mũi tên quá ngắn.' : 'Khung quá nhỏ. Hãy kéo rộng hơn.');
      setAnchor(null);
      return;
    }
    const body = tool === 'MUI_TEN'
      ? { loai: tool, mau: color, trang: page, xPhanVan: anchor.xPhanVan, yPhanVan: anchor.yPhanVan, x2PhanVan: spot.xPhanVan, y2PhanVan: spot.yPhanVan }
      : { loai: tool, mau: color, trang: page, xPhanVan: box.xPhanVan, yPhanVan: box.yPhanVan, rongPhanVan: box.rongPhanVan, caoPhanVan: box.caoPhanVan };
    try {
      await api.post(`/ban-ve/phien-ban/${revisionId}/danh-dau`, body);
      setAnchor(null);
      setLocalError(null);
      marks.reload();
    } catch (e: unknown) {
      setLocalError(errorText(e));
    }
  };
  const columns: Column<Mark>[] = [
    { key: 'loai', header: 'Loại', render: (mark) => MARKUP_KIND_LABELS[mark.loai] ?? mark.loai },
    { key: 'noi-dung', header: 'Nội dung', wide: true, render: (mark) => mark.noiDung ?? '—' },
    { key: 'trang', header: 'Trang', render: (mark) => String(mark.trang) },
    { key: 'nguoi', header: 'Người tạo', render: (mark) => mark.nguoiTao ?? '—' },
    {
      key: 'xoa',
      header: 'Xóa',
      render: (mark) => (mark.xoaDuoc ? (
        <ActionButton small variant="nguy-hiem" confirm="Xóa đánh dấu này?" action={() => api.delete(`/danh-dau-ban-ve/${mark.id}`)} onDone={() => marks.reload()}>
          {`Xóa ${MARKUP_KIND_LABELS[mark.loai] ?? 'đánh dấu'}: ${(mark.noiDung ?? mark.id).slice(0, 24)}`}
        </ActionButton>
      ) : '—'),
    },
  ];
  const layerLabel = tool === 'GHI_CHU' ? 'Chọn vị trí ghi chú trên bản vẽ' : anchor ? 'Chọn góc còn lại trên bản vẽ' : 'Chọn góc thứ nhất trên bản vẽ';
  return (
    <Card title={`Ghi chú và đánh dấu trên phiên bản ${label}`} actions={<Button variant="chu" onClick={onClose}>Đóng đánh dấu</Button>}>
      <p className="ui-chu-phu">Ghi chú và đánh dấu nằm trên bản vẽ, không ghi vào tệp PDF. Bản đã duyệt vẫn giữ nguyên tệp.</p>
      {!canMark && <Notice passive>Bạn chỉ xem được ghi chú và đánh dấu. Muốn thêm thì cần quyền lập bản vẽ, mở tồn tại hoặc lập đề trình.</Notice>}
      {canMark && (
        <div className="ui-thanh">
          <Button variant={tool === 'GHI_CHU' ? 'chinh' : 'phu'} aria-pressed={tool === 'GHI_CHU'} onClick={() => { setTool('GHI_CHU'); setAnchor(null); }}>Thêm ghi chú</Button>
          <Button variant={tool === 'KHUNG' ? 'chinh' : 'phu'} aria-pressed={tool === 'KHUNG'} onClick={() => { setTool('KHUNG'); setAnchor(null); }}>Vẽ khung</Button>
          <Button variant={tool === 'TO' ? 'chinh' : 'phu'} aria-pressed={tool === 'TO'} onClick={() => { setTool('TO'); setAnchor(null); }}>Tô vùng</Button>
          <Button variant={tool === 'MUI_TEN' ? 'chinh' : 'phu'} aria-pressed={tool === 'MUI_TEN'} onClick={() => { setTool('MUI_TEN'); setAnchor(null); }}>Vẽ mũi tên</Button>
          <SelectInput label="Màu" value={color} onChange={(event) => setColor(event.target.value)}>
            {Object.entries(MARKUP_COLOR_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
          </SelectInput>
          <TextInput label="Trang" value={pageText} onChange={(event) => setPageText(event.target.value.replace(/\D/g, '').slice(0, 3))} />
        </div>
      )}
      {anchor && <p className="ui-chu-phu">Đã chọn góc. Bấm góc còn lại trên bản vẽ.</p>}
      {localError && <Notice tone="loi">{localError}</Notice>}
      <div className="ui-ban-ve-khung-ghim">
        {file ? <FileViewer revisionId={revisionId} fileId={file.id} mime={file.loaiTep} name={file.tenTep} replaced={files.data?.daBiThayThe ?? false} /> : <div className="ui-ban-ve-trang ui-ban-ve-trang-trong" aria-label="Khung trang bản vẽ" />}
        {canMark && (
          <div
            className="ui-ban-ve-lop-ghim"
            role="button"
            tabIndex={0}
            aria-label={layerLabel}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              void place(pinBasisPoints(rect.width, rect.height, event.clientX - rect.left, event.clientY - rect.top));
            }}
          />
        )}
        {shown.map((mark) => <MarkShape key={mark.id} mark={mark} />)}
      </div>
      <Status state={marks}>
        {() => <DataTable caption="Danh sách đánh dấu" columns={columns} rows={marks.data ?? []} rowKey={(mark) => mark.id} empty={{ title: 'Chưa có ghi chú hay đánh dấu.', hint: 'Chọn công cụ rồi bấm lên bản vẽ.' }} />}
      </Status>
      <Dialog
        open={draft !== null}
        title="Ghi chú trên bản vẽ"
        onClose={() => setDraft(null)}
        footer={(
          <ActionButton
            action={async () => {
              if (!draft || !note.trim()) throw new Error('Phải ghi nội dung ghi chú.');
              await api.post(`/ban-ve/phien-ban/${revisionId}/danh-dau`, { loai: 'GHI_CHU', mau: color, trang: page, xPhanVan: draft.xPhanVan, yPhanVan: draft.yPhanVan, noiDung: note.trim() });
              setDraft(null);
              marks.reload();
            }}
          >
            Lưu ghi chú
          </ActionButton>
        )}
      >
        <TextArea label="Nội dung ghi chú" rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
      </Dialog>
    </Card>
  );
}

function MarkShape({ mark }: { mark: Mark }) {
  const color = MARKUP_COLOR_CLASS[mark.mau] ?? 'ui-danh-dau-vang';
  const title = mark.noiDung ?? MARKUP_KIND_LABELS[mark.loai] ?? mark.loai;
  if (mark.loai === 'MUI_TEN' && mark.x2PhanVan !== null && mark.y2PhanVan !== null) {
    return (
      <svg className={`ui-danh-dau-svg ${color}`} viewBox="0 0 10000 10000" preserveAspectRatio="none" aria-label={title}>
        <line x1={mark.xPhanVan} y1={mark.yPhanVan} x2={mark.x2PhanVan} y2={mark.y2PhanVan} />
      </svg>
    );
  }
  if (mark.loai === 'GHI_CHU') {
    return <span className={`ui-danh-dau-chu ${color}`} style={{ left: `${mark.xPhanVan / 100}%`, top: `${mark.yPhanVan / 100}%` }}>{mark.noiDung}</span>;
  }
  return <div className={`ui-danh-dau ${mark.loai === 'TO' ? 'ui-danh-dau-to' : 'ui-danh-dau-khung'} ${color}`} style={percentBox(mark.xPhanVan, mark.yPhanVan, mark.rongPhanVan, mark.caoPhanVan)} aria-label={title} />;
}
