// M20-3 (docs/53 mục 6.1): chi tiết việc — nút theo trạng thái và quyền, danh mục, việc con, liên kết, dòng sự kiện, đánh giá.
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { canDo, errorText, Status, useLoad } from '../components/common';
import { Breadcrumb, Button, CheckInput, DateInput, Dialog, FormActions, FormSection, Notice, PageHeader, SelectInput, StatusBadge, TextArea, TextInput } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import { DETAIL_ACTION_LABELS, EVENT_LABELS, LINK_TYPE_LABELS, TASK_PRIORITY_LABELS, TASK_STATUS_LABELS, detailActions, priorityTone, statusTone, type DetailAction, type MeView, type WorkDetail } from '../work/model';
import { isNewProgressMode } from '../work/progress';
import { WorkProgress } from '../work/WorkProgress';
import { PersonSearch } from '../work/PersonSearch';
import { OverloadDialog } from '../work/OverloadDialog';
import { overloadFromError, type OverloadWarning } from '../work/workload';
import { ObjectChatActions } from '../chat/ObjectChatActions';

type DialogKind = 'tu-choi' | 'cap-nhat' | 'bao-xong' | 'gia-han' | 'duyet' | 'tra-lai' | 'gia-han-quyet' | 'tam-dung' | 'huy' | 'chuyen' | 'binh-luan';

const DIALOG_TITLE: Record<DialogKind, string> = {
  'tu-choi': 'Từ chối nhận',
  'cap-nhat': 'Cập nhật',
  'bao-xong': 'Báo xong',
  'gia-han': 'Xin gia hạn',
  duyet: 'Duyệt kết quả',
  'tra-lai': 'Trả lại',
  'gia-han-quyet': 'Duyệt gia hạn',
  'tam-dung': 'Tạm dừng',
  huy: 'Hủy việc',
  chuyen: 'Chuyển người thực hiện',
  'binh-luan': 'Bình luận',
};

interface FileRow {
  id: string;
  fileName: string;
}

function when(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return formatDate(value);
  const local = new Date(date.getTime() + 7 * 3600 * 1000).toISOString();
  return `${local.slice(8, 10)}/${local.slice(5, 7)}/${local.slice(0, 4)} ${local.slice(11, 16)}`;
}

export function WorkDetailPage({ id }: { id: string }) {
  const me = useLoad(() => api.get<MeView>('/toi'), []);
  const state = useLoad(async () => {
    const detail = await api.get<WorkDetail>(`/cong-viec/${id}`);
    const files = detail.duAnId
      ? await Promise.all(detail.suKien.map(async (event) => {
        const rows = await api.get<FileRow[]>(`/tep?doiTuong=WorkTaskEvent&doiTuongId=${event.id}`).catch(() => [] as FileRow[]);
        return [event.id, rows] as const;
      }))
      : [];
    return { detail, files: new Map(files) };
  }, [id]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Việc của tôi', href: href('cong-viec') }, { label: state.data?.detail.so ?? 'Chi tiết việc' }]} />
      <Status state={state}>{(data) => <Detail me={me.data} data={data.detail} files={data.files} reload={state.reload} />}</Status>
    </section>
  );
}

function Detail({ me, data, files, reload }: { me: MeView | null; data: WorkDetail; files: Map<string, FileRow[]>; reload: () => void }) {
  const allowed = me ? canDo(me, 'GIAO_VIEC', 'BAT_KY') : false;
  const actions = me
    ? detailActions({
      trangThai: data.trangThai,
      meId: me.id,
      nguoiGiaoId: data.nguoiGiao.id,
      nguoiThucHienId: data.nguoiThucHien.id,
      nguoiDuyetId: data.nguoiDuyetKetQuaId,
      coGiaHanCho: data.giaHanCho !== null,
      coQuyenGiao: allowed,
    }).filter((action) => !(action === 'CAP_NHAT' && isNewProgressMode(data.cheDoTienDo)))
    : [];
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [percent, setPercent] = useState(String(data.phanTram));
  const [result, setResult] = useState(data.ketQua ?? '');
  const [due, setDue] = useState('');
  const [quality, setQuality] = useState('5');
  const [agree, setAgree] = useState(true);
  const [skips, setSkips] = useState<Record<string, string>>({});
  const [nextPerson, setNextPerson] = useState<string | null>(null);
  const [commentFiles, setCommentFiles] = useState<File[]>([]);
  // M30-7 (docs/63 mục 4.4): chuyển người cho người đang quá tải — máy chủ trả 409 kèm cảnh báo; xác nhận thì gửi lại xacNhanQuaTai.
  const [overload, setOverload] = useState<OverloadWarning[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openItems = data.danhMuc.filter((item) => !item.xong && !item.lyDoBoQua);
  const editableList = me?.id === data.nguoiThucHien.id && (data.trangThai === 'DA_NHAN' || data.trangThai === 'DANG_LAM');

  const open = (kind: DialogKind) => {
    setDialog(kind);
    setError(null);
    setReason('');
    setNote('');
  };

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setDialog(null);
      reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const immediate = (kind: DetailAction) => {
    if (kind === 'NHAN') return run(() => api.post(`/cong-viec/${data.id}/nhan`, {}));
    if (kind === 'TIEP_TUC') return run(() => api.post(`/cong-viec/${data.id}/tiep-tuc`, {}));
    if (kind === 'VIEC_CON') {
      const query = new URLSearchParams({ viecChaId: data.id });
      if (data.duAnId) query.set('duAnId', data.duAnId);
      window.location.hash = href(`cong-viec/giao?${query.toString()}`);
      return;
    }
    const map: Partial<Record<DetailAction, DialogKind>> = {
      TU_CHOI: 'tu-choi', CAP_NHAT: 'cap-nhat', BAO_XONG: 'bao-xong', GIA_HAN: 'gia-han', DUYET_KET_QUA: 'duyet',
      TRA_LAI: 'tra-lai', DUYET_GIA_HAN: 'gia-han-quyet', TAM_DUNG: 'tam-dung', HUY: 'huy', CHUYEN_NGUOI: 'chuyen', BINH_LUAN: 'binh-luan',
    };
    const next = map[kind];
    if (next) open(next);
  };

  const submit = () => {
    if (!dialog) return;
    if (dialog === 'cap-nhat') {
      const phanTram = Number(percent);
      if (data.cheDoTienDo === 'NHAP_TAY' && (!Number.isInteger(phanTram) || phanTram < 0 || phanTram > 100)) {
        setError('Phần trăm phải là số nguyên từ 0 đến 100.');
        return;
      }
      return run(() => api.post(`/cong-viec/${data.id}/cap-nhat`, data.cheDoTienDo === 'NHAP_TAY' ? { phanTram, noiDung: note } : { noiDung: note }));
    }
    if (dialog === 'bao-xong') {
      const missing = openItems.filter((item) => !skips[item.id]?.trim());
      if (missing.length > 0) {
        setError('Mỗi mục kiểm chưa xong phải có lý do bỏ qua.');
        return;
      }
      if (data.canDuyetKetQua && !result.trim()) {
        setError('Việc cần duyệt kết quả thì phải ghi kết quả.');
        return;
      }
      return run(() => api.post(`/cong-viec/${data.id}/bao-xong`, {
        ketQua: result.trim() || undefined,
        boQua: openItems.map((item) => ({ mucId: item.id, lyDo: skips[item.id].trim() })),
      }));
    }
    if (dialog === 'gia-han') return run(() => api.post(`/cong-viec/${data.id}/gia-han`, { hanMoi: due, lyDo: reason }));
    if (dialog === 'duyet') return run(() => api.post(`/cong-viec/${data.id}/duyet-ket-qua`, { chatLuong: Number(quality), nhanXet: note }));
    if (dialog === 'gia-han-quyet') return run(() => api.post(`/cong-viec/${data.id}/duyet-gia-han`, { dongY: agree, lyDo: reason }));
    if (dialog === 'chuyen') {
      if (!nextPerson) {
        setError('Phải chọn người nhận.');
        return;
      }
      return reassign(false);
    }
    if (dialog === 'binh-luan') {
      return run(async () => {
        const saved = await api.post<WorkDetail>(`/cong-viec/${data.id}/binh-luan`, { noiDung: reason });
        const event = [...saved.suKien].reverse().find((row) => row.loai === 'BINH_LUAN');
        if (data.duAnId && event) {
          for (const file of commentFiles) {
            const form = new FormData();
            form.set('tep', file);
            form.set('doiTuong', 'WorkTaskEvent');
            form.set('doiTuongId', event.id);
            await api.upload('/tep', form);
          }
        }
      });
    }
    const path = dialog === 'tu-choi' ? 'tu-choi' : dialog === 'tra-lai' ? 'tra-lai' : dialog === 'tam-dung' ? 'tam-dung' : 'huy';
    return run(() => api.post(`/cong-viec/${data.id}/${path}`, { lyDo: reason }));
  };

  const reassign = async (xacNhanQuaTai: boolean) => {
    if (!nextPerson) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/cong-viec/${data.id}/chuyen-nguoi`, { nguoiThucHienId: nextPerson, ...(xacNhanQuaTai ? { xacNhanQuaTai: true } : {}) });
      setDialog(null);
      setOverload(null);
      reload();
    } catch (e) {
      const warnings = overloadFromError(e);
      if (warnings) {
        setDialog(null);
        setOverload(warnings);
      } else {
        setOverload(null);
        setError(errorText(e));
      }
    } finally {
      setBusy(false);
    }
  };

  const tick = (mucId: string, xong: boolean) => run(() => api.post(`/cong-viec/${data.id}/muc/${mucId}`, { xong }));

  return (
    <>
      <PageHeader
        title={`${data.so} — ${data.tieuDe}`}
        status={<StatusBadge tone={statusTone(data.trangThai)}>{TASK_STATUS_LABELS[data.trangThai] ?? data.trangThai}</StatusBadge>}
        actions={
          <div className="ui-thanh">
            {actions.map((action) => (
              <Button key={action} variant={action === 'HUY' || action === 'TU_CHOI' ? 'nguy-hiem' : action === 'NHAN' || action === 'BAO_XONG' || action === 'DUYET_KET_QUA' ? 'chinh' : 'phu'} onClick={() => immediate(action)}>
                {DETAIL_ACTION_LABELS[action]}
              </Button>
            ))}
            <ObjectChatActions loai="CONG_VIEC" ma={data.id} />
          </div>
        }
      />
      {error && !dialog && <Notice tone="loi">{error}</Notice>}
      <div className="ui-luoi-o">
        <p>Người giao: <strong>{data.nguoiGiao.hoTen}</strong></p>
        <p>Người thực hiện: <strong>{data.nguoiThucHien.hoTen}</strong></p>
        <p>Hạn gốc: <strong>{formatDate(data.hanGoc)}</strong></p>
        <p>Hạn hiệu lực: <strong>{formatDate(data.hanHieuLuc)}</strong></p>
        <p>Ưu tiên: <StatusBadge tone={priorityTone(data.uuTien)}>{TASK_PRIORITY_LABELS[data.uuTien] ?? data.uuTien}</StatusBadge></p>
      </div>
      {data.moTa && <p>{data.moTa}</p>}
      {data.riengTu && <Notice passive>Việc riêng tư. Chỉ người liên quan và người được xem toàn công ty thấy.</Notice>}
      {data.giaHanCho && (
        <Notice passive tone="cho" title="Đang chờ duyệt gia hạn">
          Hạn mới đề nghị {formatDate(data.giaHanCho.hanMoi)}. Lý do: {data.giaHanCho.lyDo}
        </Notice>
      )}
      {data.viecChaId && <p><a href={href(`cong-viec/${data.viecChaId}`)}>Mở việc cha</a></p>}

      <WorkProgress data={data} meId={me?.id ?? null} canAssign={allowed} onSaved={reload} />

      <FormSection title="Danh mục kiểm">
        {data.danhMuc.length === 0 && <p className="ui-chu-phu">Không có mục kiểm.</p>}
        {data.danhMuc.map((item) => (
          <div key={item.id} className="ui-dong-lap">
            {editableList ? (
              <CheckInput checked={item.xong} onChange={(e) => void tick(item.id, e.target.checked)}>{item.noiDung}</CheckInput>
            ) : (
              <p>{item.xong ? 'Đã xong' : 'Chưa xong'} — {item.noiDung}{item.lyDoBoQua ? ` (bỏ qua: ${item.lyDoBoQua})` : ''}</p>
            )}
          </div>
        ))}
      </FormSection>

      <FormSection title="Việc con">
        {data.viecCon.length === 0 && <p className="ui-chu-phu">Chưa có việc con.</p>}
        <ul className="ui-ds-the">
          {data.viecCon.map((child) => (
            <li key={child.id} className="ui-the ui-the-gon">
              <a href={href(`cong-viec/${child.id}`)}>{child.so} — {child.tieuDe}</a>
              <span className="ui-chu-phu">{TASK_STATUS_LABELS[child.trangThai] ?? child.trangThai} · {child.phanTram}%</span>
            </li>
          ))}
        </ul>
      </FormSection>

      <FormSection title="Đối tượng liên kết">
        {data.lienKet.length === 0 && <p className="ui-chu-phu">Không gắn đối tượng.</p>}
        <ul className="ui-ds-the">
          {data.lienKet.map((link, index) => (
            <li key={`${link.loai}-${index}`} className="ui-the ui-the-gon">
              <span className="ui-chu-phu">{LINK_TYPE_LABELS[link.loai] ?? link.loai}</span>
              {link.moDuoc && link.duongDan ? <a href={href(link.duongDan)}>{link.nhan}</a> : <span>{link.nhan}</span>}
            </li>
          ))}
        </ul>
      </FormSection>

      {data.danhGia && (
        <FormSection title="Đánh giá">
          <p>Chất lượng: <strong>{data.danhGia.chatLuong}/5</strong></p>
          <p>Số ngày trễ: <strong>{data.danhGia.soNgayTre}</strong> · gia hạn {data.danhGia.soLanGiaHan} lần · trả lại {data.danhGia.soLanTraLai} lần</p>
          {data.danhGia.nhanXet && <p>{data.danhGia.nhanXet}</p>}
        </FormSection>
      )}

      <FormSection title="Dòng sự kiện">
        {data.suKien.length === 0 && <p className="ui-chu-phu">Chưa có sự kiện.</p>}
        <ul className="ui-ds-the">
          {data.suKien.map((event) => (
            <li key={event.id} className="ui-the ui-the-gon">
              <div className="ui-the-gon-dau">
                <strong>{EVENT_LABELS[event.loai] ?? event.loai}</strong>
                <span className="ui-chu-phu">{when(event.luc)}</span>
              </div>
              {event.noiDung && <p>{event.noiDung}</p>}
              {(files.get(event.id) ?? []).map((file) => (
                <Button key={file.id} variant="chu" onClick={() => void downloadFile(`/tep/${file.id}`, file.fileName)}>{file.fileName}</Button>
              ))}
            </li>
          ))}
        </ul>
      </FormSection>

      <Dialog open={dialog !== null} title={dialog ? DIALOG_TITLE[dialog] : ''} onClose={() => setDialog(null)} footer={<FormActions><Button onClick={() => void submit()} disabled={busy}>{busy ? 'Đang xử lý…' : 'Ghi'}</Button><Button variant="phu" onClick={() => setDialog(null)}>Đóng</Button></FormActions>}>
        {(dialog === 'tu-choi' || dialog === 'tra-lai' || dialog === 'tam-dung' || dialog === 'huy' || dialog === 'binh-luan' || dialog === 'gia-han' || dialog === 'gia-han-quyet') && (
          <TextArea label="Lý do" value={reason} onChange={(e) => setReason(e.target.value)} required />
        )}
        {dialog === 'cap-nhat' && (
          <>
            {data.cheDoTienDo === 'NHAP_TAY' && <TextInput label="Phần trăm" type="number" min={0} max={100} value={percent} onChange={(e) => setPercent(e.target.value)} required />}
            <TextArea label="Nội dung" value={note} onChange={(e) => setNote(e.target.value)} />
          </>
        )}
        {dialog === 'bao-xong' && (
          <>
            <TextArea label="Kết quả" value={result} onChange={(e) => setResult(e.target.value)} required={data.canDuyetKetQua} />
            {openItems.map((item) => (
              <TextInput key={item.id} label={`Lý do bỏ qua: ${item.noiDung}`} value={skips[item.id] ?? ''} onChange={(e) => setSkips({ ...skips, [item.id]: e.target.value })} />
            ))}
          </>
        )}
        {dialog === 'gia-han' && <DateInput label="Hạn mới" value={due} onChange={(e) => setDue(e.target.value)} required />}
        {dialog === 'duyet' && (
          <>
            <SelectInput label="Chất lượng" value={quality} onChange={(e) => setQuality(e.target.value)}>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </SelectInput>
            <TextArea label="Nhận xét" value={note} onChange={(e) => setNote(e.target.value)} />
          </>
        )}
        {dialog === 'gia-han-quyet' && (
          <CheckInput checked={agree} onChange={(e) => setAgree(e.target.checked)}>Đồng ý gia hạn</CheckInput>
        )}
        {dialog === 'chuyen' && (
          <PersonSearch duAnId={data.duAnId} exclude={[data.nguoiThucHien.id]} actions={[{ label: 'Chọn', onPick: (person) => setNextPerson(person.id) }]} />
        )}
        {dialog === 'chuyen' && nextPerson && <p>Đã chọn người nhận.</p>}
        {dialog === 'binh-luan' && data.duAnId && (
          <label className="ui-o">
            <span className="ui-o-nhan">Tệp</span>
            <input type="file" multiple onChange={(e) => setCommentFiles([...(e.target.files ?? [])])} />
          </label>
        )}
        {dialog === 'binh-luan' && !data.duAnId && <p className="ui-chu-phu">Việc không gắn dự án thì chưa đính kèm tệp được.</p>}
        {error && dialog && <Notice tone="loi">{error}</Notice>}
      </Dialog>
      <OverloadDialog warnings={overload} busy={busy} onConfirm={() => void reassign(true)} onClose={() => setOverload(null)} />
    </>
  );
}
