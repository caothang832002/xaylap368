import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Không tìm thấy phần tử #root.');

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
