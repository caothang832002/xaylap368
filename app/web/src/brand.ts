// GD-1 (docs/60 mục 2, 4): nhận diện — đặt một chỗ để thay khi có logo thật của 368.
export const BRAND = {
  /** Chữ trong khối vuông của biểu trưng tạm. */
  mark: '368',
  name: 'Xây lắp 368',
  product: 'Phần mềm quản trị',
  /** Đường dẫn ảnh logo thật (đặt trong app/web/public); để null thì dùng biểu trưng tạm. */
  logoUrl: null as string | null,
  /** Tên miền bắt đầu bằng chuỗi này được coi là bản chạy thử (ví dụ demo368.…). */
  trialHostPrefix: 'demo',
};

/**
 * Bản chạy thử — dữ liệu giả (docs/60 mục 4): bật khi build với VITE_BAN_CHAY_THU=1, hoặc khi tên miền bắt đầu bằng
 * `trialHostPrefix`. Chỉ để hiện nhãn cảnh báo cho người dùng, không đổi hành vi nào khác.
 */
export function isTrialMode(hostname: string = typeof window === 'undefined' ? '' : window.location.hostname): boolean {
  const env = (import.meta as { env?: Record<string, string | boolean | undefined> }).env;
  return env?.VITE_BAN_CHAY_THU === '1' || hostname.startsWith(BRAND.trialHostPrefix);
}
