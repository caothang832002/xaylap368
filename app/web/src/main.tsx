import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
// GD-1 (docs/60): phông Be Vietnam Pro tự lưu trữ (không gọi ra ngoài), biến thiết kế, kiểu cũ của các màn hình M1–M4,
// rồi bộ thành phần và khung bố cục (đặt sau để thắng kiểu cũ khi trùng).
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import './theme.css';
import './styles.css';
import './components/ui/ui.css';
import './components/ui/headline.css';
import './command/executive.css';
import './components/ui/lifecycle.css';
import './components/ui/health.css';
import './layout/layout.css';
import './ux/ux.css';
import './camera/camera.css';
import './stock/doc-reader.css';
import './work/workload.css';
import './feedback/feedback.css';
import './overview/tong-quan-dau.css';
import './work/calendar.css';
import './work/voice-task.css';
import './evidence/evidence.css';
import './assistant/assistant.css';
import './correspondence/correspondence.css';
import './docstore/search.css';
import './docstore/dxf.css'; // VC-6
import './quality/eval.css';
import './tools/tools.css';
import './photos/photo360.css';
import './bim/bim.css';
import './photos/drone.css';
import './schedule/weekly-quick.css';
import './ux/gd16.css';
// BẢN THỬ unslop (nhánh thu-giao-dien-unslop): bỏ hai dòng dưới là về giao diện cũ.
import '@fontsource-variable/fraunces/wght.css';
import './unslop-thu.css';
// GD-23a (17/12/2026): giao diện tối theo bản mẫu chủ đầu tư đã duyệt; chỉ có luật dưới [data-theme='toi'].
import './ux/gd23-toi.css';
// GD-23b: hiệu ứng chuyển động (chỉ chạy dưới html.co-hieu-ung).
import './motion/motion.css';
import { applyThemeMode, readThemeMode } from './ux/theme-mode';
import { applyMotionClass } from './motion/motion-env';

const root = document.getElementById('root');
if (!root) throw new Error('Không tìm thấy phần tử #root.');

// GD-16: đặt chế độ sáng / tối trước khi vẽ để không chớp màu (GD-23a: index.html đã đặt sớm hơn nữa; đây đặt lại cho khớp).
applyThemeMode(readThemeMode());
// GD-23b: bật lớp co-hieu-ung trước khi vẽ (tắt khi webdriver, giảm chuyển động, jsdom; ép bật bằng ?hieu-ung=1).
applyMotionClass();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// M2-3 (docs/41 mục 3): đăng ký service worker để mở được ứng dụng khi mất mạng. Chỉ bật ở bản đã build;
// khi lập trình (vite dev) không bật để khỏi giữ bản cũ.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Không đăng ký được (ví dụ không phải HTTPS): ứng dụng vẫn chạy bình thường khi có mạng.
    });
  });
}
