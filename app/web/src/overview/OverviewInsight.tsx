// GD-14 (docs/60 mục 15.8, đợt 3): ô "Nhận định của trợ lý" cạnh biểu đồ của Tổng quan.
// - Gọi đúng trợ lý hỏi đáp sẵn có (POST /tro-ly/hoi, M22-4): trợ lý chạy công cụ đọc số liệu bằng quyền của CHÍNH người xem, kiểm số
//   (TC-PL-015) và lưu vết như mọi lượt hỏi (AssistantTurn + AiProposal TRO_LY_HOI_DAP — cùng cách lưu vết đề xuất AI của M2-4).
//   Giao diện không có câu nhận định viết sẵn: chữ hiện ra là câu trả lời của trợ lý.
// - Chỉ hỏi khi người xem bấm nút (không tự hỏi mỗi lần mở trang, để không sinh vết và không gọi nhà cung cấp AI ngoài ý muốn).
// - Luôn ghi nhãn "AI gợi ý"; không dùng được trợ lý (thiếu quyền TRO_LY_HOI, trợ lý tắt) thì nói rõ lý do của máy chủ.
import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { allSources, providerLabel, sourceHref, type AssistantTurnView } from '../assistant/model';
import { errorText } from '../components/common';
import { Button, ButtonLink, Notice, StatusBadge } from '../components/ui';
import { href } from '../router';

/** Câu hỏi gửi trợ lý: khớp hai câu hỏi mẫu (sản lượng so kế hoạch; tiền đã thu) — cùng nội dung với biểu đồ bên cạnh. */
export const INSIGHT_QUESTION = 'Sản lượng tháng này so với kế hoạch thế nào? Đã thu được bao nhiêu tiền tháng này?';

export function OverviewInsight({ projectId }: { projectId?: string | null }) {
  const [turn, setTurn] = useState<AssistantTurnView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, string> = { cauHoi: INSIGHT_QUESTION };
      if (projectId) body.duAnId = projectId;
      const result = await api.post<AssistantTurnView & { yDinh?: string }>('/tro-ly/hoi', body);
      if (result.yDinh) throw new Error('Trợ lý không trả lời câu nhận định.');
      setTurn(result);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const sources = turn ? allSources(turn) : [];
  return (
    <div className="tq-nhan-dinh" aria-live="polite">
      <p className="tq-nhan-dinh-nhan">
        <StatusBadge tone="tin">AI gợi ý</StatusBadge>
        <span className="ui-chu-phu ui-chu-nho">Trợ lý đọc số liệu bạn được xem; kiểm lại ở nguồn trước khi dùng.</span>
      </p>
      {!turn && !error && <p className="ui-chu-phu">Bấm nút để trợ lý nhận định sản lượng và tiền thu tháng này.</p>}
      {turn && (
        <>
          <p className="tq-nhan-dinh-chu">{turn.traLoi}</p>
          {turn.daThay && (
            <Notice tone="cho" passive>
              Câu trả lời đã được thay bằng số liệu gốc vì bản viết tự do có số không có nguồn trong phần mềm.
            </Notice>
          )}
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
          <p className="ui-chu-phu ui-chu-nho">Trả lời bởi: {providerLabel(turn)}</p>
        </>
      )}
      {error && (
        <p className="ui-chu-loi" role="alert">
          {error}
        </p>
      )}
      <div className="tq-nhan-dinh-nut">
        <Button small icon={<Sparkles />} onClick={() => void ask()} disabled={busy}>
          {busy ? 'Trợ lý đang đọc số liệu…' : turn ? 'Hỏi lại trợ lý' : 'Xin nhận định của trợ lý'}
        </Button>
        <ButtonLink href={href('tro-ly')} variant="chu" small>
          Mở trợ lý
        </ButtonLink>
      </div>
    </div>
  );
}
