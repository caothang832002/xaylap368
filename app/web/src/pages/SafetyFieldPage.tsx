// M23-8 (docs/56 mục 4.1, 6.2; kiểm thử M23 số 3): an toàn trên điện thoại — họp đầu ca có ký bằng ngón tay, báo sự cố ba bước,
// phiếu kiểm tra từng mục một thẻ, giấy phép của tổ và đóng giấy phép, quét QR thẻ an toàn.
// - Thiết kế cho màn 390px, vùng bấm ≥ 44px (lớp ui-at-*), bộ thành phần components/ui.
// - Lưu khi mất mạng: họp đầu ca, sự cố, phiếu kiểm tra vào hàng đợi trong máy (safety/queue.ts — cùng cách của nhật ký),
//   có mạng tự gửi; ảnh chữ ký, ảnh sự cố, ảnh mục không đạt gửi kèm. Danh mục (tổ, chủ đề, mẫu) giữ bản trong máy (cachedGet).
// - Giấy phép và quét thẻ cần mạng (xem trạng thái hiện thời trên máy chủ).
// - Giao diện không tự quyết lỗi: máy chủ kiểm lại mọi thứ khi gửi; bản bị từ chối hiện lý do, gửi lại hoặc bỏ.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { api } from '../api';
import { canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, CheckInput, Dialog, EmptyState, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput } from '../components/ui';
import { cachedGet } from '../diary/cache';
import { appendSpoken, VoiceButton } from '../diary/voice';
import { startAutoSync } from '../diary/queue';
import { CaptureButtons, resolveSource } from '../evidence/EvidencePhotos';
import { captureMeta, isOffline } from '../evidence/photo';
import { fileToPhotoSource, PhotoLabelSuggest } from '../ai/PhotoLabelSuggest';
import { href } from '../router';
import { shiftOptions, useShifts } from '../shifts';
import {
  EVENT_KIND_OPTIONS, inspectionGaps, isSafetyFieldTab, OPEN_PERMIT_STATUSES, PERMIT_STATUS_LABELS, qrToken, remainingText, RESULT_OPTIONS, SAFETY_FIELD_TAB_LABELS, SAFETY_FIELD_TABS, vnToday,
  type ResultValue, type SafetyFieldTab,
} from '../safety/model';
import { newSyncKey, SAFETY_KIND_LABEL, safetyQueue, type QueuedAttendee, type QueuedPhoto, type SafetyItem, type SafetyQueue } from '../safety/queue';

type MeRow = Me & { id?: string };
interface Crew { id: string; ma: string; ten: string; dangDung?: boolean }
interface Topic { id: string; ma: string; tieuDe: string; noiDung?: string | null; dangDung?: boolean }
interface SafetyConfig { batHopDauCa?: boolean; choPhepAnTenNguoiBao?: boolean }



function useOnline(): boolean {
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

function useQueue(queue: SafetyQueue, ownerId: string | undefined, projectId: string): SafetyItem[] {
  const read = () => (ownerId ? queue.list(ownerId, projectId) : []);
  const [items, setItems] = useState<SafetyItem[]>(read);
  useEffect(() => {
    setItems(read());
    return queue.subscribe(() => setItems(read()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, ownerId, projectId]);
  useEffect(() => (ownerId ? startAutoSync(queue, ownerId) : undefined), [queue, ownerId]);
  return items;
}

async function photoOf(queue: SafetyQueue, file: File, source: Parameters<typeof resolveSource>[1], vaiTro: QueuedPhoto['vaiTro'], extra: { mucId?: string } = {}): Promise<QueuedPhoto> {
  const meta = await captureMeta(file, resolveSource(file, source), null);
  return queue.keepPhoto(file, file.name || 'anh.jpg', vaiTro, { ...extra, meta });
}

export function SafetyFieldPage({ projectId, tab, queue = safetyQueue }: { projectId: string; tab: SafetyFieldTab; queue?: SafetyQueue }) {
  const me = useLoad(() => cachedGet<MeRow>('/toi'), []);
  const online = useOnline();
  const items = useQueue(queue, me.data?.id, projectId);
  const [flash, setFlash] = useState<string | null>(null);

  const saved = (label: string) => {
    setFlash(isOffline() ? `${label} đã lưu trong máy, sẽ tự gửi khi có sóng.` : `${label} đã lưu, đang gửi.`);
    if (me.data?.id && !isOffline()) void queue.sync(me.data.id);
  };

  return (
    <section className="ui-at-trang">
      <PageHeader title="An toàn hiện trường" />
      <Tabs label="An toàn hiện trường" active={tab} items={SAFETY_FIELD_TABS.map((t) => ({ id: t, label: SAFETY_FIELD_TAB_LABELS[t], href: href(`du-an/${projectId}/an-toan-hien-truong/${t}`) }))} />
      {!online && <Notice tone="cho">Đang mất mạng — họp đầu ca, sự cố, phiếu kiểm tra lưu trong máy và tự gửi khi có sóng.</Notice>}
      {flash && <Notice tone="dat" onClose={() => setFlash(null)}>{flash}</Notice>}
      <QueuePanel queue={queue} items={items} ownerId={me.data?.id} />
      <Status state={me}>
        {(data) => {
          const ownerId = data.id ?? '';
          if (tab === 'hop-dau-ca') {
            if (!canDo(data, 'HOP_AN_TOAN_LAP', projectId)) return <Notice tone="tin" passive>Bạn không có quyền lập buổi họp an toàn ở dự án này.</Notice>;
            return <BriefingForm projectId={projectId} ownerId={ownerId} queue={queue} onSaved={() => saved('Buổi họp')} />;
          }
          if (tab === 'su-co') {
            if (!canDo(data, 'SU_CO_BAO', projectId)) return <Notice tone="tin" passive>Bạn không có quyền báo sự cố ở dự án này.</Notice>;
            return <EventForm projectId={projectId} ownerId={ownerId} queue={queue} onSaved={() => saved('Báo sự cố')} />;
          }
          if (tab === 'kiem-tra') {
            if (!canDo(data, 'KIEM_TRA_AN_TOAN_LAP', projectId)) return <Notice tone="tin" passive>Bạn không có quyền lập phiếu kiểm tra an toàn ở dự án này.</Notice>;
            return <InspectionForm projectId={projectId} ownerId={ownerId} queue={queue} onSaved={() => saved('Phiếu kiểm tra')} />;
          }
          if (tab === 'giay-phep') return <PermitList projectId={projectId} online={online} />;
          return <CardScan online={online} />;
        }}
      </Status>
    </section>
  );
}

/** Bản ghi đang chờ trong máy: trạng thái đồng bộ, lý do bị từ chối, gửi lại hoặc bỏ. */
export function QueuePanel({ queue, items, ownerId }: { queue: SafetyQueue; items: SafetyItem[]; ownerId: string | undefined }) {
  if (!items.length) return null;
  return (
    <Card title={`Trong máy (${items.length})`}>
      <ul className="ui-at-danh-sach" aria-label="Bản ghi chờ gửi">
        {items.map((item) => (
          <li key={item.khoaDongBo}>
            <span>{SAFETY_KIND_LABEL[item.loai]}{item.so ? ` ${item.so}` : ''}</span>{' '}
            {item.trangThai === 'LOI' ? (
              <>
                <StatusBadge tone="loi">Không gửi được</StatusBadge>
                <p className="ui-chu-loi">{item.loi}</p>
                <Button small onClick={() => { queue.retry(item.khoaDongBo); if (ownerId) void queue.sync(ownerId); }}>Gửi lại</Button>{' '}
                <Button small variant="nguy-hiem" onClick={() => { if (window.confirm('Bỏ bản ghi này khỏi máy?')) void queue.remove(item.khoaDongBo); }}>Bỏ</Button>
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

// ---------------------------------------------------------------- Khung ký bằng ngón tay

/** Khung ký: vẽ bằng ngón tay (sự kiện con trỏ), lưu thành ảnh PNG. Trình duyệt không vẽ được thì báo, không lưu. */
export function SignaturePad({ name, onDone, onCancel }: { name: string; onDone: (blob: Blob) => void; onCancel: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [drawn, setDrawn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ctx = () => canvas.current?.getContext?.('2d') ?? null;
  const point = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const c = ctx();
    if (!c) return;
    drawing.current = true;
    const p = point(e);
    c.lineWidth = 2.5;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(p.x, p.y);
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const c = ctx();
    if (!drawing.current || !c) return;
    const p = point(e);
    c.lineTo(p.x, p.y);
    c.stroke();
    setDrawn(true);
  };
  const clear = () => {
    const c = ctx();
    if (c && canvas.current) c.clearRect(0, 0, canvas.current.width, canvas.current.height);
    setDrawn(false);
  };
  const save = () => {
    const el = canvas.current;
    if (!el || typeof el.toBlob !== 'function') return setError('Máy này không lưu được chữ ký. Chọn cách xác nhận khác.');
    el.toBlob((blob) => (blob ? onDone(blob) : setError('Không lưu được chữ ký, hãy ký lại.')), 'image/png');
  };
  return (
    <Dialog
      open
      title={`Ký xác nhận: ${name}`}
      onClose={onCancel}
      footer={
        <>
          <Button variant="phu" onClick={clear}>Ký lại</Button>
          <Button onClick={save} disabled={!drawn}>Lưu chữ ký</Button>
        </>
      }
    >
      <p className="ui-chu-phu">Ký bằng ngón tay trong khung.</p>
      <canvas
        ref={canvas}
        className="ui-at-khung-ky"
        width={340}
        height={180}
        aria-label="Khung ký"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => void (drawing.current = false)}
        onPointerLeave={() => void (drawing.current = false)}
      />
      {error && <p className="ui-chu-loi" role="alert">{error}</p>}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Họp đầu ca

interface AttendeeRow extends QueuedAttendee {
  khoa: string;
  coMat: boolean;
  chuKy: Blob | null;
}

/** Đọc to nội dung chủ đề bằng giọng nói của trình duyệt (khi có). */
function speak(text: string): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return false;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'vi-VN';
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
  return true;
}

export function BriefingForm({ projectId, ownerId, queue, onSaved }: { projectId: string; ownerId: string; queue: SafetyQueue; onSaved: () => void }) {
  const shifts = useShifts();
  const crews = useLoad(() => cachedGet<Crew[]>('/to-doi'), []);
  const topics = useLoad(() => cachedGet<Topic[]>('/an-toan/chu-de'), []);
  const [ngay] = useState(vnToday());
  const [ca, setCa] = useState('');
  const [crewIds, setCrewIds] = useState<string[]>([]);
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [rows, setRows] = useState<AttendeeRow[]>([]);
  const [guestName, setGuestName] = useState('');
  const [guestOrg, setGuestOrg] = useState('');
  const [extra, setExtra] = useState('');
  const [induction, setInduction] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const [photoSource, setPhotoSource] = useState<Parameters<typeof resolveSource>[1]>('UNG_DUNG');
  const [signing, setSigning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shift = ca || shifts.find((s) => s.dangDung)?.ma || '';

  const loadPeople = async () => {
    setError(null);
    if (!crewIds.length) return setError('Chọn tổ trước khi lấy danh sách.');
    try {
      const body = await cachedGet<{ nguoiDu: { congNhanId: string; hoTen: string | null; ma: string | null }[] }>(
        `/du-an/${projectId}/an-toan/hop-dau-ca/dien-san?ngay=${ngay}&ca=${encodeURIComponent(shift)}&toDoiIds=${crewIds.join(',')}`,
      );
      const known = new Set(rows.map((r) => r.congNhanId));
      const added = body.nguoiDu.filter((p) => !known.has(p.congNhanId)).map((p): AttendeeRow => ({
        khoa: p.congNhanId, congNhanId: p.congNhanId, hoTen: [p.ma, p.hoTen].filter(Boolean).join(' – ') || 'Công nhân', cachXacNhan: 'DANH_DAU', coMat: false, chuKy: null,
      }));
      setRows([...rows, ...added]);
      if (!added.length && !rows.length) setError('Tổ chưa có người có mặt hoặc được điều động hôm nay. Thêm khách hoặc lấy lại sau.');
    } catch (e) {
      setError(errorText(e));
    }
  };

  const addGuest = () => {
    if (!guestName.trim()) return setError('Khách phải có họ tên.');
    setRows([...rows, { khoa: newSyncKey('khach'), khach: { hoTen: guestName.trim(), donVi: guestOrg.trim() || null }, hoTen: guestName.trim(), cachXacNhan: 'DANH_DAU', coMat: true, chuKy: null }]);
    setGuestName('');
    setGuestOrg('');
    setError(null);
  };

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const setRow = (khoa: string, change: Partial<AttendeeRow>) => setRows((all) => all.map((r) => (r.khoa === khoa ? { ...r, ...change } : r)));

  const save = async () => {
    const present = rows.filter((r) => r.coMat);
    if (!present.length) return setError('Chưa có ai có mặt. Bấm vào tên người dự để đánh dấu có mặt.');
    setBusy(true);
    try {
      const anh: QueuedPhoto[] = [];
      for (const [index, r] of present.entries()) {
        if (r.chuKy) anh.push(await queue.keepPhoto(r.chuKy, `chu-ky-${index + 1}.png`, 'CHU_KY', { nguoiDuThuTu: index }));
      }
      for (const file of photos) anh.push(await photoOf(queue, file, photoSource, 'ANH_BUOI'));
      queue.add({
        loai: 'HOP_DAU_CA', khoaDongBo: newSyncKey('hop'), nguoiLapId: ownerId, duAnId: projectId, trangThai: 'CHO_GUI', maMayChu: null, so: null, nguoiDuIds: [], anh, loi: null, capNhatLuc: '',
        noiDung: {
          ngay, ca: shift, toDoiIds: crewIds, chuDeIds: topicIds, noiDungThem: extra.trim() || null, coPhoBienNoiQuy: induction,
          nguoiDu: present.map((r) => ({ congNhanId: r.congNhanId ?? null, khach: r.khach ?? null, hoTen: r.hoTen, cachXacNhan: r.chuKy ? 'KY_TREN_MAY' : photos.length ? 'ANH_DANH_SACH' : 'DANH_DAU' })),
        },
      });
      setRows([]);
      setTopicIds([]);
      setExtra('');
      setInduction(false);
      setPhotos([]);
      setError(null);
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const signingRow = rows.find((r) => r.khoa === signing);
  return (
    <div className="ui-at-form">
      <SelectInput label="Ca" value={shift} onChange={(e) => setCa(e.target.value)}>
        {shiftOptions(shifts, shift).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </SelectInput>
      <Card title="Tổ đội">
        <Status state={crews}>
          {(list) => (
            <div className="ui-at-chon">
              {list.filter((c) => c.dangDung !== false).map((c) => (
                <CheckInput key={c.id} checked={crewIds.includes(c.id)} onChange={() => setCrewIds(toggle(crewIds, c.id))}>{c.ma} – {c.ten}</CheckInput>
              ))}
            </div>
          )}
        </Status>
        <Button onClick={() => void loadPeople()}>Lấy danh sách người dự</Button>
      </Card>
      <Card title="Chủ đề">
        <Status state={topics}>
          {(list) => (list.length ? (
            <ul className="ui-at-danh-sach">
              {list.filter((t) => t.dangDung !== false).map((t) => (
                <li key={t.id}>
                  <CheckInput checked={topicIds.includes(t.id)} onChange={() => setTopicIds(toggle(topicIds, t.id))}>{t.tieuDe}</CheckInput>
                  {t.noiDung ? <Button small variant="phu" onClick={() => speak(`${t.tieuDe}. ${t.noiDung}`)}>Đọc to</Button> : null}
                </li>
              ))}
            </ul>
          ) : <EmptyState title="Chưa có chủ đề trong thư viện." />)}
        </Status>
        <TextArea label="Nội dung thêm" value={extra} onChange={(e) => setExtra(e.target.value)} />
        <VoiceButton onText={(text) => setExtra((v) => appendSpoken(v, text))} />
      </Card>
      <Card title={`Người dự (${rows.filter((r) => r.coMat).length}/${rows.length} có mặt)`}>
        {rows.length ? (
          <ul className="ui-at-danh-sach" aria-label="Người dự">
            {rows.map((r) => (
              <li key={r.khoa}>
                <Button variant={r.coMat ? 'chinh' : 'phu'} className="ui-at-nut-lon" aria-pressed={r.coMat} onClick={() => setRow(r.khoa, { coMat: !r.coMat })}>
                  {r.coMat ? '✓ ' : ''}{r.hoTen}
                </Button>
                {r.coMat ? (
                  <Button small variant="phu" onClick={() => setSigning(r.khoa)}>{r.chuKy ? 'Đã ký' : 'Ký'}</Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : <EmptyState title="Chọn tổ rồi bấm Lấy danh sách người dự." />}
        <TextInput label="Khách: họ tên" value={guestName} onChange={(e) => setGuestName(e.target.value)} />
        <TextInput label="Khách: đơn vị" value={guestOrg} onChange={(e) => setGuestOrg(e.target.value)} />
        <Button variant="phu" onClick={addGuest}>Thêm khách</Button>
      </Card>
      <Card title="Ảnh buổi họp hoặc danh sách ký giấy">
        <CaptureButtons onPicked={(files, source) => { setPhotos([...photos, ...files]); setPhotoSource(source); }} />
        {photos.length ? <p>{photos.length} ảnh</p> : null}
      </Card>
      <CheckInput checked={induction} onChange={(e) => setInduction(e.target.checked)}>Có người mới — phổ biến nội quy</CheckInput>
      {error && <Notice tone="loi">{error}</Notice>}
      <Button className="ui-at-nut-lon" onClick={() => void save()} disabled={busy}>Lưu buổi họp</Button>
      {signingRow ? (
        <SignaturePad
          name={signingRow.hoTen}
          onCancel={() => setSigning(null)}
          onDone={(blob) => { setRow(signingRow.khoa, { chuKy: blob }); setSigning(null); }}
        />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- Báo sự cố ba bước

export function EventForm({ projectId, ownerId, queue, onSaved }: { projectId: string; ownerId: string; queue: SafetyQueue; onSaved: () => void }) {
  const config = useLoad(() => cachedGet<SafetyConfig>('/an-toan/cau-hinh').catch(() => ({}) as SafetyConfig), []);
  const [step, setStep] = useState(1);
  const [kind, setKind] = useState<string | null>(null);
  const [photos, setPhotos] = useState<{ file: File; source: Parameters<typeof resolveSource>[1] }[]>([]);
  const [text, setText] = useState('');
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!kind) return setStep(1);
    if (!text.trim()) return setError('Ghi một dòng mô tả sự việc.');
    setBusy(true);
    try {
      const anh: QueuedPhoto[] = [];
      for (const p of photos) anh.push(await photoOf(queue, p.file, p.source, 'ANH_SU_CO'));
      queue.add({
        loai: 'SU_CO', khoaDongBo: newSyncKey('su-co'), nguoiLapId: ownerId, duAnId: projectId, trangThai: 'CHO_GUI', maMayChu: null, so: null, anh, loi: null, capNhatLuc: '',
        noiDung: { loai: kind, moTa: text.trim(), anTen: hidden, thoiDiemXayRa: new Date().toISOString() },
      });
      setStep(1);
      setKind(null);
      setPhotos([]);
      setText('');
      setHidden(false);
      setError(null);
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ui-at-form">
      <p className="ui-chu-phu">Bước {step}/3</p>
      {step === 1 && (
        <Card title="Loại sự việc">
          <div className="ui-at-luoi-nut">
            {EVENT_KIND_OPTIONS.map(([value, label]) => (
              <Button key={value} className="ui-at-nut-lon" variant={kind === value ? 'chinh' : 'phu'} onClick={() => { setKind(value); setStep(2); }}>{label}</Button>
            ))}
          </div>
        </Card>
      )}
      {step === 2 && (
        <Card title="Chụp ảnh">
          <CaptureButtons onPicked={(files, source) => setPhotos([...photos, ...files.map((file) => ({ file, source }))])} />
          {photos.length ? <p>{photos.length} ảnh</p> : <p className="ui-chu-phu">Không chụp được thì bỏ qua.</p>}
          <div className="ui-thanh">
            <Button variant="phu" onClick={() => setStep(1)}>Quay lại</Button>
            <Button onClick={() => setStep(3)}>{photos.length ? 'Tiếp' : 'Bỏ qua ảnh'}</Button>
          </div>
        </Card>
      )}
      {step === 3 && (
        <Card title="Mô tả">
          {/* AI-3b: quan sát an toàn từ ảnh — gợi ý loại lỗi từ ảnh đầu tiên (cần mạng; mất mạng thì nút ẩn). Chọn thì điền mô tả còn trống. */}
          {photos[0] && !isOffline() && (
            <PhotoLabelSuggest projectId={projectId} source={() => fileToPhotoSource(photos[0]!.file)} onPick={(l) => setText((v) => (v.trim() ? v : l.ten))} />
          )}
          <TextInput label="Một dòng mô tả" value={text} onChange={(e) => setText(e.target.value)} />
          <VoiceButton onText={(spoken) => setText((v) => appendSpoken(v, spoken))} />
          {config.data?.choPhepAnTenNguoiBao ? <CheckInput checked={hidden} onChange={(e) => setHidden(e.target.checked)}>Ẩn tên người báo</CheckInput> : null}
          {error && <Notice tone="loi">{error}</Notice>}
          <div className="ui-thanh">
            <Button variant="phu" onClick={() => setStep(2)}>Quay lại</Button>
          </div>
          <Button className="ui-at-nut-lon ui-at-nut-gui" onClick={() => void send()} disabled={busy}>Gửi</Button>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Phiếu kiểm tra từng mục

interface TemplateItem { id: string; thuTu: number; nhomCon: string | null; noiDung: string; mucDo: string; batBuocAnh: boolean }
interface Template { id: string; ma: string; ten: string; trangThai: string; cacMuc: TemplateItem[] }

export function InspectionForm({ projectId, ownerId, queue, onSaved }: { projectId: string; ownerId: string; queue: SafetyQueue; onSaved: () => void }) {
  const templates = useLoad(() => cachedGet<Template[]>('/an-toan/mau-kiem-tra'), []);
  const [templateId, setTemplateId] = useState('');
  const [template, setTemplate] = useState<Template | null>(null);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Record<string, ResultValue | undefined>>({});
  const [responsible, setResponsible] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Record<string, { file: File; source: Parameters<typeof resolveSource>[1] }[]>>({});
  const [area, setArea] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = async (id: string) => {
    setTemplateId(id);
    setError(null);
    if (!id) return setTemplate(null);
    try {
      setTemplate(await cachedGet<Template>(`/an-toan/mau-kiem-tra/${id}`));
      setIndex(0);
      setResults({});
      setResponsible({});
      setPhotos({});
    } catch (e) {
      setError(errorText(e));
    }
  };

  const save = async () => {
    if (!template) return;
    const counts = Object.fromEntries(Object.entries(photos).map(([k, v]) => [k, v.length]));
    const gaps = inspectionGaps(template.cacMuc, results, counts);
    if (gaps.length) return setError(gaps.join(' '));
    setBusy(true);
    try {
      const anh: QueuedPhoto[] = [];
      for (const [mucId, list] of Object.entries(photos)) {
        if (results[mucId] !== 'KHONG_DAT') continue;
        for (const p of list) anh.push(await photoOf(queue, p.file, p.source, 'ANH_MUC', { mucId }));
      }
      queue.add({
        loai: 'KIEM_TRA', khoaDongBo: newSyncKey('kiem-tra'), nguoiLapId: ownerId, duAnId: projectId, trangThai: 'CHO_GUI', maMayChu: null, so: null, anh, loi: null, capNhatLuc: '', daGui: false,
        noiDung: {
          mauId: template.id, tenMau: template.ten, khuVuc: area.trim() || null, ngayGio: new Date().toISOString(),
          ketQua: template.cacMuc.map((i) => ({ mucId: i.id, ketQua: results[i.id] ?? null, nguoiChiuTrachNhiem: results[i.id] === 'KHONG_DAT' ? (responsible[i.id]?.trim() || null) : null, ghiChu: null })),
        },
      });
      setTemplate(null);
      setTemplateId('');
      setArea('');
      setError(null);
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const item = template?.cacMuc[index];
  return (
    <div className="ui-at-form">
      <Status state={templates}>
        {(list) => (
          <SelectInput label="Mẫu kiểm tra" value={templateId} onChange={(e) => void open(e.target.value)}>
            <option value="">— Chọn mẫu —</option>
            {list.filter((t) => t.trangThai === 'HIEU_LUC').map((t) => <option key={t.id} value={t.id}>{t.ma} – {t.ten}</option>)}
          </SelectInput>
        )}
      </Status>
      {template && item ? (
        <>
          <TextInput label="Khu vực" value={area} onChange={(e) => setArea(e.target.value)} />
          <Card title={`Mục ${index + 1}/${template.cacMuc.length}`}>
            {item.nhomCon ? <p className="ui-chu-phu">{item.nhomCon}</p> : null}
            <p>{item.noiDung}</p>
            <div className="ui-at-luoi-nut" role="group" aria-label="Kết quả mục">
              {RESULT_OPTIONS.map(([value, label]) => (
                <Button key={value} className="ui-at-nut-lon" variant={results[item.id] === value ? 'chinh' : 'phu'} aria-pressed={results[item.id] === value} onClick={() => setResults({ ...results, [item.id]: value })}>{label}</Button>
              ))}
            </div>
            {results[item.id] === 'KHONG_DAT' ? (
              <>
                <CaptureButtons onPicked={(files, source) => setPhotos({ ...photos, [item.id]: [...(photos[item.id] ?? []), ...files.map((file) => ({ file, source }))] })} />
                <p>{(photos[item.id] ?? []).length} ảnh{item.batBuocAnh ? ' (bắt buộc)' : ''}</p>
                <TextInput label="Người chịu trách nhiệm" value={responsible[item.id] ?? ''} onChange={(e) => setResponsible({ ...responsible, [item.id]: e.target.value })} />
              </>
            ) : null}
            <div className="ui-thanh">
              <Button variant="phu" disabled={index === 0} onClick={() => setIndex(index - 1)}>Mục trước</Button>
              <Button variant="phu" disabled={index >= template.cacMuc.length - 1} onClick={() => setIndex(index + 1)}>Mục sau</Button>
            </div>
          </Card>
          {error && <Notice tone="loi">{error}</Notice>}
          <Button className="ui-at-nut-lon" onClick={() => void save()} disabled={busy}>Lưu và gửi phiếu</Button>
        </>
      ) : error ? <Notice tone="loi">{error}</Notice> : null}
    </div>
  );
}

// ---------------------------------------------------------------- Giấy phép

interface Permit { id: string; so: string; viTri: string | null; trangThai: string; hieuLucDen: string | null; giamSatId: string | null; dongDuoc: boolean; toDoiId: string | null }

export function PermitList({ projectId, online }: { projectId: string; online: boolean }) {
  const permits = useLoad(() => api.get<Permit[]>(`/du-an/${projectId}/an-toan/giay-phep`), [projectId, online]);
  const [closing, setClosing] = useState<Permit | null>(null);
  const [safe, setSafe] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const close = async () => {
    if (!closing) return;
    try {
      await api.post(`/an-toan/giay-phep/${closing.id}/dong`, { hienTruongAnToan: safe, ghiChu: note.trim() || null });
      setClosing(null);
      setSafe(false);
      setNote('');
      permits.reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (!online) return <Notice tone="cho">Xem và đóng giấy phép cần có mạng.</Notice>;
  return (
    <>
      <Status state={permits}>
        {(list) => {
          const open = list.filter((p) => OPEN_PERMIT_STATUSES.includes(p.trangThai));
          if (!open.length) return <EmptyState title="Không có giấy phép đang mở." />;
          return (
            <ul className="ui-at-danh-sach" aria-label="Giấy phép đang mở">
              {open.map((p) => (
                <li key={p.id}>
                  <Card title={p.so} actions={<StatusBadge tone={p.trangThai === 'DA_CAP' ? 'dat' : 'cho'}>{PERMIT_STATUS_LABELS[p.trangThai] ?? p.trangThai}</StatusBadge>}>
                    {p.viTri ? <p>{p.viTri}</p> : null}
                    <p>{remainingText(p.hieuLucDen)}</p>
                    {p.dongDuoc ? <Button className="ui-at-nut-lon" onClick={() => { setError(null); setClosing(p); }}>Đóng giấy phép</Button> : null}
                  </Card>
                </li>
              ))}
            </ul>
          );
        }}
      </Status>
      <Dialog
        open={closing != null}
        title={`Đóng giấy phép ${closing?.so ?? ''}`}
        onClose={() => setClosing(null)}
        footer={
          <>
            <Button variant="phu" onClick={() => setClosing(null)}>Thôi</Button>
            <Button onClick={() => void close()} disabled={!safe}>Đóng giấy phép</Button>
          </>
        }
      >
        <CheckInput checked={safe} onChange={(e) => setSafe(e.target.checked)}>Hiện trường đã an toàn, đã thu dọn</CheckInput>
        <TextArea label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
        {error && <Notice tone="loi">{error}</Notice>}
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------- Quét thẻ

interface CardStatus {
  hoTen: string;
  to: string | null;
  the: { tenLoai: string; so: string | null; ngayHetHan: string | null; conHan: boolean };
  duAn: { duAnId: string; ma: string; ten: string; daPhoBienNoiQuy: boolean | null }[];
  loaiViecDuDieuKien: { ma: string; ten: string }[];
  ghiChu: string | null;
}
interface DetectorLike { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> }
type DetectorCtor = new (options: { formats: string[] }) => DetectorLike;

function detectorCtor(): DetectorCtor | null {
  const ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  return typeof ctor === 'function' ? ctor : null;
}

export function CardScan({ online }: { online: boolean }) {
  const [code, setCode] = useState('');
  const [result, setResult] = useState<CardStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stop = useRef<() => void>(() => undefined);
  useEffect(() => () => stop.current(), []);

  const lookup = async (text: string) => {
    setResult(null);
    const token = qrToken(text);
    if (!token) return setError('Mã trên thẻ không đúng dạng.');
    setError(null);
    try {
      setResult(await api.get<CardStatus>(`/an-toan/qr/${token}`));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const startCamera = async () => {
    const Ctor = detectorCtor();
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) return setError('Máy này không đọc được mã QR bằng máy ảnh. Gõ mã in dưới QR.');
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
          setCode(found[0].rawValue);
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

  if (!online) return <Notice tone="cho">Tra thẻ cần có mạng.</Notice>;
  return (
    <div className="ui-at-form">
      <Button className="ui-at-nut-lon" onClick={() => void (scanning ? stop.current() : startCamera())}>{scanning ? 'Dừng quét' : 'Quét QR bằng máy ảnh'}</Button>
      <video ref={video} className={scanning ? 'ui-at-video' : 'ui-an'} muted playsInline aria-label="Máy ảnh quét QR" />
      <TextInput label="Hoặc gõ mã thẻ" value={code} onChange={(e) => setCode(e.target.value)} />
      <Button variant="phu" onClick={() => void lookup(code)}>Tra thẻ</Button>
      {error && <Notice tone="loi">{error}</Notice>}
      {result ? (
        <Card title={result.hoTen} actions={<StatusBadge tone={result.the.conHan ? 'dat' : 'loi'}>{result.the.conHan ? 'Thẻ còn hạn' : 'Thẻ hết hạn'}</StatusBadge>}>
          {result.to ? <p>Tổ: {result.to}</p> : null}
          <p>{result.the.tenLoai}{result.the.so ? ` số ${result.the.so}` : ''}{result.the.ngayHetHan ? `, hạn đến ${result.the.ngayHetHan.split('-').reverse().join('/')}` : ''}</p>
          {result.duAn.map((p) => (
            <p key={p.duAnId}>{p.ma}: {p.daPhoBienNoiQuy === true ? 'đã phổ biến nội quy' : p.daPhoBienNoiQuy === false ? 'chưa phổ biến nội quy' : '—'}</p>
          ))}
          <p>Đủ điều kiện: {result.loaiViecDuDieuKien.length ? result.loaiViecDuDieuKien.map((w) => w.ten).join(', ') : 'chưa có loại việc nào'}</p>
          {result.ghiChu ? <p className="ui-chu-phu">{result.ghiChu}</p> : null}
        </Card>
      ) : null}
    </div>
  );
}
