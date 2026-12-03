// GD-5 (docs/60 mục 15): vòng tròn chữ viết tắt có màu ổn định theo người (8 cặp màu WCAG AA trong theme.css).

export const AVATAR_PALETTE_SIZE = 8;

/**
 * Lấy 1–2 chữ cái viết tắt từ họ tên tiếng Việt:
 * - Nhiều từ: chữ cái đầu của từ đầu (họ) + chữ cái đầu của từ cuối (tên), ví dụ "Nguyễn Văn An" → "NA".
 * - Một từ: tối đa 2 chữ cái đầu viết hoa, ví dụ "An" → "AN".
 * - Bỏ phần chú thích trong ngoặc đơn (ví dụ "(giả lập)") nếu phần còn lại không rỗng.
 */
export function personInitials(name: string | null | undefined): string {
  const raw = (name ?? '').trim();
  if (!raw) return '?';
  const stripped = raw.replace(/\([^)]*\)/g, ' ').trim();
  const base = stripped || raw;
  const words = base.split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) {
    return Array.from(words[0]).slice(0, 2).join('').toLocaleUpperCase('vi-VN');
  }
  const first = Array.from(words[0])[0] ?? '';
  const last = Array.from(words[words.length - 1])[0] ?? '';
  return `${first}${last}`.toLocaleUpperCase('vi-VN');
}

/**
 * Chọn chỉ số màu 0..7 ổn định theo người (băm FNV-1a 32-bit, không đổi giữa các lần mở trang).
 * Cùng một mã người dùng hoặc cùng một họ tên luôn ra đúng một màu.
 */
export function avatarColorIndex(seed: string | null | undefined): number {
  const normalized = (seed ?? '').trim().toLocaleLowerCase('vi-VN');
  if (!normalized) return 0;
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % AVATAR_PALETTE_SIZE;
}

export type AvatarSize = 'sm' | 'md' | 'lg';

export interface AvatarProps {
  /** Họ tên hiển thị và dùng để rút chữ viết tắt. */
  name: string;
  /** Khóa ổn định chọn màu (nên truyền mã người dùng nếu có; mặc định dùng `name`). */
  seed?: string;
  size?: AvatarSize;
  /** Hiện tên đầy đủ ngay cạnh vòng tròn. */
  showName?: boolean;
  /** Dòng phụ bên dưới tên (vai trò, đơn vị…) khi `showName` bật. */
  subtitle?: string;
  /** Ẩn khỏi trình đọc màn hình khi tên người đã hiện ngay cạnh ở bên ngoài. */
  decorative?: boolean;
  className?: string;
}

export function Avatar({ name, seed, size = 'md', showName = false, subtitle, decorative = false, className }: AvatarProps) {
  const initials = personInitials(name);
  const colorIdx = avatarColorIndex(seed ?? name);
  const circleClass = ['ui-vong-nguoi', `ui-vong-nguoi-${size}`, `ui-vong-mau-${colorIdx}`, !showName ? className ?? '' : '']
    .filter(Boolean)
    .join(' ');

  if (showName) {
    return (
      <span className={['ui-nguoi', className ?? ''].filter(Boolean).join(' ')}>
        <span className={circleClass} aria-hidden="true">
          {initials}
        </span>
        <span className="ui-nguoi-chu">
          <span className="ui-nguoi-ten">{name}</span>
          {subtitle && <span className="ui-nguoi-phu">{subtitle}</span>}
        </span>
      </span>
    );
  }

  if (decorative) {
    return (
      <span className={circleClass} aria-hidden="true">
        {initials}
      </span>
    );
  }

  return (
    <span className={circleClass} role="img" aria-label={name} title={name}>
      {initials}
    </span>
  );
}
