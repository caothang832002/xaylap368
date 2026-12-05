// M22-5 (docs/55 mục 6.2, 4.3, 4.8): TRỢ LÝ hỏi đáp — phần dùng chung cho ngăn bên phải (máy tính, mở từ thanh trên và từ Điều hành) và
// trang riêng #/tro-ly (điện thoại).
// - Ô hỏi có nút "Nói để hỏi" dùng lại VoiceButton của nhật ký (diary/voice.tsx; trình duyệt không hỗ trợ thì ẩn), gợi ý câu hỏi mẫu
//   (GET /tro-ly/cau-hoi-mau — chỉ câu có công cụ đã có và người hỏi đủ quyền).
// - Mỗi câu trả lời: phần chữ, BẢNG SỐ LIỆU (mỗi kết quả công cụ một bảng; số bị che hiện "không được xem"), danh sách NGUỒN bấm được,
//   nhãn nhà cung cấp ("Trả lời theo mẫu câu, không gửi ra ngoài" hoặc tên nhà cung cấp), nút Đúng/Sai (PUT /tro-ly/luot/:id/danh-gia;
//   câu "Sai" vào danh sách quản trị xem để sửa câu mẫu, từ điển). Câu trả lời bị thay vì có số không có nguồn (TC-PL-015) ghi rõ.
// - Lịch sử: của CHÍNH người hỏi (GET /tro-ly/lich-su). Không gửi được thì báo lỗi tiếng Việt của máy chủ.
// - M30-13 (docs/63 mục 4.9): câu lệnh "giao việc" → máy chủ trả bản nháp (yDinh SOAN_GIAO_VIEC); thẻ có nút mở hộp thoại Giao việc
//   điền sẵn. Trợ lý không tự giao việc.
// Giao diện không tự trả lời, không tính số: mọi số do máy chủ đọc qua lớp lọc phạm vi và che trường của người hỏi.
import { Bot, Send, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { errorText, Status, useLoad } from '../components/common';
import { Button, ButtonLink, DataTable, EmptyState, Notice, StatusBadge, TextArea, type Column } from '../components/ui';
import { VoiceButton } from '../diary/voice';
import { href } from '../router';
import { isAssignIntentTurn, type AssignIntentTurn } from '../work/voice-task';
import {
  allSources, cellText, chronological, hasHiddenCells, providerLabel, sourceHref, type AssistantTurnView, type Rating, type SampleQuestion, type ToolCell,
  type ToolResult,
} from './model';

type Row = Record<string, ToolCell>;

function ResultTable({ result }: { result: ToolResult }) {
  const columns: Column<Row>[] = result.cot.map((c) => ({
    key: c.khoa,
    header: c.nhan,
    numeric: c.kieu === 'TIEN' || c.kieu === 'SO' || c.kieu === 'PHAN_VAN',
    wide: c.kieu === 'CHU',
    render: (row) => {
      const text = cellText(row[c.khoa], c.kieu);
      return row[c.khoa] === null && c.kieu !== 'CHU' ? <span className="ui-chu-phu">{text}</span> : text;
    },
  }));
  return (
    <div className="tro-ly-bang">
      <h4>{result.tieuDe}</h4>
      <DataTable caption={result.tieuDe} columns={columns} rows={result.dong} rowKey={(_, i) => `${result.congCu}-${i}`} empty={{ title: 'Không có dòng số liệu nào.' }} />
      {hasHiddenCells(result) && <p className="ui-chu-phu">Ô ghi "không được xem" là số bạn chưa có quyền xem; trợ lý không suy ra số đó.</p>}
      {result.ghiChu.map((g) => (
        <p key={g} className="ui-chu-phu">{g}</p>
      ))}
    </div>
  );
}

function RatingButtons({ turn, onRated }: { turn: AssistantTurnView; onRated: (t: AssistantTurnView) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rate = async (danhGia: Rating) => {
    setBusy(true);
    setError(null);
    try {
      const saved = await api.put<AssistantTurnView>(`/tro-ly/luot/${turn.luotId}/danh-gia`, { danhGia });
      onRated({ ...turn, danhGia: saved?.danhGia ?? danhGia });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="tro-ly-danh-gia" role="group" aria-label="Đánh giá câu trả lời">
      <span className="ui-chu-phu">Câu trả lời này:</span>
      <Button small variant={turn.danhGia === 'DUNG' ? 'chinh' : 'phu'} icon={<ThumbsUp />} disabled={busy} aria-pressed={turn.danhGia === 'DUNG'} onClick={() => rate('DUNG')}>
        Đúng
      </Button>
      <Button small variant={turn.danhGia === 'SAI' ? 'nguy-hiem' : 'phu'} icon={<ThumbsDown />} disabled={busy} aria-pressed={turn.danhGia === 'SAI'} onClick={() => rate('SAI')}>
        Sai
      </Button>
      {turn.danhGia === 'SAI' && <span className="ui-chu-phu">Đã gửi cho quản trị xem lại câu hỏi mẫu, từ điển.</span>}
      {error && <span className="ui-chu-loi" role="alert">{error}</span>}
    </div>
  );
}

export function AnswerCard({ turn, onRated, onAsk }: { turn: AssistantTurnView; onRated: (t: AssistantTurnView) => void; onAsk?: (q: string) => void }) {
  const sources = allSources(turn);
  return (
    <article className="tro-ly-luot" aria-label={`Hỏi: ${turn.cauHoi}`}>
      <p className="tro-ly-hoi"><strong>Hỏi:</strong> {turn.cauHoi}</p>
      <div className="tro-ly-tra-loi">
        <p className="tro-ly-chu">{turn.traLoi}</p>
        {turn.daThay && (
          <Notice tone="cho" passive>
            Câu trả lời đã được thay bằng bảng số liệu vì bản viết tự do có số không có nguồn trong phần mềm.
          </Notice>
        )}
        {!turn.traLoiDuoc && (turn.goiY?.length ?? 0) > 0 && (
          <div className="tro-ly-goi-y">
            <span className="ui-chu-phu">Có thể hỏi:</span>
            {turn.goiY!.map((q) => (
              <Button key={q} small variant="chu" onClick={() => onAsk?.(q)}>{q}</Button>
            ))}
          </div>
        )}
        {(turn.bang ?? []).map((b, i) => (
          <ResultTable key={`${b.congCu}-${i}`} result={b} />
        ))}
        {sources.length > 0 && (
          <div className="tro-ly-nguon">
            <span className="ui-chu-phu">Nguồn:</span>
            <ul>
              {sources.map((s) => {
                const link = sourceHref(s.duongDan);
                return <li key={`${s.loai}:${s.ma}`}>{link ? <a href={link}>{s.nhan}</a> : s.nhan}</li>;
              })}
            </ul>
          </div>
        )}
        <p className="tro-ly-nha-cung-cap">
          <StatusBadge tone="tin">{providerLabel(turn)}</StatusBadge>
        </p>
        <RatingButtons turn={turn} onRated={onRated} />
      </div>
    </article>
  );
}

/** Thẻ "ý định soạn" giao việc: chỉ mở hộp thoại Giao việc đã điền sẵn; người dùng kiểm tra rồi tự bấm "Giao việc". */
export function AssignDraftCard({ turn }: { turn: AssignIntentTurn }) {
  const d = turn.banNhap;
  return (
    <article className="tro-ly-luot" aria-label={`Giao việc: ${turn.cauHoi}`}>
      <p className="tro-ly-hoi"><strong>Hỏi:</strong> {turn.cauHoi}</p>
      <div className="tro-ly-tra-loi">
        <p className="tro-ly-chu">{turn.traLoi}</p>
        <ul className="ui-chu-phu">
          <li>Việc: {d.tieuDe.giaTri ?? 'chưa rõ'}</li>
          <li>Người thực hiện: {d.nguoiThucHien.giaTri?.hoTen ?? 'chưa rõ'}</li>
          <li>Hạn: {d.han.giaTri ? d.han.giaTri.split('-').reverse().join('/') : 'chưa rõ'}</li>
        </ul>
        <ButtonLink href={href(turn.duongDan)}>Mở hộp thoại Giao việc</ButtonLink>
      </div>
    </article>
  );
}

/** Nội dung trợ lý: ô hỏi, gợi ý, các lượt của phiên này; bấm "Lịch sử" xem các câu đã hỏi trước. */
export function AssistantPanel({ projectId }: { projectId?: string | null }) {
  const samples = useLoad(() => api.get<{ cauHoi: SampleQuestion[] }>('/tro-ly/cau-hoi-mau'), []);
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<(AssistantTurnView | AssignIntentTurn)[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [turns.length]);

  const ask = async (text: string) => {
    const q = text.trim();
    if (q.length < 2) {
      setError('Câu hỏi quá ngắn.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, string> = { cauHoi: q };
      if (sessionId) body.phienId = sessionId;
      if (projectId) body.duAnId = projectId;
      const turn = await api.post<AssistantTurnView | AssignIntentTurn>('/tro-ly/hoi', body);
      if (!isAssignIntentTurn(turn)) setSessionId(turn.phienId);
      setTurns((list) => [...list, turn]);
      setQuestion('');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(question);
  };

  const replace = (t: AssistantTurnView) => setTurns((list) => list.map((x) => (!isAssignIntentTurn(x) && x.luotId === t.luotId ? t : x)));

  // Trợ lý bị tắt, thiếu quyền, tài khoản ngoài: máy chủ từ chối câu hỏi mẫu → hiện đúng lời báo của máy chủ, không hiện ô hỏi.
  if (samples.error) return <Notice tone="cho">{samples.error}</Notice>;

  return (
    <div className="tro-ly">
      <Notice tone="tin" passive>
        Trợ lý chỉ trả lời bằng số liệu trong phần mềm, theo đúng quyền xem của bạn. Không có số liệu thì trợ lý nói rõ, không đoán.
      </Notice>
      {turns.length === 0 && (
        <Status state={samples}>
          {(s) =>
            s.cauHoi.length === 0 ? (
              <EmptyState icon={<Bot />} title="Chưa có câu hỏi mẫu nào dùng được với quyền của bạn." />
            ) : (
              <div className="tro-ly-goi-y" aria-label="Câu hỏi gợi ý">
                <span className="ui-chu-phu">Gợi ý:</span>
                {s.cauHoi.slice(0, 8).map((q) => (
                  <Button key={q.cauHoi} small variant="phu" disabled={busy} onClick={() => void ask(q.cauHoi)}>{q.cauHoi}</Button>
                ))}
              </div>
            )
          }
        </Status>
      )}
      <div className="tro-ly-cac-luot" aria-live="polite">
        {turns.map((t) => (isAssignIntentTurn(t) ? <AssignDraftCard key={t.deXuatId} turn={t} /> : <AnswerCard key={t.luotId} turn={t} onRated={replace} onAsk={(q) => void ask(q)} />))}
        <div ref={endRef} />
      </div>
      <form className="tro-ly-o-hoi" onSubmit={submit}>
        <TextArea
          label="Câu hỏi"
          rows={2}
          maxLength={1000}
          placeholder="Ví dụ: Dự án nào đang chậm tiến độ?"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void ask(question);
            }
          }}
          error={error ?? undefined}
        />
        <div className="tro-ly-nut">
          <VoiceButton label="Nói để hỏi" onText={(t) => setQuestion((q) => (q ? `${q} ${t}` : t))} />
          <Button type="submit" icon={<Send />} disabled={busy}>{busy ? 'Đang tìm số liệu…' : 'Hỏi'}</Button>
          <Button variant="chu" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>
            {showHistory ? 'Ẩn lịch sử' : 'Lịch sử của tôi'}
          </Button>
        </div>
      </form>
      {showHistory && <History />}
    </div>
  );
}

function History() {
  const history = useLoad(() => api.get<{ luot: AssistantTurnView[] }>('/tro-ly/lich-su'), []);
  const [rated, setRated] = useState<Record<string, AssistantTurnView>>({});
  return (
    <section className="tro-ly-lich-su" aria-label="Lịch sử hỏi đáp của tôi">
      <h3>Lịch sử hỏi đáp của tôi</h3>
      <Status state={history}>
        {(h) =>
          h.luot.length === 0 ? (
            <EmptyState title="Bạn chưa hỏi trợ lý câu nào." />
          ) : (
            <>
              {chronological(h.luot).map((t) => (
                <AnswerCard key={t.luotId} turn={rated[t.luotId] ?? t} onRated={(x) => setRated((m) => ({ ...m, [x.luotId]: x }))} />
              ))}
            </>
          )
        }
      </Status>
    </section>
  );
}
