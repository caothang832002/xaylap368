// M22-5 (docs/55 mục 6.2): lối mở trợ lý — nút ở thanh trên và nút "Hỏi trợ lý" ở Điều hành. Màn hình rộng: mở NGĂN BÊN PHẢI (không rời
// trang đang xem); điện thoại: sang trang riêng #/tro-ly. Nút chỉ hiện với người có TRO_LY_HOI, không hiện với tài khoản ngoài
// (máy chủ vẫn chặn — docs/55 mục 4.8).
import { MessageCircleQuestion, X } from 'lucide-react';
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { canDo, usePermission, type Me } from '../components/common';
import { ButtonLink, PageHeader } from '../components/ui';
import { href } from '../router';
import { AssistantPanel } from './AssistantPanel';
import { OPEN_ASSISTANT_EVENT, wideScreen } from './model';

/** Người này có thấy lối vào trợ lý không (chỉ ẩn bớt; máy chủ quyết). */
export function canUseAssistant(me: Me | null | undefined): boolean {
  if (!me) return false;
  if (me.taiKhoanNgoai) return false;
  return canDo(me, 'TRO_LY_HOI', 'BAT_KY');
}

/** Bấm: màn hình rộng thì mở ngăn bên (phát sự kiện cho khung); điện thoại thì theo đường dẫn #/tro-ly. */
export function openAssistant(event?: MouseEvent, projectId?: string | null): boolean {
  if (!wideScreen()) return false;
  event?.preventDefault();
  window.dispatchEvent(new CustomEvent(OPEN_ASSISTANT_EVENT, { detail: { projectId: projectId ?? null } }));
  return true;
}

export function AssistantButton({ projectId, children = 'Hỏi trợ lý' }: { projectId?: string | null; children?: ReactNode }) {
  // Người chưa được mở trợ lý thì không có nút (bấm vào chỉ gặp câu báo thiếu quyền).
  const allowed = usePermission('TRO_LY_HOI', 'BAT_KY');
  if (!allowed) return null;
  return (
    <ButtonLink variant="phu" icon={<MessageCircleQuestion />} href={href('tro-ly')} onClick={(e) => openAssistant(e, projectId)}>
      {children}
    </ButtonLink>
  );
}

/** Nút biểu tượng ở thanh trên của khung. */
export function AssistantTopbarLink({ className }: { className: string }) {
  return (
    <a className={className} href={href('tro-ly')} aria-label="Hỏi trợ lý" title="Hỏi trợ lý" onClick={(e) => openAssistant(e)}>
      <MessageCircleQuestion aria-hidden="true" />
    </a>
  );
}

/** Ngăn bên phải: khung lắng nghe sự kiện mở; đóng bằng nút X hoặc phím Esc. Chỉ gửi dự án khi mở từ Điều hành đang lọc một dự án. */
export function AssistantDrawer() {
  const [open, setOpen] = useState<{ projectId: string | null } | null>(null);
  useEffect(() => {
    const onOpen = (e: Event) => setOpen({ projectId: (e as CustomEvent<{ projectId: string | null }>).detail?.projectId ?? null });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener(OPEN_ASSISTANT_EVENT, onOpen);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(OPEN_ASSISTANT_EVENT, onOpen);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  if (!open) return null;
  return (
    <aside className="tro-ly-ngan ui-khong-in" role="dialog" aria-label="Trợ lý hỏi đáp">
      <div className="tro-ly-ngan-dau">
        <h2>Trợ lý</h2>
        <button type="button" className="bo-cuc-nut-bieu-tuong" aria-label="Đóng trợ lý" onClick={() => setOpen(null)}>
          <X aria-hidden="true" />
        </button>
      </div>
      <div className="tro-ly-ngan-than">
        <AssistantPanel projectId={open.projectId} />
      </div>
    </aside>
  );
}

/** Trang riêng #/tro-ly (điện thoại, hoặc mở đường dẫn trực tiếp). */
export function AssistantPage({ projectId }: { projectId?: string | null }) {
  return (
    <section>
      <PageHeader title="Trợ lý" />
      <AssistantPanel projectId={projectId} />
    </section>
  );
}
