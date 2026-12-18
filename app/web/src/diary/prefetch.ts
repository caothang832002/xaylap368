// GD-24b (Zalo nhóm Xây lắp 368, kịch bản 8a "nhật ký khi mất sóng"): lúc có mạng, giữ sẵn trong máy những danh mục mà form
// lập nhật ký cần (tôi là ai, dự án, hợp đồng, hạng mục, mẫu nhật ký, đối tác, ca làm việc, dòng BOQ của hôm nay) cho các dự án
// người dùng được lập nhật ký. Trước đây chỉ khi đã mở form lúc có mạng thì mới có bản lưu, nên vào form lần đầu khi mất sóng
// thì cả trang bị chặn. Đồng thời tự gửi nháp nhật ký đang chờ ở mọi trang khi có mạng trở lại, không riêng trang Nhật ký.
// Chỉ đọc; máy chủ vẫn là nguồn chính. Đăng xuất thì clearCachedLists() xóa hết (kể cả mốc lần lưu sẵn bên dưới).
import { useEffect } from 'react';
import { canDo, type Me } from '../components/common';
import { saveMe } from '../offline/me-cache';
import { cachedGet, primeCache } from './cache';
import { todayVietnam } from './model';
import { diaryQueue, startAutoSync, type DiaryQueue } from './queue';

/** Mốc lần lưu sẵn gần nhất (nằm trong vùng danh mục nên đăng xuất là xóa). */
const STAMP_KEY = 'xaylap368.danh-muc.__luu-san-nhat-ky';
/** Lưu sẵn lại sau mỗi 6 giờ, hoặc khi đổi người, đổi ngày, đổi danh sách dự án. */
const REFRESH_MS = 6 * 3600 * 1000;
/** Giới hạn để máy yếu, mạng yếu không phải tải quá nhiều. */
const MAX_PROJECTS = 8;
const MAX_CONTRACTS = 6;

/** Dự án người dùng được lập nhật ký, theo thứ tự danh sách dự án. */
export function diaryProjects(me: Me, projectIds: readonly string[]): string[] {
  return projectIds.filter((id) => canDo(me, 'NHAT_KY_LAP', id)).slice(0, MAX_PROJECTS);
}

type ShellMe = Me & { id?: string; hoTen?: string };

function stampOf(me: ShellMe, projectIds: readonly string[]): string {
  return `${me.id}|${todayVietnam()}|${projectIds.join(',')}`;
}

function readStamp(): { stamp: string; at: number } | null {
  try {
    const raw = localStorage.getItem(STAMP_KEY);
    return raw ? (JSON.parse(raw) as { stamp: string; at: number }) : null;
  } catch {
    return null;
  }
}

/**
 * Tải và giữ sẵn danh mục của form nhật ký. Lỗi từng phần bỏ qua (phần đó khi mất mạng sẽ để trống, form vẫn lập được).
 * `force`: bỏ qua mốc 6 giờ.
 */
export async function prefetchDiaryForms(me: ShellMe, projectIds: readonly string[], force = false): Promise<void> {
  if (!me.id) return;
  primeCache('/toi', me);
  saveMe(me);
  const projects = diaryProjects(me, projectIds);
  if (!projects.length) return;
  const stamp = stampOf(me, projects);
  const last = readStamp();
  if (!force && last && last.stamp === stamp && Date.now() - last.at < REFRESH_MS) return;
  const quiet = (p: Promise<unknown>) => p.catch(() => undefined);
  await Promise.all([quiet(cachedGet('/doi-tac')), quiet(cachedGet('/cau-hinh-ca-lam-viec'))]);
  const today = todayVietnam();
  for (const projectId of projects) {
    await Promise.all([
      quiet(cachedGet(`/du-an/${projectId}`)),
      quiet(cachedGet(`/du-an/${projectId}/hang-muc`)),
      quiet(cachedGet(`/du-an/${projectId}/nhat-ky/mau`)),
      quiet(cachedGet(`/du-an/${projectId}/nhat-ky?cuaToi=true`)),
      quiet(
        cachedGet<{ id: string }[]>(`/du-an/${projectId}/hop-dong`).then((contracts) =>
          Promise.all((Array.isArray(contracts) ? contracts : []).slice(0, MAX_CONTRACTS).map((c) => quiet(cachedGet(`/hop-dong/${c.id}/boq?ngay=${today}`)))),
        ),
      ),
    ]);
  }
  try {
    localStorage.setItem(STAMP_KEY, JSON.stringify({ stamp, at: Date.now() }));
  } catch {
    // Bỏ qua.
  }
}

/**
 * Gắn ở khung ứng dụng: có mạng thì lưu sẵn danh mục nhật ký và tự gửi nháp nhật ký đang chờ; mỗi lần có mạng trở lại thì
 * làm lại. Tài khoản ngoài không lập nhật ký nên không chạy.
 */
export function useDiaryOffline(me: ShellMe | null, projectIds: readonly string[], queue: DiaryQueue = diaryQueue): void {
  const ownerId = me && me.taiKhoanNgoai !== true ? (me.id ?? null) : null;
  const key = projectIds.join(',');
  useEffect(() => {
    if (!me || !ownerId) return undefined;
    const run = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      void prefetchDiaryForms(me, projectIds).catch(() => undefined);
    };
    run();
    window.addEventListener('online', run);
    return () => window.removeEventListener('online', run);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerId, key]);
  useEffect(() => {
    if (!ownerId || !canDo(me!, 'NHAT_KY_LAP', 'BAT_KY')) return undefined;
    return startAutoSync(queue, ownerId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerId, queue]);
}
