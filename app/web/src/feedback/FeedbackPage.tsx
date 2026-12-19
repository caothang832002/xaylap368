// M33-1 (docs/68 mục 6.2): màn Góp ý — danh sách phiếu của tôi, hộp xử lý của đội hỗ trợ, chi tiết một phiếu (trao đổi, tệp,
// đổi trạng thái, người gửi xác nhận đã ổn). Lấy luồng từ phần mềm MIG (SupportDesk); dữ liệu qua API /gop-y.
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, fetchFileBlob } from '../api';
import { canDo, useLoad, type Me } from '../components/common';
import { Button, ButtonLink, Card, EmptyState, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput } from '../components/ui';
import { href } from '../router';
import { AttachmentPicker } from './AttachmentPicker';
import { notifyFeedbackChange } from './events';
import {
  dueText,
  HANDLER_STATUSES,
  IMPACT_OPTIONS,
  KIND_LABELS,
  sizeText,
  statusLabel,
  statusTone,
  type FeedbackDetail,
  type FeedbackFile,
  type FeedbackStatus,
  type FeedbackSummary,
} from './model';

interface Unread {
  cuaToi: number;
  canXuLy: number | null;
  xuLy: boolean;
}

function when(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso));
}

export function FeedbackListPage({ view }: { view: 'cua-toi' | 'xu-ly' }) {
  const unread = useLoad(() => api.get<Unread>('/gop-y/chua-doc'), []);
  const [filter, setFilter] = useState('MO');
  const handler = unread.data?.xuLy === true;
  const list = useLoad(
    () => (view === 'xu-ly' ? api.get<{ muc: FeedbackSummary[] }>(`/gop-y?trangThai=${filter}`) : api.get<{ muc: FeedbackSummary[] }>('/gop-y/cua-toi')),
    [view, filter],
  );
  const rows = list.data?.muc ?? [];
  const tabs = [{ id: 'cua-toi', label: 'Góp ý tôi đã gửi', href: href('gop-y') }];
  if (handler) tabs.push({ id: 'xu-ly', label: `Hộp xử lý${unread.data?.canXuLy ? ` (${unread.data.canXuLy})` : ''}`, href: href('gop-y/xu-ly') });

  return (
    <>
      <PageHeader title="Góp ý">
        <p>Báo lỗi, hỏi cách dùng, đề xuất. Gửi góp ý mới bằng nút Góp ý ở góc dưới màn hình (chụp được cả màn hình đang lỗi).</p>
      </PageHeader>
      {tabs.length > 1 && <Tabs items={tabs} active={view} label="Loại danh sách góp ý" />}
      {view === 'xu-ly' && (
        <div className="gop-y-loc">
          <SelectInput label="Lọc theo trạng thái" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="MO">Còn mở</option>
            <option value="CHO_XAC_NHAN">Chờ người gửi xác nhận</option>
            <option value="DA_DONG">Đã đóng</option>
            <option value="TAT_CA">Tất cả</option>
          </SelectInput>
        </div>
      )}
      {list.error && <Notice tone="loi">{list.error}</Notice>}
      {!list.loading && !list.error && rows.length === 0 && (
        <EmptyState title={view === 'xu-ly' ? 'Không có phiếu nào ở đây.' : 'Anh/chị chưa gửi góp ý nào.'} hint="Bấm nút Góp ý ở góc dưới màn hình để gửi." />
      )}
      {rows.length > 0 && (
        <ul className="gop-y-danh-sach">
          {rows.map((r) => (
            <li key={r.id} className={r.chuaDoc ? 'chua-doc' : undefined}>
              <a href={href(`gop-y/${r.id}`)}>
                <span className="gop-y-dong-dau">
                  <strong>{r.ma}</strong>
                  <StatusBadge tone={statusTone(r.trangThai)}>{statusLabel(r.trangThai, view === 'xu-ly')}</StatusBadge>
                  <span className="gop-y-nhan-loai">{KIND_LABELS[r.loai]}</span>
                  {view === 'xu-ly' && <span className={`gop-y-uu-tien gop-y-${r.mucUuTien}`}>{r.mucUuTien}</span>}
                  {r.chuaDoc && <span className="gop-y-moi">Có tin mới</span>}
                </span>
                <span className="gop-y-tieu-de">{r.tieuDe}</span>
                <small>
                  {r.nguoiGui ? `${r.nguoiGui} · ` : ''}Gửi {when(r.taoLuc)} · Tin cuối {when(r.tinCuoiLuc)}
                </small>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Ảnh, video mở bằng mã đăng nhập (không có đường dẫn công khai); tệp khác bấm để tải. */
function FileView({ feedbackId, file }: { feedbackId: string; file: FeedbackFile }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const media = file.loai.startsWith('image/') || file.loai.startsWith('video/');
  const path = `/gop-y/${feedbackId}/tep/${file.id}`;
  useEffect(() => {
    if (!media) return;
    let revoked: string | null = null;
    fetchFileBlob(path)
      .then(({ blob }) => {
        revoked = URL.createObjectURL(blob);
        setUrl(revoked);
      })
      .catch(() => setError('Không mở được tệp.'));
    return () => {
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [path, media]);
  const download = async () => {
    try {
      const { blob } = await fetchFileBlob(path);
      const link = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = link;
      a.download = file.ten;
      a.click();
      URL.revokeObjectURL(link);
    } catch {
      setError('Không tải được tệp.');
    }
  };
  return (
    <figure className="gop-y-tep-xem">
      {url && file.loai.startsWith('image/') && (
        <a href={url} target="_blank" rel="noreferrer">
          <img src={url} alt={file.ten} />
        </a>
      )}
      {url && file.loai.startsWith('video/') && <video src={url} controls preload="metadata" />}
      <figcaption>
        <button type="button" className="ui-nut ui-nut-chu ui-nut-nho" onClick={() => void download()}>
          {file.ten}
        </button>{' '}
        <small>{sizeText(file.kichThuoc)}</small>
        {error && <small className="gop-y-loi"> {error}</small>}
      </figcaption>
    </figure>
  );
}

/**
 * GY-0016 (docs/68 mục 5): phiếu không có và phiếu của tài khoản khác máy chủ trả lời như nhau. Trang ghi rõ đang dùng tài khoản
 * nào để người dùng tự đối chiếu; lời báo không cho biết phiếu có tồn tại hay không. Đội hỗ trợ xem được mọi phiếu nên chỉ báo không tìm thấy.
 */
function FeedbackNotOpened() {
  const me = useLoad(() => api.get<Me & { tenDangNhap?: string; hoTen?: string }>('/toi'), []);
  if (me.loading) return <p>Đang tải…</p>;
  const handler = me.data !== null && canDo(me.data, 'GOP_Y_XU_LY', null);
  const { hoTen, tenDangNhap } = me.data ?? {};
  const account = hoTen && tenDangNhap ? `${hoTen} (${tenDangNhap})` : tenDangNhap || hoTen;
  return (
    <>
      <PageHeader title="Góp ý" />
      <Notice tone="loi" title="Không tìm thấy phiếu góp ý này.">
        {handler ? 'Kiểm tra lại đường dẫn, hoặc tìm phiếu trong Hộp xử lý.' : 'Phiếu góp ý chỉ mở được bằng chính tài khoản đã gửi phiếu.'}
      </Notice>
      {!handler && (
        <>
          {account && (
            <p>
              Đang đăng nhập bằng tài khoản <strong>{account}</strong>.
            </p>
          )}
          <p>Nếu phiếu được gửi bằng tài khoản khác, hãy đăng xuất rồi đăng nhập lại đúng tài khoản đó. Nếu không, hãy kiểm tra lại đường dẫn.</p>
        </>
      )}
      <p>
        <ButtonLink href={href(handler ? 'gop-y/xu-ly' : 'gop-y')}>{handler ? 'Mở Hộp xử lý' : 'Xem Góp ý tôi đã gửi'}</ButtonLink>
      </p>
    </>
  );
}

export function FeedbackDetailPage({ id }: { id: string }) {
  // Chỉ "không tìm thấy" (404) mới hiện lời hướng dẫn về tài khoản; mất mạng, lỗi máy chủ vẫn báo đúng lỗi đó.
  const detail = useLoad(
    () =>
      api.get<FeedbackDetail>(`/gop-y/${id}`).catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) return 'KHONG_TIM_THAY' as const;
        throw e;
      }),
    [id],
  );
  const notFound = detail.data === 'KHONG_TIM_THAY';
  const d = detail.data === 'KHONG_TIM_THAY' ? null : detail.data;
  useEffect(() => {
    if (d) notifyFeedbackChange();
  }, [d]);

  if (notFound) return <FeedbackNotOpened />;
  if (detail.error) return <Notice tone="loi">{detail.error}</Notice>;
  if (!d) return <p>Đang tải…</p>;

  const reload = () => {
    detail.reload();
    notifyFeedbackChange();
  };

  return (
    <>
      <PageHeader title={`${d.ma}: ${d.tieuDe}`} status={<StatusBadge tone={statusTone(d.trangThai)}>{statusLabel(d.trangThai, d.xuLy)}</StatusBadge>}>
        <p>
          <a href={href(d.xuLy && !d.laNguoiGui ? 'gop-y/xu-ly' : 'gop-y')}>← Danh sách góp ý</a>
        </p>
      </PageHeader>
      <div className="gop-y-chi-tiet">
        <div className="gop-y-cot-chinh">
          <Card title={`${KIND_LABELS[d.loai]} · ${d.nguoiGui} · ${when(d.taoLuc)}`}>
            <p className="gop-y-noi-dung">{d.noiDung}</p>
            {d.tep.length > 0 && (
              <div className="gop-y-luoi-tep">
                {d.tep.map((f) => (
                  <FileView key={f.id} feedbackId={d.id} file={f} />
                ))}
              </div>
            )}
          </Card>
          {d.tin.map((m) => (
            <article key={m.id} className={`gop-y-tin${m.tuDoiHoTro ? ' gop-y-tin-ho-tro' : ''}${m.noiBo ? ' gop-y-tin-noi-bo' : ''}`}>
              <header>
                <strong>{m.nguoiViet}</strong>
                {m.noiBo && <span className="gop-y-nhan-loai">Ghi chú nội bộ</span>}
                <small>{when(m.luc)}</small>
              </header>
              <p className="gop-y-noi-dung">{m.noiDung}</p>
              {m.tep.length > 0 && (
                <div className="gop-y-luoi-tep">
                  {m.tep.map((f) => (
                    <FileView key={f.id} feedbackId={d.id} file={f} />
                  ))}
                </div>
              )}
            </article>
          ))}
          {d.trangThai === 'CHO_XAC_NHAN' && d.laNguoiGui && <ConfirmBox id={d.id} fixVersion={d.phienBanSua} onDone={reload} />}
          <ReplyBox detail={d} onSent={reload} />
        </div>
        <aside className="gop-y-cot-phu">
          {d.xuLy && <HandlerPanel detail={d} onSaved={reload} />}
          <Card title="Thông tin">
            <dl className="gop-y-thong-tin">
              {d.xuLy && (
                <>
                  <dt>Mức ưu tiên</dt>
                  <dd>{d.mucUuTien}</dd>
                </>
              )}
              {d.hanTraLoi && !d.traLoiDauLuc && (
                <>
                  <dt>Hạn trả lời</dt>
                  <dd>{dueText(d.hanTraLoi)}</dd>
                </>
              )}
              {d.hanSua && d.trangThai !== 'DA_DONG' && (
                <>
                  <dt>Hạn sửa</dt>
                  <dd>{dueText(d.hanSua)}</dd>
                </>
              )}
              {d.phienBanSua && (
                <>
                  <dt>Bản có bản sửa</dt>
                  <dd>{d.phienBanSua}</dd>
                </>
              )}
              {d.haiLong && (
                <>
                  <dt>Mức hài lòng</dt>
                  <dd>{d.haiLong}/5</dd>
                </>
              )}
              {d.xuLy && d.trang && (
                <>
                  <dt>Trang lúc gửi</dt>
                  <dd>
                    <a href={href(d.trang)}>#{d.trang}</a>
                  </dd>
                </>
              )}
              {d.xuLy && d.manHinh && (
                <>
                  <dt>Cỡ màn hình</dt>
                  <dd>{d.manHinh}</dd>
                </>
              )}
              {d.xuLy && d.trinhDuyet && (
                <>
                  <dt>Trình duyệt</dt>
                  <dd className="gop-y-nho">{d.trinhDuyet}</dd>
                </>
              )}
            </dl>
          </Card>
        </aside>
      </div>
    </>
  );
}

function ReplyBox({ detail, onSent }: { detail: FeedbackDetail; onSent: () => void }) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [internal, setInternal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const handlerSide = detail.xuLy && !detail.laNguoiGui;
  if (detail.trangThai === 'DA_DONG' && !handlerSide) {
    return <Notice tone="tin" passive>Phiếu đã đóng. Nếu vẫn còn vướng, hãy gửi góp ý mới bằng nút Góp ý.</Notice>;
  }
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() && files.length === 0) return setError('Hãy nhập nội dung hoặc đính kèm tệp.');
    const form = new FormData();
    if (text.trim()) form.set('noiDung', text.trim());
    if (internal) form.set('noiBo', 'true');
    for (const f of files) form.append('tep', f, f.name);
    setBusy(true);
    setError(null);
    try {
      await api.upload(`/gop-y/${detail.id}/tin-nhan`, form);
      setText('');
      setFiles([]);
      setInternal(false);
      onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={handlerSide ? 'Trả lời người gửi' : 'Nhắn thêm cho đội hỗ trợ'}>
      <form className="gop-y-form" onSubmit={send}>
        <TextArea label="Nội dung" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={handlerSide ? 'Hướng dẫn từng bước hoặc báo đã sửa…' : 'Bổ sung thông tin, ảnh chụp…'} />
        {!internal && <AttachmentPicker files={files} onChange={setFiles} onError={setError} />}
        {handlerSide && (
          <label className="gop-y-hop-chon">
            <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Ghi chú nội bộ (người gửi không thấy, không kèm tệp)
          </label>
        )}
        {error && <Notice tone="loi">{error}</Notice>}
        <div className="gop-y-hang-nut">
          <span />
          <Button type="submit" disabled={busy}>
            {busy ? 'Đang gửi…' : internal ? 'Lưu ghi chú' : 'Gửi'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function ConfirmBox({ id, fixVersion, onDone }: { id: string; fixVersion: string | null; onDone: () => void }) {
  const [stars, setStars] = useState(5);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (ok: boolean) => {
    if (!ok && !reason.trim()) return setError('Hãy ghi vì sao chưa ổn để đội hỗ trợ xử lý tiếp.');
    setBusy(true);
    setError(null);
    try {
      await api.post(`/gop-y/${id}/xac-nhan`, ok ? { daOn: true, haiLong: stars } : { daOn: false, lyDo: reason.trim() });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Đội hỗ trợ báo đã xử lý xong" tone="cho">
      <p>{fixVersion ? `Bản sửa có từ phiên bản ${fixVersion}. ` : ''}Anh/chị thử lại rồi cho bên em biết đã ổn chưa.</p>
      <SelectInput label="Mức hài lòng" value={String(stars)} onChange={(e) => setStars(Number(e.target.value))}>
        {[5, 4, 3, 2, 1].map((n) => (
          <option key={n} value={n}>
            {n} sao
          </option>
        ))}
      </SelectInput>
      <TextArea label="Nếu chưa ổn, ghi lý do" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && <Notice tone="loi">{error}</Notice>}
      <div className="gop-y-hang-nut">
        <Button variant="phu" disabled={busy} onClick={() => void send(false)}>
          Chưa ổn, mở lại
        </Button>
        <Button disabled={busy} onClick={() => void send(true)}>
          Đã ổn, đóng phiếu
        </Button>
      </div>
    </Card>
  );
}

function HandlerPanel({ detail, onSaved }: { detail: FeedbackDetail; onSaved: () => void }) {
  const [status, setStatus] = useState<FeedbackStatus>(detail.trangThai);
  const [priority, setPriority] = useState(detail.mucUuTien);
  const [fixVersion, setFixVersion] = useState(detail.phienBanSua ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/gop-y/${detail.id}`, {
        ...(status !== detail.trangThai ? { trangThai: status } : {}),
        ...(priority !== detail.mucUuTien ? { mucUuTien: priority } : {}),
        ...(fixVersion !== (detail.phienBanSua ?? '') ? { phienBanSua: fixVersion.trim() || null } : {}),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };
  const impact = IMPACT_OPTIONS.find((o) => o.value === detail.anhHuong)?.label;
  const workaround = detail.coCachKhac === null ? null : detail.coCachKhac ? 'có cách làm tạm' : 'đang kẹt việc';
  return (
    <Card title="Xử lý phiếu">
      {(impact || workaround) && <p className="gop-y-nho">{[impact ? `Ảnh hưởng: ${impact}` : null, workaround].filter(Boolean).join(', ')}</p>}
      <SelectInput label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value as FeedbackStatus)}>
        {detail.trangThai === 'MOI' && <option value="MOI">Mới</option>}
        {HANDLER_STATUSES.map((s) => (
          <option key={s} value={s}>
            {statusLabel(s, true)}
          </option>
        ))}
      </SelectInput>
      <SelectInput label="Mức ưu tiên" value={priority} onChange={(e) => setPriority(e.target.value as FeedbackDetail['mucUuTien'])}>
        <option value="P1">P1: kẹt việc nhiều người</option>
        <option value="P2">P2: ảnh hưởng cả bộ phận</option>
        <option value="P3">P3: lỗi thường</option>
        <option value="P4">P4: hỏi, đề xuất</option>
      </SelectInput>
      <TextInput label="Bản có bản sửa" value={fixVersion} maxLength={80} onChange={(e) => setFixVersion(e.target.value)} placeholder="Ví dụ: 2026.12.07" />
      {error && <Notice tone="loi">{error}</Notice>}
      <Button disabled={busy} onClick={() => void save()}>
        {busy ? 'Đang lưu…' : 'Lưu'}
      </Button>
    </Card>
  );
}
