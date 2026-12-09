// M3-3 (docs/42 mục 5): lập và sửa biên bản nghiệm thu khi còn nháp, kéo khối lượng từ nhật ký đã xác nhận.
// Biên bản không có đơn giá. Cảnh báo lũy kế (vượt nhật ký, vượt hợp đồng) do máy chủ tính và hiện ở trang chi tiết sau khi lưu.
// GD-3 (docs/60 mục 3): biểu mẫu chia nhóm có tiêu đề (thẻ), nhãn trên ô, lỗi trong khung thông báo, nút lưu cố định cuối màn hình trên điện thoại.
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { ACCEPTANCE_TYPES, CONCLUSIONS, emptyForm, formFromRecord, pullFromDiary, toRecordPayload, TYPE_LABELS, type AcceptanceRecord, type RecordForm, type SuggestionRow } from '../acceptance/model';
import { errorText, Field, Status, useLoad } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, EmptyState, FormActions, Notice, PageHeader, Table } from '../components/ui';
import { flattenWbs, todayVietnam, type WbsNode } from '../diary/model';
import { formatQuantity, label } from '../format';
import { href } from '../router';
import { fieldQueue, isNetworkError, newSyncKey, rememberedOwner } from '../offline/field-queue';
import { goTo } from './CreateForms';
import { QualityAcceptanceWarnings } from './QualityNcr';

interface ContractOption {
  id: string;
  number: string;
}
interface BoqOption {
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
}
interface RequestOption {
  id: string;
  contractId: string;
  type: string;
  wbsNodeId: string | null;
  location: string | null;
  trangThai: string;
}

/** Lập biên bản mới của dự án (có thể từ một yêu cầu nghiệm thu). */
export function AcceptanceCreatePage({ projectId, requestId }: { projectId: string; requestId: string | null }) {
  const requests = useLoad(() => (requestId ? api.get<RequestOption[]>(`/du-an/${projectId}/nghiem-thu/yeu-cau`) : Promise.resolve([] as RequestOption[])), [projectId, requestId]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Nghiệm thu', href: href(`du-an/${projectId}/nghiem-thu`) }, { label: 'Lập biên bản' }]} />
      <PageHeader title="Lập biên bản nghiệm thu" />
      <Status state={requests}>
        {(list) => {
          const request = list.find((r) => r.id === requestId);
          const initial: RecordForm = { ...emptyForm(todayVietnam()), ...(request ? { hopDongId: request.contractId, yeuCauId: request.id, loai: request.type, hangMucId: request.wbsNodeId ?? '', viTri: request.location ?? '' } : {}) };
          return <RecordEditor projectId={projectId} recordId={null} initial={initial} revision={false} />;
        }}
      </Status>
    </section>
  );
}

/** Sửa biên bản còn nháp (kể cả phiên bản mới của biên bản đã ký, biên bản nghiệm thu lại). */
export function AcceptanceEditPage({ id }: { id: string }) {
  const record = useLoad(() => api.get<AcceptanceRecord>(`/nghiem-thu/bien-ban/${id}`), [id]);
  return (
    <section>
      <Status state={record}>
        {(r) => (
          <>
            <Breadcrumb items={[{ label: 'Nghiệm thu', href: href(`du-an/${r.projectId}/nghiem-thu`) }, { label: r.number, href: href(`nghiem-thu/${r.id}`) }, { label: 'Sửa' }]} />
            <PageHeader title={`Sửa biên bản nghiệm thu ${r.number}${r.version > 1 ? ` (phiên bản ${r.version})` : ''}`} />
            {r.status !== 'NHAP' ? (
              <Notice tone="loi">Biên bản không còn ở trạng thái nháp nên không sửa đè được. Biên bản đã ký thì lập phiên bản mới ở trang chi tiết.</Notice>
            ) : (
              <RecordEditor projectId={r.projectId} recordId={r.id} initial={formFromRecord(r)} revision={r.previousVersionId !== null} />
            )}
          </>
        )}
      </Status>
    </section>
  );
}

export function RecordEditor({ projectId, recordId, initial, revision }: { projectId: string; recordId: string | null; initial: RecordForm; revision: boolean }) {
  const [f, setF] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<RecordForm>) => setF((old) => ({ ...old, ...change }));
  const contracts = useLoad(() => api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`), [projectId]);
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`), [projectId]);
  const contractId = f.hopDongId || contracts.data?.[0]?.id || '';
  useEffect(() => {
    if (!f.hopDongId && contractId) setF((old) => ({ ...old, hopDongId: contractId }));
  }, [f.hopDongId, contractId]);
  const boq = useLoad(() => (contractId ? api.get<{ dong: BoqOption[] }>(`/hop-dong/${contractId}/boq?ngay=${f.ngay}`) : Promise.resolve({ dong: [] })), [contractId, f.ngay]);
  const internals = useLoad(
    () => api.get<{ id: string; number: string; contractId: string; status: string; conclusion: string | null }[]>(`/du-an/${projectId}/nghiem-thu/bien-ban?loai=NOI_BO`),
    [projectId],
  );
  const [syncKey] = useState(newSyncKey);
  const [queuedNote, setQueuedNote] = useState<string | null>(null);
  const lines = boq.data?.dong ?? [];
  const lineOf = (key: string) => lines.find((l) => l.lineKey === key);
  const setLine = (index: number, change: Partial<RecordForm['dong'][number]>) => set({ dong: f.dong.map((l, i) => (i === index ? { ...l, ...change } : l)) });

  const pull = async () => {
    setError(null);
    setNotice(null);
    if (!contractId) return setError('Hãy chọn hợp đồng.');
    try {
      const data = await api.get<{ dong: SuggestionRow[] }>(`/hop-dong/${contractId}/nghiem-thu/goi-y?denNgay=${f.ngay}`);
      const result = pullFromDiary(f.dong, data.dong);
      set({ dong: result.dong });
      setNotice(result.them ? `Đã thêm ${result.them} dòng từ nhật ký đã xác nhận chưa nghiệm thu. Hãy rà lại khối lượng trước khi lưu.` : 'Không còn khối lượng nào trong nhật ký đã xác nhận mà chưa nghiệm thu.');
    } catch (e) {
      setError(errorText(e));
    }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const payload = toRecordPayload({ ...f, hopDongId: contractId }, recordId === null);
      const hold = () => {
        const ownerId = rememberedOwner();
        if (!ownerId) throw new Error('Mất mạng và chưa biết người đăng nhập nên chưa lưu biên bản trong máy được.');
        fieldQueue.enqueue({
          khoaDongBo: syncKey,
          loai: 'NGHIEM_THU',
          nguoiLapId: ownerId,
          duAnId: projectId,
          duongDan: `/du-an/${projectId}/nghiem-thu/bien-ban`,
          tieuDe: `Biên bản ${f.so || '(chưa số)'}`,
          noiDung: { ...payload, khoaDongBo: syncKey },
        });
        setQueuedNote('Đã lưu biên bản trong máy. Thanh đồng bộ sẽ gửi khi có mạng. Nếu trùng số, chọn ghi đè hoặc đổi số ở đó.');
      };
      if (recordId === null && typeof navigator !== 'undefined' && navigator.onLine === false) {
        hold();
        return;
      }
      try {
        const saved = recordId === null ? await api.post<{ id: string }>(`/du-an/${projectId}/nghiem-thu/bien-ban`, { ...payload, khoaDongBo: syncKey }) : await api.put<{ id: string }>(`/nghiem-thu/bien-ban/${recordId}`, payload);
        goTo(`nghiem-thu/${saved.id}`);
      } catch (error) {
        if (recordId === null && isNetworkError(error)) {
          hold();
          return;
        }
        throw error;
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} aria-label="Biên bản nghiệm thu">
      {recordId === null && <Notice passive>Mất mạng thì biên bản được giữ trong máy và tự gửi khi có mạng. Trạng thái nằm ở thanh đồng bộ.</Notice>}
      {queuedNote && <Notice>{queuedNote}</Notice>}
      <Card title="Thông tin chung">
      <div className="ui-luoi-o">
        <Field label="Hợp đồng">
          <select value={contractId} disabled={recordId !== null} onChange={(e) => set({ hopDongId: e.target.value, dong: [] })}>
            {(contracts.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.number}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Loại nghiệm thu">
          <select value={f.loai} onChange={(e) => set({ loai: e.target.value })}>
            {ACCEPTANCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Số biên bản">
          <input value={f.so} disabled={revision} onChange={(e) => set({ so: e.target.value })} required />
        </Field>
        <Field label="Ngày nghiệm thu">
          <input type="date" value={f.ngay} max={todayVietnam()} onChange={(e) => e.target.value && set({ ngay: e.target.value })} required />
        </Field>
        <Field label="Hạng mục">
          <select value={f.hangMucId} onChange={(e) => set({ hangMucId: e.target.value })}>
            <option value="">— không chọn —</option>
            {flattenWbs(wbs.data ?? []).map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Vị trí">
          <input value={f.viTri} onChange={(e) => set({ viTri: e.target.value })} />
        </Field>
      </div>
      {revision && <p className="ui-chu-phu ui-chu-nho">Đây là phiên bản mới của biên bản đã ký nên giữ nguyên số biên bản.</p>}
      </Card>

      <Card title="Căn cứ nghiệm thu">
      <div className="ui-luoi-o">
        <Field label="Bản vẽ">
          <input value={f.banVe} onChange={(e) => set({ banVe: e.target.value })} />
        </Field>
        <Field label="Tiêu chuẩn, quy chuẩn">
          <input value={f.tieuChuan} onChange={(e) => set({ tieuChuan: e.target.value })} />
        </Field>
        <Field label="Kết quả thí nghiệm">
          <input value={f.thiNghiem} onChange={(e) => set({ thiNghiem: e.target.value })} />
        </Field>
        <Field label="Chứng chỉ vật liệu">
          <input value={f.chungChiVatLieu} onChange={(e) => set({ chungChiVatLieu: e.target.value })} />
        </Field>
        {f.loai !== 'NOI_BO' && (
          <Field label="Biên bản nghiệm thu nội bộ làm căn cứ">
            <select value={f.bienBanNoiBoId} onChange={(e) => set({ bienBanNoiBoId: e.target.value })}>
              <option value="">— không chọn —</option>
              {(internals.data ?? [])
                .filter((r) => r.contractId === contractId && r.status !== 'HUY')
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.number} ({label(r.status).toLowerCase()}
                    {r.conclusion ? `, ${label(r.conclusion).toLowerCase()}` : ''})
                  </option>
                ))}
            </select>
          </Field>
        )}
      </div>
      {f.nhatKyIds.length > 0 && <p className="ui-chu-phu ui-chu-nho">Biên bản đang lấy {f.nhatKyIds.length} nhật ký đã xác nhận làm căn cứ.</p>}
      </Card>

      <Card title="Khối lượng nghiệm thu đợt này">
      <div className="ui-thanh">
        <Button variant="phu" onClick={pull}>
          Kéo khối lượng từ nhật ký
        </Button>
        <Button variant="phu" onClick={() => set({ dong: [...f.dong, { dongBoqKey: '', khoiLuong: '', ghiChu: '' }] })}>
          Thêm dòng
        </Button>
      </div>
      {notice && (
        <Notice>{notice}</Notice>
      )}
      {f.dong.length === 0 ? (
        <EmptyState title="Chưa có dòng khối lượng." hint="Bấm “Kéo khối lượng từ nhật ký” hoặc “Thêm dòng”." />
      ) : (
        <Table aria-label="Dòng khối lượng nghiệm thu">
            <thead>
              <tr>
                <th>Dòng BOQ</th>
                <th>Đơn vị</th>
                <th className="num">Khối lượng đợt này</th>
                <th>Ghi chú</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {f.dong.map((l, i) => (
                <tr key={i}>
                  <td>
                    <select aria-label={`Dòng BOQ ${i + 1}`} value={l.dongBoqKey} onChange={(e) => setLine(i, { dongBoqKey: e.target.value })}>
                      <option value="">— chọn dòng BOQ —</option>
                      {l.dongBoqKey && !lineOf(l.dongBoqKey) && <option value={l.dongBoqKey}>(dòng không có trong phiên bản hợp đồng tại ngày này)</option>}
                      {lines.map((b) => (
                        <option key={b.lineKey} value={b.lineKey}>
                          {[b.code, b.description].filter(Boolean).join(' — ')}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>{lineOf(l.dongBoqKey)?.unit ?? '—'}</td>
                  <td className="num">
                    <input aria-label={`Khối lượng ${i + 1}`} inputMode="decimal" value={l.khoiLuong} onChange={(e) => setLine(i, { khoiLuong: e.target.value })} />
                  </td>
                  <td>
                    <input aria-label={`Ghi chú ${i + 1}`} value={l.ghiChu} onChange={(e) => setLine(i, { ghiChu: e.target.value })} />
                  </td>
                  <td>
                    <Button variant="phu" small aria-label={`Xóa dòng ${i + 1}`} onClick={() => set({ dong: f.dong.filter((_, j) => j !== i) })}>
                      Xóa
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
      )}
      <p className="ui-chu-phu ui-chu-nho">Khối lượng viết kiểu Việt Nam, ví dụ {formatQuantity('12.5000')}. Máy chủ sẽ cảnh báo nếu lũy kế nghiệm thu vượt nhật ký đã xác nhận hoặc vượt hợp đồng (không chặn lưu).</p>
      </Card>

      <Card title="Kết luận">
      <div className="ui-luoi-o">
        <Field label="Kết luận">
          <select value={f.ketLuan} onChange={(e) => set({ ketLuan: e.target.value })}>
            <option value="">— chưa kết luận —</option>
            {CONCLUSIONS.map((c) => (
              <option key={c} value={c}>
                {label(c)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tồn tại cần sửa">
          <textarea rows={2} value={f.tonTai} onChange={(e) => set({ tonTai: e.target.value })} />
        </Field>
        <Field label="Hạn sửa tồn tại">
          <input type="date" value={f.hanSuaTonTai} onChange={(e) => set({ hanSuaTonTai: e.target.value })} />
        </Field>
      </div>
      </Card>

      <QualityAcceptanceWarnings projectId={projectId} hangMucId={f.hangMucId} boqKeys={f.dong.map((line) => line.dongBoqKey)} viTri={f.viTri} />
      {error && <Notice tone="loi">{error}</Notice>}
      <FormActions>
        <Button type="submit" disabled={busy}>
          {busy ? 'Đang lưu…' : 'Lưu nháp'}
        </Button>
        <ButtonLink variant="phu" href={href(recordId ? `nghiem-thu/${recordId}` : `du-an/${projectId}/nghiem-thu`)}>
          Thôi
        </ButtonLink>
      </FormActions>
    </form>
  );
}
