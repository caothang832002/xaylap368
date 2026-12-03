// M11-5 (docs/47 mục 6.1, 6.5): lập nhanh một thay đổi hợp đồng — dùng được trên điện thoại ở công trường. Chỉ huy trưởng (quyền
// THAY_DOI_LAP_NHAP) lập đề xuất phát sinh hoặc gia hạn: tiêu đề, mô tả, ảnh, căn cứ (phiếu hỏi đáp, sự việc nhật ký, lệnh dừng), dòng
// khối lượng không bắt buộc; lưu NHÁP để phòng hợp đồng hoàn thiện, trình duyệt. Phòng hợp đồng (THAY_DOI_LAP) dùng cùng form này, có
// thêm loại điều chỉnh giá.
// - PL-25 (CHUA-DOI-CHIEU): form không cho nhập đơn giá — dòng chọn từ BOQ lấy đơn giá hợp đồng ở máy chủ; công việc mới, đơn giá khác
//   và căn cứ đơn giá do người hoàn thiện ghi ở thẻ Dòng của thay đổi. Giao diện không tính tiền.
// - PL-27 (CHUA-DOI-CHIEU): tổng ngày dừng chỉ để tham khảo; phần mềm không đề xuất số ngày gia hạn.
// - PL-30 (CHUA-DOI-CHIEU): hạn thông báo do máy chủ tính theo số ngày khai ở hợp đồng.
// M11-5b (docs/47 mục 6.5): lưu được khi MẤT MẠNG — danh mục (hợp đồng, căn cứ, BOQ) lấy bản đã lưu trong máy; bấm lưu thì nháp và
// ảnh vào hàng đợi trong máy (changes/queue.ts, dùng lại hạ tầng của nhật ký) rồi gửi ngay; không kết nối được thì giữ lại, tự gửi khi
// có mạng. Mỗi lần lập một khóa đồng bộ nên gửi lại không lập trùng. Máy chủ từ chối thì báo lỗi cạnh nút như cũ, không giữ trong máy.
// Bố cục theo docs/60: nhãn trên ô, nút lưu trong thanh cố định cuối màn hình trên điện thoại, vùng bấm ≥ 44px (bộ thành phần chung).
import { useEffect, useMemo, useState } from 'react';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, CheckInput, DateInput, EmptyState, Field, FormActions, Notice, PageHeader, SelectInput, TextArea, TextInput } from '../components/ui';
import { EvidenceBanner, readEvidencePrefill } from '../chat/evidence-prefill';
import { basisOptions, KIND_LABELS, ORIGIN_LABELS, sourceKey, toHeaderPayload, toLinesPayload, todayInput, emptyLine, type BasisEvents, type BoqOption, type ChangeKind, type OpenLeads } from '../changes/model';
import { changeQueue, type ChangeQueue } from '../changes/queue';
import { cachedGet } from '../diary/cache';
import { newSyncKey } from '../diary/model';
import { formatQuantity, label } from '../format';
import { href } from '../router';
import { PendingChangeDrafts } from './ChangeDrafts';
import { goTo } from './CreateForms';

interface ContractOption {
  id: string;
  number: string;
  direction: string;
}

interface QuickLine {
  dongBoqKey: string;
  khoiLuong: string;
}

interface Saved {
  /** Đang mất mạng: nháp mới nằm trong máy, chưa có mã và số hiệu. */
  choGui: boolean;
  id: string;
  so: string;
  /** Tên các ảnh chưa tải lên được (nháp đã lưu; đính kèm lại ở thẻ Tệp). */
  anhLoi: string[];
  soAnh: number;
}

export function ChangeCreatePage({ projectId, presetKind, presetId, queue = changeQueue }: { projectId: string; presetKind: string | null; presetId: string | null; queue?: ChangeQueue }) {
  const project = useLoad(() => cachedGet<{ code: string; name: string }>(`/du-an/${projectId}`), [projectId]);
  const contracts = useLoad(() => cachedGet<ContractOption[]>(`/du-an/${projectId}/hop-dong`), [projectId]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Thay đổi hợp đồng', href: href(`du-an/${projectId}/thay-doi`) }, { label: 'Lập thay đổi' }]} />
      <PageHeader title="Lập thay đổi hợp đồng">
        <p className="ui-chu-phu">Ghi nhanh từ công trường rồi lưu nháp; phòng hợp đồng hoàn thiện dòng, đơn giá và trình duyệt.</p>
      </PageHeader>
      <Status state={contracts}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title="Dự án chưa có hợp đồng." hint="Lập hợp đồng trước, rồi mới lập thay đổi của hợp đồng." />
          ) : (
            <CreateForm projectId={projectId} queue={queue} contracts={list} presetContract={presetKind === 'hop-dong' ? presetId : null} presetSource={presetKind && presetKind !== 'hop-dong' && presetId ? sourceKey({ loai: presetKind, banGhiId: presetId }) : null} />
          )
        }
      </Status>
    </section>
  );
}

function CreateForm({ projectId, queue, contracts, presetContract, presetSource }: { projectId: string; queue: ChangeQueue; contracts: ContractOption[]; presetContract: string | null; presetSource: string | null }) {
  // Thông tin người dùng lấy bản lưu trong máy khi mất mạng: cần mã người lập để gắn nháp, và quyền để biết có loại điều chỉnh giá không.
  const me = useLoad(() => cachedGet<Me & { id: string }>('/toi'), []);
  const canFull = me.data ? canDo(me.data, 'THAY_DOI_LAP', projectId) : true;
  const syncKey = useMemo(() => newSyncKey(), []);
  const [contractId, setContractId] = useState(() => contracts.find((c) => c.id === presetContract)?.id ?? contracts.find((c) => c.direction === 'NHAN_THAU')?.id ?? contracts[0].id);
  // Đầu mối là lệnh dừng thì thường dẫn tới gia hạn; còn lại mặc định là phát sinh.
  const [kind, setKind] = useState<ChangeKind>(presetSource?.startsWith('LENH_DUNG:') ? 'GIA_HAN' : 'PHAT_SINH');
  const [evidencePrefill] = useState(() => readEvidencePrefill('THAY_DOI_HOP_DONG', projectId));
  const [form, setForm] = useState({ tieuDe: evidencePrefill?.tieuDe ?? '', moTa: evidencePrefill?.noiDung ?? '', nguonGoc: 'DIEU_KIEN_HIEN_TRUONG', ngaySuViec: todayInput() });
  const [sources, setSources] = useState<string[]>(presetSource ? [presetSource] : []);
  const [lines, setLines] = useState<QuickLine[]>([]);
  const [photos, setPhotos] = useState<File[]>([]);
  const [pickerRound, setPickerRound] = useState(0);
  const [saved, setSaved] = useState<Saved | null>(null);
  const events = useLoad(() => cachedGet<BasisEvents>(`/hop-dong/${contractId}/thay-doi/su-kien-can-cu`), [contractId]);
  const leads = useLoad(() => cachedGet<OpenLeads>(`/du-an/${projectId}/thay-doi/dau-moi`), [projectId]);
  const boq = useLoad(() => cachedGet<{ dong: BoqOption[] }>(`/hop-dong/${contractId}/boq`), [contractId]);
  const set = (change: Partial<typeof form>) => setForm((old) => ({ ...old, ...change }));
  const setLine = (i: number, change: Partial<QuickLine>) => setLines((old) => old.map((l, j) => (j === i ? { ...l, ...change } : l)));
  // Đổi hợp đồng thì dòng đã chọn không còn đúng BOQ.
  useEffect(() => setLines([]), [contractId]);

  const kinds: ChangeKind[] = canFull ? ['PHAT_SINH', 'GIA_HAN', 'DIEU_CHINH_GIA'] : ['PHAT_SINH', 'GIA_HAN'];
  const options = basisOptions(events.data, leads.data);
  const boqLines = boq.data?.dong ?? [];
  // Đơn giá giao thầu bị che: máy chủ không cho người này ghi dòng của hợp đồng giao thầu (docs/47 mục 5).
  const pricesHidden = boqLines.some((l) => l.daCheDonGia);

  if (saved?.choGui) {
    return (
      <>
        <Card title="Đã lưu trong máy, chờ có mạng">
          <Notice tone="cho">
            Chưa kết nối được máy chủ. Nháp "{form.tieuDe.trim()}"{saved.soAnh > 0 ? ` cùng ${saved.soAnh} ảnh` : ''} đã lưu trong máy này và sẽ tự gửi khi có mạng. Nháp chưa có số hiệu; phòng hợp đồng chỉ thấy sau khi máy chủ nhận.
          </Notice>
          <div className="ui-thanh">
            <ButtonLink variant="phu" href={href(`du-an/${projectId}/thay-doi`)}>
              Về sổ thay đổi
            </ButtonLink>
          </div>
        </Card>
        <PendingChangeDrafts projectId={projectId} queue={queue} />
      </>
    );
  }
  if (saved) {
    return (
      <Card title={`Đã lưu nháp ${saved.so}`}>
        <Notice tone={saved.anhLoi.length ? 'cho' : 'dat'}>
          Đã lưu nháp thay đổi {saved.so}
          {saved.soAnh > 0 ? `, tải lên ${saved.soAnh - saved.anhLoi.length}/${saved.soAnh} ảnh` : ''}. Nháp chưa được trình duyệt: phòng hợp đồng sẽ hoàn thiện dòng, đơn giá rồi trình.
          {saved.anhLoi.length > 0 && ` Chưa tải lên được: ${saved.anhLoi.join(', ')} — mở nháp, vào thẻ Tệp để đính kèm lại.`}
        </Notice>
        <div className="ui-thanh">
          <ButtonLink href={href(`thay-doi/${saved.id}`)}>Mở nháp {saved.so}</ButtonLink>
          <ButtonLink variant="phu" href={href(`du-an/${projectId}/thay-doi`)}>
            Về sổ thay đổi
          </ButtonLink>
        </div>
      </Card>
    );
  }

  const save = async (): Promise<Saved> => {
    const body: Record<string, unknown> = { loai: kind, ...toHeaderPayload(form, sources) };
    if (kind === 'PHAT_SINH' && lines.length > 0) body.dong = toLinesPayload(lines.map((l) => ({ ...emptyLine(false), ...l })));
    const owner = me.data?.id;
    if (!owner) throw new Error('Chưa tải được thông tin đăng nhập nên chưa lưu được. Hãy thử lại khi có mạng.');
    // Nháp và ảnh vào hàng đợi trong máy trước, rồi gửi ngay. Ảnh nào máy chủ từ chối thì báo tên, không lập lại nháp (tránh trùng).
    await queue.add({ khoaDongBo: syncKey, nguoiLapId: owner, duAnId: projectId, hopDongId: contractId, soHopDong: contracts.find((c) => c.id === contractId)?.number ?? '', loai: kind, tieuDe: form.tieuDe.trim(), than: body }, photos);
    let outcome = (await queue.sync(owner)).find((o) => o.khoaDongBo === syncKey);
    // Một lượt gửi khác đang chạy dở (tự gửi khi có mạng) có thể chưa gồm nháp này: gửi thêm một lượt.
    if (!outcome && queue.get(syncKey)) outcome = (await queue.sync(owner)).find((o) => o.khoaDongBo === syncKey);
    if (outcome?.ketQua === 'DA_GUI') return { choGui: false, id: outcome.thayDoiId, so: outcome.so, anhLoi: outcome.anhLoi, soAnh: outcome.soAnh };
    if (outcome?.ketQua === 'LOI') {
      // Máy chủ từ chối (thiếu quyền, dữ liệu sai): không giữ trong máy; người lập sửa rồi lưu lại.
      await queue.remove(syncKey);
      throw new Error(outcome.thongBao);
    }
    return { choGui: true, id: '', so: '', anhLoi: [], soAnh: photos.length };
  };

  return (
    <form onSubmit={(e) => e.preventDefault()} aria-label="Lập thay đổi hợp đồng">
      <EvidenceBanner prefill={evidencePrefill} />
      <Card title="Thông tin">
        <div className="ui-luoi-o">
          <SelectInput label="Hợp đồng" required value={contractId} onChange={(e) => setContractId(e.target.value)}>
            {contracts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.number} ({label(c.direction).toLowerCase()})
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Loại thay đổi" required value={kind} onChange={(e) => setKind(e.target.value as ChangeKind)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </SelectInput>
          <TextInput label="Tiêu đề" required maxLength={300} value={form.tieuDe} onChange={(e) => set({ tieuDe: e.target.value })} />
          <SelectInput label="Nguồn gốc" required value={form.nguonGoc} onChange={(e) => set({ nguonGoc: e.target.value })}>
            {Object.entries(ORIGIN_LABELS).map(([code, text]) => (
              <option key={code} value={code}>
                {text}
              </option>
            ))}
          </SelectInput>
          <DateInput label="Ngày xảy ra sự việc" required max={todayInput()} value={form.ngaySuViec} onChange={(e) => set({ ngaySuViec: e.target.value })} hint="Hạn thông báo với bên giao thầu tính từ ngày này theo số ngày khai ở hợp đồng." />
          <TextArea label="Mô tả" rows={4} maxLength={4000} value={form.moTa} onChange={(e) => set({ moTa: e.target.value })} hint="Việc gì xảy ra, ở đâu, ảnh hưởng thế nào." />
        </div>
      </Card>

      <Card title="Ảnh hiện trường">
        <Field label="Chụp hoặc chọn ảnh" hint="Ảnh được đính kèm vào nháp sau khi lưu.">
          {/* key đổi sau mỗi lần chọn để chọn tiếp được ảnh khác */}
          <input
            key={pickerRound}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])];
              if (picked.length === 0) return;
              setPhotos((old) => [...old, ...picked]);
              setPickerRound((n) => n + 1);
            }}
          />
        </Field>
        {photos.length > 0 && (
          <ul className="ui-ds-gon" aria-label="Ảnh đã chọn">
            {photos.map((p, i) => (
              <li key={`${p.name}-${i}`}>
                {p.name}{' '}
                <Button variant="phu" small onClick={() => setPhotos((old) => old.filter((_, j) => j !== i))}>
                  Bỏ ảnh {i + 1}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Căn cứ">
        {kind === 'GIA_HAN' && (
          <Notice passive tone="cho">
            Gia hạn không có căn cứ nào sẽ bị cảnh báo khi trình duyệt (quy tắc PL-27-CAN-CU-GIA-HAN, CHUA-DOI-CHIEU — chỉ cảnh báo).
            {events.data ? ` Tổng số ngày dừng theo các lệnh dừng của dự án: ${events.data.tongNgayDungThamKhao} ngày — chỉ để tham khảo, phần mềm không đề xuất số ngày gia hạn.` : ''}
          </Notice>
        )}
        {options.length === 0 ? (
          <p className="ui-chu-phu">{events.loading || leads.loading ? 'Đang tải danh sách căn cứ…' : 'Dự án chưa có phiếu hỏi đáp, sự việc nhật ký hay lệnh dừng nào để chọn làm căn cứ.'}</p>
        ) : (
          <div role="group" aria-label="Chọn căn cứ">
            {options.map((o) => (
              <CheckInput key={o.key} checked={sources.includes(o.key)} onChange={(e) => setSources((old) => (e.target.checked ? [...old, o.key] : old.filter((k) => k !== o.key)))}>
                {o.nhan}
              </CheckInput>
            ))}
          </div>
        )}
      </Card>

      {kind === 'PHAT_SINH' && (
        <Card title="Dòng khối lượng (không bắt buộc)">
          {pricesHidden ? (
            <p className="ui-chu-phu">Bạn không được xem đơn giá giao thầu nên không ghi dòng khối lượng cho hợp đồng này; hãy ghi khối lượng trong phần mô tả để phòng hợp đồng nhập.</p>
          ) : boqLines.length === 0 ? (
            <p className="ui-chu-phu">{boq.loading ? 'Đang tải BOQ…' : 'Hợp đồng chưa có BOQ ở phiên bản hiệu lực; ghi khối lượng trong phần mô tả.'}</p>
          ) : (
            <div className="ui-dong-lap">
              <p className="ui-chu-phu ui-chu-nho">Chọn dòng BOQ có sẵn và khối lượng tăng (+) hoặc giảm (−). Đơn giá lấy theo hợp đồng; công việc mới chưa có trong BOQ thì ghi ở phần mô tả, phòng hợp đồng sẽ thêm dòng và căn cứ đơn giá.</p>
              {lines.map((l, i) => {
                const chosen = boqLines.find((b) => b.lineKey === l.dongBoqKey);
                return (
                  <div key={i} className="ui-luoi-o">
                    <SelectInput label={`Dòng BOQ ${i + 1}`} value={l.dongBoqKey} onChange={(e) => setLine(i, { dongBoqKey: e.target.value })}>
                      <option value="">Chọn dòng BOQ</option>
                      {boqLines.map((b) => (
                        <option key={b.lineKey} value={b.lineKey}>
                          {b.code ? `${b.code} — ` : ''}
                          {b.description}
                        </option>
                      ))}
                    </SelectInput>
                    <TextInput label={`Khối lượng tăng giảm ${i + 1}`} inputMode="decimal" value={l.khoiLuong} onChange={(e) => setLine(i, { khoiLuong: e.target.value })} hint={chosen ? `Hợp đồng: ${formatQuantity(chosen.quantity)} ${chosen.unit ?? ''}`.trim() : 'Ví dụ 12,5 hoặc -3'} />
                    <Button variant="phu" onClick={() => setLines((old) => old.filter((_, j) => j !== i))}>
                      Bỏ dòng {i + 1}
                    </Button>
                  </div>
                );
              })}
              <Button variant="phu" onClick={() => setLines((old) => [...old, { dongBoqKey: '', khoiLuong: '' }])}>
                Thêm dòng khối lượng
              </Button>
            </div>
          )}
        </Card>
      )}
      {kind !== 'PHAT_SINH' && <p className="ui-chu-phu ui-chu-nho">{kind === 'GIA_HAN' ? 'Số ngày gia hạn theo từng mốc hợp đồng' : 'Dòng điều chỉnh giá'} do phòng hợp đồng nhập khi hoàn thiện nháp.</p>}

      <FormActions>
        <ActionButton
          action={save}
          onDone={(result) => {
            const done = result as Saved;
            // Phòng hợp đồng đi thẳng tới thẻ Dòng để hoàn thiện; chỉ huy trưởng ở lại xem lời báo đã lưu nháp.
            if (canFull && !done.choGui && done.anhLoi.length === 0) goTo(`thay-doi/${done.id}/dong`);
            else setSaved(done);
          }}
        >
          Lưu nháp
        </ActionButton>
        <ButtonLink variant="phu" href={href(`du-an/${projectId}/thay-doi`)}>
          Hủy bỏ
        </ButtonLink>
      </FormActions>
    </form>
  );
}
