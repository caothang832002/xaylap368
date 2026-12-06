// M31-6 (docs/64 mục 3.2, 4.2, 6.1; kiểm thử M31 số 15; PL-55, PL-77 — CANH_BAO, CHUA-DOI-CHIEU): thẻ Phiếu kiểm tra của trang Chất lượng.
// - Danh sách phiếu chất lượng (lọc hạng mục, kết quả chung, ngày); điện thoại hiện thẻ gọn.
// - Lập phiếu trên điện thoại: chọn mục kế hoạch (hoặc mẫu phiếu nhóm CHAT_LUONG), vị trí/đợt, lý trình, khối lượng được kiểm, từng mục
//   một thẻ (Đạt / Không đạt / Không áp dụng, chụp ảnh), thiết bị đo (quét tem QR bằng BarcodeDetector, không có thì gõ mã), kết quả chung
//   do người kiểm tra chọn (máy gợi ý). Lưu vào hàng đợi trong máy (quality/queue.ts — cùng cách của nhật ký), có sóng tự gửi.
// - Chi tiết phiếu: cảnh báo máy chủ ghi vào phiếu (PL-77 điểm dừng, điểm chứng kiến, PL-55 thiết bị đo), kết quả từng mục; phiếu kết quả
//   chung Không đạt chưa có NCR thì có nút "Mở NCR" điền sẵn (không tự mở — cấu hình chatLuong.tuMoNcrKhiKhongDat do máy chủ xử lý).
// - Giao diện không tự quyết: máy chủ kiểm lại mọi thứ khi gửi; phiếu bị từ chối giữ trong máy có lý do, gửi lại hoặc bỏ.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { errorText, Status, useLoad } from '../components/common';
import {
  Breadcrumb, Button, Card, CheckInput, DataTable, DateInput, Dialog, EmptyState, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column,
} from '../components/ui';
import { cachedGet } from '../diary/cache';
import { startAutoSync } from '../diary/queue';
import { CaptureButtons, resolveSource } from '../evidence/EvidencePhotos';
import { captureMeta, isOffline } from '../evidence/photo';
import { formatDate } from '../format';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { vnToday } from '../safety/model';
import {
  decimalInput, defaultFixDate, INSPECTION_STATUS_LABELS, inspectionProblems, ncrOpenBody, newQualitySyncKey, OUTCOME_CHOICES, OUTCOME_LABELS, RESULT_CHOICES, SEVERITY_CHOICES,
  suggestedOutcome, toolCodeFromScan, type ChecklistTemplate, type InspectionDetail, type InspectionHeader, type ItemResult, type MeasuringTool, type NcrPrefill, type Outcome,
} from '../quality/field-model';
import { flattenTree, quantityText, type DossierTree, type Plan, type PlanItem, type PlanSummary, type Template, type TreeNodeRow } from '../quality/model';
import { qualityQueue, type QualityQueue, type QualityQueuedPhoto, type QualityQueueItem } from '../quality/queue';

type Can = (permission: string) => boolean;
const TEST_KINDS = new Set(['THI_NGHIEM_VAT_LIEU', 'THI_NGHIEM_HIEN_TRUONG']);

export function useOnline(): boolean {
  const [online, setOnline] = useState(!isOffline());
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

function useQualityQueue(queue: QualityQueue, ownerId: string | undefined, projectId: string, onSent: () => void): QualityQueueItem[] {
  const read = () => (ownerId ? queue.list(ownerId, projectId) : []);
  const [items, setItems] = useState<QualityQueueItem[]>(read);
  useEffect(() => {
    setItems(read());
    return queue.subscribe(() => setItems(read()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, ownerId, projectId]);
  useEffect(() => (ownerId ? startAutoSync(queue, ownerId, (out) => { if (out.some((o) => o.ketQua === 'DA_GUI')) onSent(); }) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queue, ownerId]);
  return items;
}

/** Danh mục dùng khi lập phiếu, giữ bản trong máy để lập được khi mất mạng (cachedGet). */
export interface QualityCatalog {
  nodes: TreeNodeRow[];
  items: PlanItem[];
  templates: ChecklistTemplate[];
  planTemplates: Template[];
}

const optional = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

export async function loadCatalog(projectId: string): Promise<QualityCatalog> {
  const [tree, plans, templates, planTemplates] = await Promise.all([
    optional(cachedGet<DossierTree>(`/du-an/${projectId}/chat-luong/ho-so`)),
    optional(cachedGet<PlanSummary[]>(`/du-an/${projectId}/chat-luong/ke-hoach`)),
    optional(cachedGet<ChecklistTemplate[]>('/an-toan/mau-kiem-tra')),
    optional(cachedGet<Template[]>('/chat-luong/mau-ke-hoach')),
  ]);
  const details = await Promise.all((plans ?? []).map((p) => optional(cachedGet<Plan>(`/chat-luong/ke-hoach/${p.id}`))));
  return {
    nodes: tree?.hangMuc ?? [],
    items: details.flatMap((d) => d?.cacMuc ?? []),
    templates: (templates ?? []).filter((t) => t.nhom === 'CHAT_LUONG' && t.trangThai === 'HIEU_LUC'),
    planTemplates: planTemplates ?? [],
  };
}

/** Mẫu phiếu theo dòng mẫu kế hoạch của mục (mã mẫu phiếu ghi ở dòng); không có thì null — người lập chọn mẫu. */
export function templateForItem(item: PlanItem | undefined, cat: Pick<QualityCatalog, 'templates' | 'planTemplates'>): ChecklistTemplate | null {
  if (!item?.mau) return null;
  const line = cat.planTemplates.flatMap((t) => t.cacDong).find((l) => l.id === item.mau?.dongMauId);
  if (!line?.maMauPhieu) return null;
  return cat.templates.find((t) => t.ma === line.maMauPhieu) ?? null;
}

const nodeLabel = (nodes: TreeNodeRow[]) => {
  const m = new Map(nodes.map((n) => [n.id, `${n.ma} — ${n.ten}`]));
  return (id: string | null) => (id ? (m.get(id) ?? 'Hạng mục khác') : '—');
};

// ------------------------------------------------------------ Thẻ Phiếu kiểm tra

export function InspectionsTab({ projectId, can, meId, itemId, queue = qualityQueue }: { projectId: string; can: Can; meId: string | undefined; itemId: string | null; queue?: QualityQueue }) {
  const [version, setVersion] = useState(0);
  const items = useQualityQueue(queue, meId, projectId, () => setVersion((v) => v + 1));
  const online = useOnline();
  if (itemId) return <InspectionDetailView projectId={projectId} id={itemId} can={can} meId={meId} />;
  return (
    <>
      {!online && <Notice tone="cho">Đang mất mạng — phiếu kiểm tra lưu trong máy và tự gửi khi có sóng.</Notice>}
      <QualityQueuePanel queue={queue} items={items} ownerId={meId} />
      <InspectionList key={version} projectId={projectId} can={can} meId={meId} queue={queue} onSent={() => setVersion((v) => v + 1)} />
    </>
  );
}

/** Phiếu đang chờ trong máy: trạng thái đồng bộ, lý do bị từ chối, gửi lại hoặc bỏ. */
export function QualityQueuePanel({ queue, items, ownerId }: { queue: QualityQueue; items: QualityQueueItem[]; ownerId: string | undefined }) {
  if (!items.length) return null;
  return (
    <Card title={`Phiếu trong máy (${items.length})`}>
      <ul className="ui-at-danh-sach" aria-label="Phiếu chờ gửi">
        {items.map((item) => (
          <li key={item.khoaDongBo}>
            <span>{item.so ?? 'Phiếu mới'} · {item.noiDung.tenMau}{item.noiDung.viTri ? ` · ${item.noiDung.viTri}` : ''}</span>{' '}
            {item.trangThai === 'LOI' ? (
              <>
                <StatusBadge tone="loi">Không gửi được</StatusBadge>
                <p className="ui-chu-loi">{item.loi}</p>
                <Button small onClick={() => { queue.retry(item.khoaDongBo); if (ownerId) void queue.sync(ownerId); }}>Gửi lại</Button>{' '}
                <Button small variant="nguy-hiem" onClick={() => { if (window.confirm('Bỏ phiếu này khỏi máy?')) void queue.remove(item.khoaDongBo); }}>Bỏ</Button>
              </>
            ) : (
              <StatusBadge tone="cho">Chờ gửi</StatusBadge>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function InspectionList({ projectId, can, meId, queue, onSent }: { projectId: string; can: Can; meId: string | undefined; queue: QualityQueue; onSent: () => void }) {
  const list = useLoad(() => api.get<InspectionHeader[]>(`/du-an/${projectId}/chat-luong/kiem-tra`), [projectId]);
  const catalog = useLoad(() => loadCatalog(projectId), [projectId]);
  const narrow = useNarrow();
  const [filter, setFilter] = useState({ hangMucId: '', ketQua: '', tuNgay: '', denNgay: '' });
  const [creating, setCreating] = useState(false);
  const [flash, setFlash] = useState<{ text: string; link?: string } | null>(null);
  const nodes = catalog.data?.nodes ?? [];
  const nodeName = useMemo(() => nodeLabel(nodes), [nodes]);
  const detailHref = (id: string) => href(`du-an/${projectId}/chat-luong/kiem-tra/${id}`);

  const saved = async () => {
    setCreating(false);
    if (isOffline() || !meId) return setFlash({ text: 'Phiếu đã lưu trong máy, sẽ tự gửi khi có sóng.' });
    setFlash({ text: 'Phiếu đã lưu, đang gửi…' });
    const out = await queue.sync(meId);
    const sent = out.filter((o) => o.ketQua === 'DA_GUI');
    const last = sent[sent.length - 1];
    if (last && last.ketQua === 'DA_GUI') {
      const fail = last.ketQuaChung === 'KHONG_DAT';
      setFlash({
        text: `Đã gửi phiếu ${last.so ?? ''}.${fail ? ' Kết quả chung không đạt — mở NCR ở chi tiết phiếu nếu cần.' : ''}`,
        link: fail && last.maMayChu ? detailHref(last.maMayChu) : undefined,
      });
      onSent();
    } else if (out.some((o) => o.ketQua === 'CHO_MANG')) setFlash({ text: 'Chưa gửi được (mất mạng); phiếu nằm trong máy và tự gửi khi có sóng.' });
    else setFlash(null);
  };

  return (
    <>
      {flash && <Notice tone="dat" onClose={() => setFlash(null)}>{flash.text}{flash.link && <> <a href={flash.link}>Xem phiếu</a></>}</Notice>}
      {can('CHAT_LUONG_LAP') && !creating && (
        <div className="ui-thanh">
          <Button className="ui-at-nut-lon" onClick={() => setCreating(true)}>Lập phiếu kiểm tra</Button>
        </div>
      )}
      {creating && meId && (
        <Status state={catalog}>
          {(cat) => <InspectionForm projectId={projectId} ownerId={meId} queue={queue} catalog={cat} onSaved={() => void saved()} onCancel={() => setCreating(false)} />}
        </Status>
      )}
      <Status state={list}>
        {(rows) => {
          const shown = rows.filter((r) =>
            (!filter.hangMucId || r.hangMucId === filter.hangMucId)
            && (!filter.ketQua || (filter.ketQua === 'CHUA_GUI' ? r.trangThai !== 'DA_GUI' : r.ketQuaChung === filter.ketQua))
            && (!filter.tuNgay || vnToday(new Date(r.ngayGio)) >= filter.tuNgay)
            && (!filter.denNgay || vnToday(new Date(r.ngayGio)) <= filter.denNgay));
          const columns: Column<InspectionHeader>[] = [
            { key: 'so', header: 'Số phiếu', render: (r) => <a href={detailHref(r.id)}>{r.so}</a> },
            { key: 'ngay', header: 'Ngày', render: (r) => formatDate(vnToday(new Date(r.ngayGio))) },
            { key: 'hangMuc', header: 'Hạng mục', wide: true, render: (r) => nodeName(r.hangMucId) },
            { key: 'viTri', header: 'Vị trí / đợt', render: (r) => r.viTri ?? '—' },
            { key: 'kl', header: 'Khối lượng được kiểm', numeric: true, render: (r) => (r.khoiLuongKiemTra ? `${quantityText(r.khoiLuongKiemTra)}${r.donViKhoiLuong ? ` ${r.donViKhoiLuong}` : ''}` : '—') },
            { key: 'ketQua', header: 'Kết quả chung', render: (r) => <OutcomeBadge r={r} /> },
            { key: 'canhBao', header: 'Cảnh báo', numeric: true, render: (r) => r.canhBao.length || '—' },
          ];
          return (
            <>
              <div className="ui-luoi-o">
                <SelectInput label="Lọc hạng mục" value={filter.hangMucId} onChange={(e) => setFilter({ ...filter, hangMucId: e.target.value })}>
                  <option value="">Tất cả</option>
                  {flattenTree(nodes).map((l) => <option key={l.node.id} value={l.node.id}>{'· '.repeat(l.depth)}{l.node.ma} — {l.node.ten}</option>)}
                </SelectInput>
                <SelectInput label="Lọc kết quả" value={filter.ketQua} onChange={(e) => setFilter({ ...filter, ketQua: e.target.value })}>
                  <option value="">Tất cả</option>
                  {OUTCOME_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  <option value="CHUA_GUI">Chưa gửi</option>
                </SelectInput>
                <DateInput label="Từ ngày" value={filter.tuNgay} onChange={(e) => setFilter({ ...filter, tuNgay: e.target.value })} />
                <DateInput label="Đến ngày" value={filter.denNgay} onChange={(e) => setFilter({ ...filter, denNgay: e.target.value })} />
              </div>
              {!shown.length ? (
                <EmptyState title={rows.length ? 'Không có phiếu khớp bộ lọc' : 'Chưa có phiếu kiểm tra chất lượng'} hint={can('CHAT_LUONG_LAP') && !rows.length ? 'Bấm "Lập phiếu kiểm tra" để lập phiếu đầu tiên.' : undefined} />
              ) : narrow ? (
                <div className="ui-ds-the">
                  {shown.map((r) => (
                    <article key={r.id} className={['ui-the', r.ketQuaChung === 'KHONG_DAT' ? 'ui-the-loi' : ''].filter(Boolean).join(' ')} aria-label={`Phiếu ${r.so}`}>
                      <p><a href={detailHref(r.id)}><strong>{r.so}</strong></a> · {formatDate(vnToday(new Date(r.ngayGio)))}</p>
                      <p className="ui-chu-nho">{nodeName(r.hangMucId)}{r.viTri ? ` · ${r.viTri}` : ''}</p>
                      <p><OutcomeBadge r={r} />{r.canhBao.length ? <> <StatusBadge tone="cho">{r.canhBao.length} cảnh báo</StatusBadge></> : null}</p>
                    </article>
                  ))}
                </div>
              ) : (
                <DataTable caption="Phiếu kiểm tra chất lượng" columns={columns} rows={shown} rowKey={(r) => r.id} rowTone={(r) => (r.ketQuaChung === 'KHONG_DAT' ? 'loi' : r.canhBao.length ? 'cho' : undefined)} />
              )}
            </>
          );
        }}
      </Status>
    </>
  );
}

function OutcomeBadge({ r }: { r: Pick<InspectionHeader, 'trangThai' | 'ketQuaChung'> }) {
  if (r.trangThai !== 'DA_GUI' || !r.ketQuaChung) return <StatusBadge tone="nhap">{INSPECTION_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge>;
  return <StatusBadge status={r.ketQuaChung}>{OUTCOME_LABELS[r.ketQuaChung] ?? r.ketQuaChung}</StatusBadge>;
}

// ------------------------------------------------------------ Lập phiếu

interface PickedPhoto { file: File; source: Parameters<typeof resolveSource>[1] }

export function InspectionForm({ projectId, ownerId, queue, catalog, onSaved, onCancel }: {
  projectId: string; ownerId: string; queue: QualityQueue; catalog: QualityCatalog; onSaved: () => void; onCancel: () => void;
}) {
  const planItems = catalog.items.filter((i) => !TEST_KINDS.has(i.loai));
  const [itemId, setItemId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [head, setHead] = useState({ hangMucId: '', viTri: '', lyTrinh: '', khoiLuong: '', donVi: '', moiTvgs: false, ghiChu: '' });
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Record<string, ItemResult | undefined>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Record<string, PickedPhoto[]>>({});
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [tools, setTools] = useState<MeasuringTool[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const template = catalog.templates.find((t) => t.id === templateId) ?? null;
  const setH = (patch: Partial<typeof head>) => setHead((h) => ({ ...h, ...patch }));

  const pickItem = (id: string) => {
    setItemId(id);
    const item = planItems.find((i) => i.id === id);
    const tpl = templateForItem(item, catalog);
    if (tpl) choose(tpl.id);
    if (item) setH({ hangMucId: item.hangMucId ?? '', donVi: head.donVi || item.donVi || '' });
  };
  const choose = (id: string) => {
    setTemplateId(id);
    setIndex(0);
    setResults({});
    setNotes({});
    setPhotos({});
    setOutcome(null);
  };

  const save = async () => {
    if (!template) return setError('Chọn mẫu phiếu kiểm tra chất lượng.');
    const counts = Object.fromEntries(Object.entries(photos).map(([k, v]) => [k, v.length]));
    const problems = inspectionProblems(template.cacMuc, results, counts, outcome);
    const qty = decimalInput(head.khoiLuong);
    if (qty !== null && !/^\d{1,15}(\.\d{1,4})?$/.test(qty)) problems.push('Khối lượng được kiểm phải là số không âm, tối đa 4 chữ số lẻ.');
    if (problems.length) return setError(problems.join(' '));
    setBusy(true);
    try {
      const anh: QualityQueuedPhoto[] = [];
      for (const [mucId, list] of Object.entries(photos)) {
        if (results[mucId] !== 'KHONG_DAT') continue;
        for (const p of list) anh.push(await queue.keepPhoto(p.file, p.file.name || 'anh.jpg', mucId, await captureMeta(p.file, resolveSource(p.file, p.source), null)));
      }
      queue.add({
        khoaDongBo: newQualitySyncKey(), nguoiLapId: ownerId, duAnId: projectId, trangThai: 'CHO_GUI', maMayChu: null, so: null, anh, daGui: false, loi: null, capNhatLuc: '',
        noiDung: {
          mauId: template.id, tenMau: template.ten, mucKeHoachId: itemId || null, hangMucId: head.hangMucId || null, viTri: head.viTri.trim() || null, lyTrinh: head.lyTrinh.trim() || null,
          khoiLuongKiemTra: qty, donViKhoiLuong: head.donVi.trim() || null, thietBiDoIds: tools.map((t) => t.id), moiTvgs: head.moiTvgs, ghiChu: head.ghiChu.trim() || null,
          ngayGio: new Date().toISOString(), ketQuaChung: outcome as Outcome,
          ketQua: template.cacMuc.map((i) => ({ mucId: i.id, ketQua: results[i.id] ?? null, ghiChu: notes[i.id]?.trim() || null })),
        },
      });
      setError(null);
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const item = template?.cacMuc[index];
  const suggestion = suggestedOutcome(results);
  return (
    <Card title="Lập phiếu kiểm tra chất lượng" actions={<Button variant="phu" onClick={onCancel}>Đóng</Button>}>
      <div className="ui-at-form">
        <SelectInput label="Mục kế hoạch" value={itemId} onChange={(e) => pickItem(e.target.value)}>
          <option value="">— Không theo mục kế hoạch —</option>
          {planItems.map((i) => <option key={i.id} value={i.id}>{i.noiDung}</option>)}
        </SelectInput>
        <SelectInput label="Mẫu phiếu" value={templateId} onChange={(e) => choose(e.target.value)}>
          <option value="">— Chọn mẫu —</option>
          {catalog.templates.map((t) => <option key={t.id} value={t.id}>{t.ma} — {t.ten}</option>)}
        </SelectInput>
        {!catalog.templates.length && <Notice tone="cho">Chưa có mẫu phiếu nhóm chất lượng đang hiệu lực. Người có quyền lập mẫu ở Quản trị.</Notice>}
        <div className="ui-luoi-o">
          <SelectInput label="Hạng mục" value={head.hangMucId} onChange={(e) => setH({ hangMucId: e.target.value })}>
            <option value="">— Chưa gắn —</option>
            {flattenTree(catalog.nodes).map((l) => <option key={l.node.id} value={l.node.id}>{'· '.repeat(l.depth)}{l.node.ma} — {l.node.ten}</option>)}
          </SelectInput>
          <TextInput label="Vị trí / đợt" placeholder="ví dụ: trụ T3 — đợt 2" value={head.viTri} onChange={(e) => setH({ viTri: e.target.value })} />
          <TextInput label="Lý trình" placeholder="ví dụ: Km12+300 – Km12+450" value={head.lyTrinh} onChange={(e) => setH({ lyTrinh: e.target.value })} />
          <TextInput label="Khối lượng được kiểm" inputMode="decimal" value={head.khoiLuong} onChange={(e) => setH({ khoiLuong: e.target.value })} />
          <TextInput label="Đơn vị khối lượng" value={head.donVi} onChange={(e) => setH({ donVi: e.target.value })} />
        </div>
        <CheckInput checked={head.moiTvgs} onChange={(e) => setH({ moiTvgs: e.target.checked })}>Có mời tư vấn giám sát</CheckInput>
        <ToolPicker projectId={projectId} tools={tools} onChange={setTools} />
        {template && item ? (
          <>
            <Card title={`Mục ${index + 1}/${template.cacMuc.length}`}>
              {item.nhomCon ? <p className="ui-chu-phu">{item.nhomCon}</p> : null}
              <p>{item.noiDung}</p>
              <div className="ui-at-luoi-nut" role="group" aria-label="Kết quả mục">
                {RESULT_CHOICES.map(([value, label]) => (
                  <Button key={value} className="ui-at-nut-lon" variant={results[item.id] === value ? 'chinh' : 'phu'} aria-pressed={results[item.id] === value} onClick={() => setResults({ ...results, [item.id]: value })}>{label}</Button>
                ))}
              </div>
              {results[item.id] === 'KHONG_DAT' ? (
                <>
                  <CaptureButtons onPicked={(files, source) => setPhotos({ ...photos, [item.id]: [...(photos[item.id] ?? []), ...files.map((file) => ({ file, source }))] })} />
                  <p>{(photos[item.id] ?? []).length} ảnh{item.batBuocAnh ? ' (bắt buộc)' : ''}</p>
                </>
              ) : null}
              <TextInput label="Ghi chú mục" value={notes[item.id] ?? ''} onChange={(e) => setNotes({ ...notes, [item.id]: e.target.value })} />
              <div className="ui-thanh">
                <Button variant="phu" disabled={index === 0} onClick={() => setIndex(index - 1)}>Mục trước</Button>
                <Button variant="phu" disabled={index >= template.cacMuc.length - 1} onClick={() => setIndex(index + 1)}>Mục sau</Button>
              </div>
            </Card>
            <fieldset className="ui-nhom-o">
              <legend>Kết quả chung</legend>
              <p className="ui-chu-phu">Máy gợi ý: {OUTCOME_LABELS[suggestion]} (có mục không đạt thì gợi ý không đạt). Người kiểm tra chọn.</p>
              <div className="ui-at-luoi-nut" role="group" aria-label="Chọn kết quả chung">
                {OUTCOME_CHOICES.map(([value, label]) => (
                  <Button key={value} className="ui-at-nut-lon" variant={outcome === value ? 'chinh' : 'phu'} aria-pressed={outcome === value} onClick={() => setOutcome(value)}>{label}</Button>
                ))}
              </div>
              {outcome === 'KHONG_DAT' && <p className="ui-chu-phu">Không đạt: sau khi gửi, mở NCR ở chi tiết phiếu nếu cần (phần mềm không tự mở NCR, trừ khi công ty bật cấu hình).</p>}
            </fieldset>
            <TextArea label="Ghi chú phiếu" value={head.ghiChu} onChange={(e) => setH({ ghiChu: e.target.value })} />
            {error && <Notice tone="loi">{error}</Notice>}
            <Button className="ui-at-nut-lon" onClick={() => void save()} disabled={busy}>Lưu và gửi phiếu</Button>
          </>
        ) : error ? <Notice tone="loi">{error}</Notice> : null}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------ Thiết bị đo

interface ToolRow { id: string; ma: string; maQr: string | null; tenLoai?: string; hieuChuan?: { chuaDuDieuKienDo: boolean; nhan: string } }
interface DetectorLike { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> }
type DetectorCtor = new (options: { formats: string[] }) => DetectorLike;
function detectorCtor(): DetectorCtor | null {
  const ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  return typeof ctor === 'function' ? ctor : null;
}

/** Chọn thiết bị đo đã dùng: quét tem QR bằng máy ảnh (BarcodeDetector của trình duyệt) hoặc gõ mã in trên tem. Tra cần mạng. */
export function ToolPicker({ projectId, tools, onChange }: { projectId: string; tools: MeasuringTool[]; onChange: (tools: MeasuringTool[]) => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stop = useRef<() => void>(() => undefined);
  useEffect(() => () => stop.current(), []);

  const lookup = async (text: string) => {
    const wanted = toolCodeFromScan(text);
    if (!wanted) return setError('Mã trên tem không đúng dạng.');
    if (isOffline()) return setError('Tra thiết bị đo cần có mạng; lưu phiếu không kèm thiết bị nếu không chờ được.');
    setError(null);
    try {
      const rows = await api.get<ToolRow[]>(`/cong-cu/cai?projectId=${encodeURIComponent(projectId)}&tim=${encodeURIComponent(wanted)}`);
      const hit = rows.find((r) => r.ma.toUpperCase() === wanted || (r.maQr ?? '').toUpperCase() === wanted) ?? (rows.length === 1 ? rows[0] : undefined);
      if (!hit) return setError(`Không tìm thấy thiết bị có mã ${wanted} trong dự án.`);
      if (tools.some((t) => t.id === hit.id)) return setError(`Thiết bị ${hit.ma} đã có trong phiếu.`);
      onChange([...tools, { id: hit.id, ma: hit.ma, ten: hit.tenLoai ?? hit.ma, chuaDuDieuKienDo: Boolean(hit.hieuChuan?.chuaDuDieuKienDo), nhanHieuChuan: hit.hieuChuan?.nhan ?? null }]);
      setCode('');
    } catch (e) {
      setError(errorText(e));
    }
  };

  const startCamera = async () => {
    const Ctor = detectorCtor();
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) return setError('Máy này không đọc được mã QR bằng máy ảnh. Gõ mã in dưới tem.');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const detector = new Ctor({ formats: ['qr_code'] });
      let active = true;
      stop.current = () => {
        active = false;
        stream.getTracks().forEach((t) => t.stop());
        setScanning(false);
      };
      setScanning(true);
      if (video.current) {
        video.current.srcObject = stream;
        await video.current.play().catch(() => undefined);
      }
      const tick = async () => {
        if (!active || !video.current) return;
        const found = await detector.detect(video.current).catch(() => []);
        if (found[0]?.rawValue) {
          stop.current();
          await lookup(found[0].rawValue);
          return;
        }
        window.setTimeout(() => void tick(), 300);
      };
      void tick();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <fieldset className="ui-nhom-o">
      <legend>Thiết bị đo đã dùng</legend>
      {tools.length ? (
        <ul className="ui-at-danh-sach" aria-label="Thiết bị đo trên phiếu">
          {tools.map((t) => (
            <li key={t.id}>
              <span>{t.ma} — {t.ten}</span>{' '}
              {t.chuaDuDieuKienDo && <StatusBadge tone="cho">Chưa đủ điều kiện đo{t.nhanHieuChuan ? ` (${t.nhanHieuChuan})` : ''}</StatusBadge>}{' '}
              <Button small variant="phu" onClick={() => onChange(tools.filter((x) => x.id !== t.id))}>Bỏ</Button>
            </li>
          ))}
        </ul>
      ) : <p className="ui-chu-phu">Chưa chọn thiết bị đo (không bắt buộc).</p>}
      {tools.some((t) => t.chuaDuDieuKienDo) && <Notice tone="cho">Có thiết bị đo chưa đủ điều kiện (quá hạn hoặc không đạt hiệu chuẩn) — PL-55, chỉ cảnh báo, vẫn lưu được phiếu.</Notice>}
      <div className="ui-thanh">
        <Button variant="phu" onClick={() => void (scanning ? stop.current() : startCamera())}>{scanning ? 'Dừng quét' : 'Quét tem thiết bị đo'}</Button>
      </div>
      <video ref={video} className={scanning ? 'ui-at-video' : 'ui-an'} muted playsInline aria-label="Máy ảnh quét tem thiết bị đo" />
      <TextInput label="Hoặc gõ mã tem thiết bị đo" value={code} onChange={(e) => setCode(e.target.value)} />
      <Button small variant="phu" onClick={() => void lookup(code)}>Thêm thiết bị</Button>
      {error && <Notice tone="loi">{error}</Notice>}
    </fieldset>
  );
}

// ------------------------------------------------------------ Chi tiết phiếu

function InspectionDetailView({ projectId, id, can, meId }: { projectId: string; id: string; can: Can; meId: string | undefined }) {
  const state = useLoad(() => api.get<InspectionDetail>(`/chat-luong/kiem-tra/${id}`), [id]);
  const catalog = useLoad(() => loadCatalog(projectId), [projectId]);
  const [opening, setOpening] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  const nodeName = nodeLabel(catalog.data?.nodes ?? []);
  return (
    <Status state={state}>
      {(d) => (
        <>
          <Breadcrumb items={[{ label: 'Phiếu kiểm tra', href: href(`du-an/${projectId}/chat-luong/kiem-tra`) }, { label: d.so }]} />
          <Card
            title={`Phiếu kiểm tra chất lượng ${d.so}`}
            actions={
              <>
                <OutcomeBadge r={d} />
                {d.goiYMoNcr && d.ncrDienSan && can('CHAT_LUONG_LAP') && meId && <Button onClick={() => setOpening(true)}>Mở NCR</Button>}
              </>
            }
          >
            <p>Mẫu: {d.maMau} — {d.tenMau} · Ngày {formatDate(vnToday(new Date(d.ngayGio)))}</p>
            <p>Hạng mục: {nodeName(d.hangMucId)} · Vị trí / đợt: {d.viTri ?? '—'} · Lý trình: {d.lyTrinh ?? '—'}</p>
            <p>Khối lượng được kiểm: {d.khoiLuongKiemTra ? `${quantityText(d.khoiLuongKiemTra)}${d.donViKhoiLuong ? ` ${d.donViKhoiLuong}` : ''}` : '—'} · Mời tư vấn giám sát: {d.moiTvgs ? 'có' : 'không'} · Thiết bị đo: {d.thietBiDoIds.length}</p>
            {d.trangThai !== 'DA_GUI' && <p className="ui-chu-phu">Máy gợi ý kết quả chung: {OUTCOME_LABELS[d.ketQuaChungGoiY] ?? d.ketQuaChungGoiY}.</p>}
            {d.canhBao.map((w) => <Notice key={w} tone="cho">{w}</Notice>)}
            {d.tonTaiTuMo && <Notice tone="tin" passive>Đã có NCR / tồn tại {d.tonTaiTuMo.so} từ phiếu này{d.tonTaiTuMo.hanSua ? `, hạn sửa ${formatDate(d.tonTaiTuMo.hanSua)}` : ''}.</Notice>}
            {opened && <Notice tone="dat">Đã mở NCR {opened}.</Notice>}
            {d.ghiChu && <p className="ui-chu-phu">{d.ghiChu}</p>}
          </Card>
          <Card title="Kết quả từng mục">
            <DataTable
              caption="Kết quả từng mục của phiếu"
              rows={d.ketQua}
              rowKey={(r) => r.id}
              rowTone={(r) => (r.ketQua === 'KHONG_DAT' ? 'loi' : undefined)}
              columns={[
                { key: 'stt', header: 'Mục', numeric: true, render: (r) => r.thuTu + 1 },
                { key: 'noiDung', header: 'Nội dung', wide: true, render: (r) => <>{r.nhomCon && <span className="ui-chu-nho">{r.nhomCon} · </span>}{r.noiDung}</> },
                { key: 'ketQua', header: 'Kết quả', render: (r) => (r.ketQua ? <StatusBadge status={r.ketQua}>{RESULT_CHOICES.find(([v]) => v === r.ketQua)?.[1] ?? r.ketQua}</StatusBadge> : '—') },
                { key: 'anh', header: 'Ảnh', numeric: true, render: (r) => r.anhIds.length || '—' },
                { key: 'ghiChu', header: 'Ghi chú', render: (r) => r.ghiChu ?? '—' },
              ]}
            />
          </Card>
          {opening && d.ncrDienSan && meId && (
            <NcrOpenDialog projectId={projectId} prefill={d.ncrDienSan} handlerId={meId} onClose={() => setOpening(false)} onDone={(so) => { setOpening(false); setOpened(so); state.reload(); }} />
          )}
        </>
      )}
    </Status>
  );
}

// ------------------------------------------------------------ Mở NCR (dùng chung cho phiếu và thí nghiệm)

export function NcrOpenDialog({ projectId, prefill, handlerId, onClose, onDone }: { projectId: string; prefill: NcrPrefill; handlerId: string; onClose: () => void; onDone: (so: string) => void }) {
  const [f, setF] = useState({
    tieuDe: `${prefill.nguon === 'THI_NGHIEM' ? 'Thí nghiệm không đạt' : 'Không đạt kiểm tra chất lượng'} — ${prefill.nguonSo}`,
    moTa: prefill.moTa ?? '', viTri: prefill.viTri ?? '', mucDo: 'TRUNG_BINH', hanSua: defaultFixDate(vnToday()),
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ so: string }>(`/du-an/${projectId}/chat-luong/ncr`, ncrOpenBody(prefill, f, handlerId));
      onDone(r.so);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title={`Mở NCR từ ${prefill.nguonSo}`}
      onClose={onClose}
      footer={<><Button variant="phu" onClick={onClose}>Hủy</Button><Button disabled={busy} onClick={() => void submit()}>{busy ? 'Đang mở…' : 'Mở NCR'}</Button></>}
    >
      <p className="ui-chu-phu">Điền sẵn hạng mục, vị trí, nguồn {prefill.nguonSo}. Bạn là người chịu trách nhiệm xử lý ban đầu; mỗi phiếu, mẫu thí nghiệm chỉ mở một NCR.</p>
      <div className="ui-luoi-o">
        <TextInput label="Tiêu đề" required value={f.tieuDe} onChange={(e) => set({ tieuDe: e.target.value })} />
        <TextInput label="Vị trí" required value={f.viTri} onChange={(e) => set({ viTri: e.target.value })} />
        <SelectInput label="Mức độ" value={f.mucDo} onChange={(e) => set({ mucDo: e.target.value })}>
          {SEVERITY_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </SelectInput>
        <DateInput label="Hạn sửa" required value={f.hanSua} onChange={(e) => set({ hanSua: e.target.value })} />
      </div>
      <TextArea label="Mô tả" value={f.moTa} onChange={(e) => set({ moTa: e.target.value })} />
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}
