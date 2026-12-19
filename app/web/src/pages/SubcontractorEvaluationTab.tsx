// M31-9 (docs/64 mục 6.4, 4.6; kiểm thử M31 số 10, 15 — phần giao diện): thẻ "Đánh giá" trong chi tiết hợp đồng giao thầu.
// QUY CHẾ NỘI BỘ CỦA 368, không phải quy định pháp luật; kết quả không tự ảnh hưởng thanh toán, giữ lại, bảo lãnh.
// - Danh sách bản đánh giá theo kỳ; lập bản (định kỳ theo nhãn kỳ, hoặc khi kết thúc hợp đồng).
// - Bản đánh giá: bảng tiêu chí (trọng số gốc → trọng số dùng, chỉ số chụp — bấm ra danh sách bản ghi, điểm máy tính, điểm điều chỉnh có lý do,
//   điểm nhập tay), điểm tổng, xếp loại, nhận xét, đề xuất, khung Luồng duyệt M14. Giao diện KHÔNG tự tính điểm, chia trọng số hay xếp loại.
// - Tiêu chí "chưa có số liệu": ghi rõ bị bỏ và trọng số sau chia lại do máy chủ trả.
// - Người lập, người trình không thấy nút Duyệt (máy chủ vẫn chặn — IAM-02). Lỗi máy chủ hiện nguyên văn cạnh nút.
import { useLayoutEffect, useState } from 'react';
import { api } from '../api';
import { ApprovalFlow } from '../approvals/ApprovalFlow';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import { Button, Card, Dialog, EmptyState, Kpi, KpiRow, Notice, SelectInput, StatusBadge, Table, TextArea, TextInput } from '../components/ui';
import { formatDate } from '../format';
import {
  countsText, draftProblems, editPayload, EVAL_STATUS_LABELS, EVAL_STATUS_TONES, EVAL_TYPE_LABELS, lineDraft, NOTE_INTERNAL, RECOMMENDATION_LABELS, RECORD_KIND_LABELS, scoreText,
  weightText, CRITERION_GROUP_LABELS, CRITERION_KIND_LABELS, type EvalDetail, type EvalLine, type EvalRecords, type EvalSummary, type LineDraft,
} from '../quality/eval-model';
import { GradeBadge } from '../quality/EvalWidgets';

export function ContractEvaluationTab({ contractId, projectId }: { contractId: string; projectId: string }) {
  const list = useLoad(() => api.get<EvalSummary[]>(`/hop-dong/${contractId}/danh-gia-thau-phu`), [contractId]);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canCreate = me.data ? canDo(me.data, 'THAU_PHU_DANH_GIA', projectId) : true;
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  if (openId) {
    return (
      <EvaluationView
        id={openId}
        projectId={projectId}
        onBack={() => {
          setOpenId(null);
          list.reload();
        }}
      />
    );
  }
  return (
    <>
      <Notice tone="tin" passive>
        {NOTE_INTERNAL}
      </Notice>
      <Card title="Bản đánh giá nhà thầu phụ" actions={canCreate ? <Button onClick={() => setCreating(true)}>Lập bản đánh giá</Button> : undefined}>
        <Status state={list}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState title="Hợp đồng này chưa có bản đánh giá nào." hint="Bản nháp được sinh tự động đầu mỗi kỳ; có thể lập bản khi kết thúc hợp đồng hoặc lập tay cho một kỳ." />
            ) : (
              <Table aria-label="Các bản đánh giá của hợp đồng">
                <thead>
                  <tr>
                    <th>Kỳ</th>
                    <th>Loại</th>
                    <th>Khoảng ngày</th>
                    <th>Trạng thái</th>
                    <th className="num">Điểm tổng</th>
                    <th>Xếp loại</th>
                    <th>Đề xuất</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.ky ?? 'Kết thúc hợp đồng'}
                        {r.tuDong && <div className="ui-chu-phu ui-chu-nho">máy sinh nháp</div>}
                      </td>
                      <td>{EVAL_TYPE_LABELS[r.loai] ?? r.loai}</td>
                      <td className="ui-khong-xuong-dong">
                        {formatDate(r.tuNgay)} – {formatDate(r.denNgay)}
                      </td>
                      <td>
                        <StatusBadge tone={EVAL_STATUS_TONES[r.trangThai] ?? 'nhap'}>{EVAL_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge>
                      </td>
                      <td className="num">{scoreText(r.diemTong)}</td>
                      <td>
                        <GradeBadge grade={r.xepLoai} />
                      </td>
                      <td>{r.deXuat ? RECOMMENDATION_LABELS[r.deXuat] ?? r.deXuat : '—'}</td>
                      <td>
                        <Button variant="phu" small onClick={() => setOpenId(r.id)}>
                          Mở bản {r.ky ?? 'kết thúc hợp đồng'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )
          }
        </Status>
      </Card>
      {creating && (
        <CreateDialog
          contractId={contractId}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            list.reload();
            setOpenId(id);
          }}
        />
      )}
    </>
  );
}

function CreateDialog({ contractId, onClose, onCreated }: { contractId: string; onClose: () => void; onCreated: (id: string) => void }) {
  const [loai, setLoai] = useState('DINH_KY');
  const [ky, setKy] = useState('');
  return (
    <Dialog open title="Lập bản đánh giá thầu phụ" onClose={onClose}>
      <form onSubmit={(e) => e.preventDefault()} aria-label="Lập bản đánh giá thầu phụ">
        <SelectInput label="Loại đánh giá" value={loai} onChange={(e) => setLoai(e.target.value)}>
          {Object.entries(EVAL_TYPE_LABELS).map(([code, text]) => (
            <option key={code} value={code}>
              {text}
            </option>
          ))}
        </SelectInput>
        {loai === 'DINH_KY' && <TextInput label="Kỳ đánh giá" required value={ky} onChange={(e) => setKy(e.target.value)} hint="Quý: 2026-Q4 · tháng: 2026-11 · năm: 2026 (theo kỳ trong cấu hình)." />}
        <div className="ui-thanh">
          <ActionButton action={() => api.post<EvalDetail>(`/hop-dong/${contractId}/danh-gia-thau-phu`, loai === 'DINH_KY' ? { loai, ky: ky.trim() } : { loai })} onDone={(r) => onCreated((r as EvalDetail).id)}>
            Lập bản
          </ActionButton>
          <Button variant="phu" onClick={onClose}>
            Đóng
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ------------------------------------------------------------ Bản đánh giá

function EvaluationView({ id, projectId, onBack }: { id: string; projectId: string; onBack: () => void }) {
  const state = useLoad(() => api.get<EvalDetail>(`/danh-gia-thau-phu/${id}`), [id]);
  const me = useLoad(() => api.get<Me & { id?: string }>('/toi'), []);
  return (
    <>
      <div className="ui-thanh">
        <Button variant="phu" onClick={onBack}>
          ← Về danh sách đánh giá
        </Button>
      </div>
      <Status state={state}>{(d) => <EvaluationBody d={d} projectId={projectId} me={me.data} reload={state.reload} />}</Status>
    </>
  );
}

function EvaluationBody({ d, projectId, me, reload }: { d: EvalDetail; projectId: string; me: (Me & { id?: string }) | null; reload: () => void }) {
  const editable = d.trangThai === 'NHAP' || d.trangThai === 'TRA_LAI';
  const canEvaluate = me ? canDo(me, 'THAU_PHU_DANH_GIA', projectId) : true;
  const [drafts, setDrafts] = useState<Record<string, LineDraft>>({});
  const [comment, setComment] = useState('');
  const [recommendation, setRecommendation] = useState('');
  const [records, setRecords] = useState<EvalLine | null>(null);
  const [dialog, setDialog] = useState<'tra-lai' | 'rut-trinh' | null>(null);
  // Nạp giá trị trước khi bảng hiện ra: dùng useEffect thì số vừa gõ ngay lúc bảng hiện có thể bị ghi đè (máy chậm).
  useLayoutEffect(() => {
    setDrafts(Object.fromEntries(d.dong.map((l) => [l.id, lineDraft(l)])));
    setComment(d.nhanXet ?? '');
    setRecommendation(d.deXuat ?? '');
  }, [d]);
  const setLine = (lineId: string, change: Partial<LineDraft>) => setDrafts((old) => ({ ...old, [lineId]: { ...old[lineId]!, ...change } }));
  const canEditNow = editable && canEvaluate;
  const isMine = Boolean(me?.id && (me.id === d.nguoiLapId || me.id === d.nguoiTrinhId));
  const save = async () => {
    const problems = draftProblems(d.dong, drafts);
    if (problems.length) throw new Error(problems.join(' '));
    return api.put<EvalDetail>(`/danh-gia-thau-phu/${d.id}`, editPayload(d, drafts, comment, recommendation));
  };
  return (
    <>
      <Notice tone="tin" passive>
        {NOTE_INTERNAL}
      </Notice>
      <KpiRow>
        <Kpi label="Điểm tổng (thang 1–5)" value={scoreText(d.diemTong)} tone="tin" note={d.laSoChup ? 'số liệu đã chụp lúc trình' : editable ? 'đang tính trực tiếp, chưa chụp' : undefined} />
        <Kpi label="Xếp loại" value={<GradeBadge grade={d.xepLoai} table={d.bangXepLoai} />} />
        <Kpi label="Trạng thái" value={<StatusBadge tone={EVAL_STATUS_TONES[d.trangThai] ?? 'nhap'}>{EVAL_STATUS_LABELS[d.trangThai] ?? d.trangThai}</StatusBadge>} />
        <Kpi label="Kỳ" value={d.ky ?? 'Kết thúc hợp đồng'} note={`${formatDate(d.tuNgay)} – ${formatDate(d.denNgay)} · cấu hình v${d.phienBanCauHinh}`} />
      </KpiRow>
      <p className="ui-chu-phu">
        Thầu phụ: <strong>{d.tenDoiTac ?? '—'}</strong> · hợp đồng {d.soHopDong ?? '—'} · {EVAL_TYPE_LABELS[d.loai] ?? d.loai}
      </p>
      {d.trangThai === 'TRA_LAI' && d.lyDoTraLai && (
        <Notice tone="loi" title="Bản bị trả lại:">
          {d.lyDoTraLai}
        </Notice>
      )}
      {d.coDieuChinh && (
        <Notice tone="cho" passive>
          Có dòng bị điều chỉnh điểm so với điểm máy tính — điểm máy tính được giữ cạnh điểm điều chỉnh để người duyệt đối chiếu.
        </Notice>
      )}
      {d.tieuChiBiBo.length > 0 && (
        <Notice tone="cho" title="Tiêu chí chưa có số liệu, bị bỏ và đã chia lại trọng số cho các tiêu chí còn lại:">
          {d.tieuChiBiBo.map((t) => `${t.ten}${t.lyDo ? ` (${t.lyDo})` : ''}`).join('; ')}.
        </Notice>
      )}
      <ApprovalFlow loai="DANH_GIA_THAU_PHU" chungTuId={d.id} />
      <Card title="Tiêu chí đánh giá">
        <Table className="dg-bang-dong" aria-label="Tiêu chí của bản đánh giá">
          <thead>
            <tr>
              <th>Tiêu chí</th>
              <th>Trọng số gốc → dùng</th>
              <th>Chỉ số</th>
              <th className="num">Điểm máy tính</th>
              <th>Điều chỉnh / nhập tay</th>
              <th className="num">Điểm dùng</th>
            </tr>
          </thead>
          <tbody>
            {d.dong.map((l) => {
              const dr = drafts[l.id] ?? lineDraft(l);
              return (
                <tr key={l.id}>
                  <td className="ui-cot-rong">
                    <strong>{l.ten}</strong>
                    <div className="ui-chu-phu ui-chu-nho">
                      {CRITERION_GROUP_LABELS[l.nhom] ?? l.nhom} · {CRITERION_KIND_LABELS[l.kieu] ?? l.kieu}
                    </div>
                    {!l.coSoLieu && l.kieu === 'TU_DONG' && (
                      <div>
                        <StatusBadge tone="cho">Chưa có số liệu</StatusBadge>
                        {l.lyDoKhongCoSoLieu && <div className="ui-chu-phu ui-chu-nho">{l.lyDoKhongCoSoLieu}</div>}
                      </div>
                    )}
                  </td>
                  <td className="ui-khong-xuong-dong">
                    {weightText(l.trongSoGoc)}
                    {l.trongSoDung !== l.trongSoGoc && <> → {l.coSoLieu ? weightText(l.trongSoDung) : 'bỏ (0%)'}</>}
                  </td>
                  <td>
                    {l.kieu === 'TU_DONG' ? (
                      <>
                        <div>{l.coSoLieu ? countsText(l.soDem) : '—'}</div>
                        {l.soBanGhi > 0 && (
                          <Button variant="phu" small onClick={() => setRecords(l)}>
                            Xem {l.soBanGhi} bản ghi — {l.ten}
                          </Button>
                        )}
                      </>
                    ) : (
                      <span className="ui-chu-phu">Chấm tay</span>
                    )}
                  </td>
                  <td className="num">{l.kieu === 'TU_DONG' ? scoreText(l.diemMayTinh) : '—'}</td>
                  <td className="dg-o-ly-do">
                    {l.kieu === 'NHAP_TAY' ? (
                      canEditNow ? (
                        <TextInput label={`Điểm nhập tay — ${l.ten}`} inputMode="decimal" value={dr.diemNhapTay} onChange={(e) => setLine(l.id, { diemNhapTay: e.target.value })} hint="Số nguyên 1–5" />
                      ) : (
                        scoreText(l.diemNhapTay)
                      )
                    ) : canEditNow ? (
                      <>
                        <TextInput label={`Điểm điều chỉnh — ${l.ten}`} inputMode="decimal" value={dr.diemDieuChinh} onChange={(e) => setLine(l.id, { diemDieuChinh: e.target.value })} hint="Để trống = dùng điểm máy tính" />
                        {dr.diemDieuChinh.trim() && <TextInput label={`Lý do điều chỉnh — ${l.ten}`} required value={dr.lyDoDieuChinh} onChange={(e) => setLine(l.id, { lyDoDieuChinh: e.target.value })} />}
                      </>
                    ) : l.biDieuChinh ? (
                      <>
                        <StatusBadge tone="cho">Đã điều chỉnh: {scoreText(l.diemDieuChinh)}</StatusBadge>
                        <div className="ui-chu-phu ui-chu-nho">
                          Máy tính <span className="dg-cu-so">{scoreText(l.diemMayTinh)}</span> — lý do: {l.lyDoDieuChinh}
                        </div>
                      </>
                    ) : (
                      '—'
                    )}
                    {canEditNow ? <TextInput label={`Ghi chú — ${l.ten}`} value={dr.ghiChu} onChange={(e) => setLine(l.id, { ghiChu: e.target.value })} /> : l.ghiChu && <div className="ui-chu-phu ui-chu-nho">Ghi chú: {l.ghiChu}</div>}
                  </td>
                  <td className="num">
                    <strong>{l.coSoLieu || l.kieu === 'NHAP_TAY' ? scoreText(l.diemDung) : '—'}</strong>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        <p className="ui-chu-phu ui-chu-nho">Điểm tổng, xếp loại, trọng số sau chia lại đều do máy chủ tính; màn hình này chỉ hiển thị.</p>
      </Card>
      <Card title="Nhận xét và đề xuất">
        {canEditNow ? (
          <>
            <TextArea label="Nhận xét chung" rows={3} maxLength={5000} value={comment} onChange={(e) => setComment(e.target.value)} />
            <SelectInput label="Đề xuất" value={recommendation} onChange={(e) => setRecommendation(e.target.value)} hint="Chỉ là ý kiến — phần mềm không làm gì tự động với đề xuất này.">
              <option value="">Chưa đề xuất</option>
              {Object.entries(RECOMMENDATION_LABELS).map(([code, text]) => (
                <option key={code} value={code}>
                  {text}
                </option>
              ))}
            </SelectInput>
          </>
        ) : (
          <>
            <p>{d.nhanXet || 'Chưa có nhận xét.'}</p>
            <p>
              Đề xuất: <strong>{d.deXuat ? RECOMMENDATION_LABELS[d.deXuat] ?? d.deXuat : 'chưa có'}</strong> <span className="ui-chu-phu ui-chu-nho">(chỉ là ý kiến, không tự động làm gì)</span>
            </p>
          </>
        )}
      </Card>
      <div className="ui-thanh">
        {canEditNow && (
          <>
            <ActionButton variant="phu" action={save} onDone={reload}>
              Lưu bản nháp
            </ActionButton>
            <ActionButton
              action={async () => {
                await save();
                return api.post(`/danh-gia-thau-phu/${d.id}/trinh-duyet`, {});
              }}
              onDone={reload}
              confirm="Trình duyệt bản đánh giá? Số liệu các chỉ số sẽ được chụp lại tại thời điểm trình."
            >
              Trình duyệt
            </ActionButton>
          </>
        )}
        {d.trangThai === 'CHO_DUYET' && canEvaluate && (
          <Button variant="phu" onClick={() => setDialog('rut-trinh')}>
            Rút trình
          </Button>
        )}
        {d.trangThai === 'CHO_DUYET' && !isMine && (
          <>
            <ActionButton action={() => api.post(`/danh-gia-thau-phu/${d.id}/duyet`, {})} onDone={reload} confirm="Duyệt bản đánh giá này?">
              Duyệt
            </ActionButton>
            <Button variant="phu" onClick={() => setDialog('tra-lai')}>
              Trả lại
            </Button>
          </>
        )}
      </div>
      {d.trangThai === 'CHO_DUYET' && isMine && <p className="ui-chu-phu ui-chu-nho">Người lập hoặc người trình không tự duyệt bản của mình.</p>}
      {records && <RecordsDialog evaluationId={d.id} line={records} onClose={() => setRecords(null)} />}
      {dialog && (
        <ReasonDialog
          title={dialog === 'tra-lai' ? 'Trả lại bản đánh giá' : 'Rút trình bản đánh giá'}
          label={dialog === 'tra-lai' ? 'Lý do trả lại' : 'Lý do rút trình'}
          submit={dialog === 'tra-lai' ? 'Trả lại' : 'Rút trình'}
          action={(lyDo) => api.post(`/danh-gia-thau-phu/${d.id}/${dialog}`, { lyDo })}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function ReasonDialog({ title, label, submit, action, onClose, onDone }: { title: string; label: string; submit: string; action: (reason: string) => Promise<unknown>; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <Dialog open title={title} onClose={onClose}>
      <form onSubmit={(e) => e.preventDefault()} aria-label={title}>
        <TextArea label={label} required rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="ui-thanh">
          <ActionButton
            action={async () => {
              if (!reason.trim()) throw new Error(`Phải ghi ${label.toLowerCase()}.`);
              return action(reason.trim());
            }}
            onDone={onDone}
          >
            {submit}
          </ActionButton>
          <Button variant="phu" onClick={onClose}>
            Đóng
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Bấm số ra đúng danh sách bản ghi: bản đã trình lấy từ ảnh chụp (đổi số gốc sau đó không đổi), bản nháp tính trực tiếp. */
function RecordsDialog({ evaluationId, line, onClose }: { evaluationId: string; line: EvalLine; onClose: () => void }) {
  const state = useLoad(() => api.get<EvalRecords>(`/danh-gia-thau-phu/${evaluationId}/dong/${line.id}/ban-ghi`), [evaluationId, line.id]);
  return (
    <Dialog open title={`Bản ghi nguồn — ${line.ten}`} onClose={onClose} footer={<Button variant="phu" onClick={onClose}>Đóng</Button>}>
      <Status state={state}>
        {(r) => (
          <>
            <p className="ui-chu-phu ui-chu-nho">{r.laSoChup ? 'Danh sách đã chụp lúc trình — sửa số gốc sau đó không làm đổi bản đã trình.' : 'Danh sách đang tính trực tiếp; sẽ được chụp khi trình duyệt.'}</p>
            {r.banGhi.length === 0 ? (
              <EmptyState title="Không có bản ghi nào." />
            ) : (
              <Table aria-label="Bản ghi nguồn của chỉ số">
                <thead>
                  <tr>
                    <th>Loại</th>
                    <th>Số</th>
                    <th>Mô tả</th>
                    <th>Ngày</th>
                  </tr>
                </thead>
                <tbody>
                  {r.banGhi.map((b) => (
                    <tr key={`${b.loai}-${b.id}-${b.nhom}`}>
                      <td>{RECORD_KIND_LABELS[b.loai] ?? b.loai}</td>
                      <td>{b.so}</td>
                      <td className="ui-cot-rong">
                        {b.moTa}
                        <div className="ui-chu-phu ui-chu-nho">
                          {b.nhom}
                          {b.soNgayTre ? ` · trễ ${b.soNgayTre} ngày` : ''}
                        </div>
                      </td>
                      <td className="ui-khong-xuong-dong">{b.ngay ? formatDate(b.ngay) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </>
        )}
      </Status>
    </Dialog>
  );
}
