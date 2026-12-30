// docs/71 + SX-1 (docs/73): xem ảnh equirectangular 360 bằng three.js, hiển thị ghim lỗi và chọn điểm ghim mới.
// Chỉ được import() lười, không vào bó chính.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { getToken } from '../api';
import { bpToSpherePoint, clampBp, directionText, PIN_360_KIND_LABELS, PIN_360_SHORT_LABELS, pinMarkerClass, type Photo360Pin } from './pin-model';

/** GY-0028: hướng nhìn dùng chung của các ảnh đang so. Kéo xoay một ảnh thì ảnh kia xoay cùng hướng. */
export interface SharedLook {
  yaw: number;
  pitch: number;
}

interface ProjectedPin {
  pin: Photo360Pin;
  leftPct: number;
  topPct: number;
}

export function Photo360View({
  photoId,
  label,
  pins = [],
  selectedPinId = null,
  pickMode = false,
  onSelectPin,
  onPickPoint,
  look,
}: {
  photoId: string;
  label: string;
  pins?: Photo360Pin[];
  selectedPinId?: string | null;
  pickMode?: boolean;
  onSelectPin?: (pin: Photo360Pin) => void;
  onPickPoint?: (coords: { xPhanVan: number; yPhanVan: number }) => void;
  /** Cùng một đối tượng truyền cho hai bộ xem thì hai ảnh xoay theo nhau (so cùng một điểm). */
  look?: SharedLook;
}) {
  const host = useRef<HTMLDivElement>(null);
  const pinsRef = useRef(pins);
  const pickModeRef = useRef(pickMode);
  const onPickRef = useRef(onPickPoint);
  pinsRef.current = pins;
  pickModeRef.current = pickMode;
  onPickRef.current = onPickPoint;

  const [message, setMessage] = useState(`Đang mở ${label}…`);
  const [projected, setProjected] = useState<ProjectedPin[]>([]);
  const lookTargetRef = useRef<{ yaw: number; pitch: number } | null>(null);
  const readout = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!selectedPinId) return;
    const found = pins.find((p) => p.id === selectedPinId);
    if (!found) return;
    const pt = bpToSpherePoint(found.xPhanVan, found.yPhanVan, 1);
    const yaw = Math.atan2(-pt.x, -pt.z);
    const pitch = Math.asin(Math.max(-1, Math.min(1, pt.y)));
    lookTargetRef.current = { yaw, pitch };
  }, [selectedPinId, pins]);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let stopped = false;
    let frame = 0;
    let url: string | null = null;
    const width = node.clientWidth || 480;
    const height = 320;
    // GY-0047: giữ khung hình đã vẽ để chụp, so ảnh (công cụ kiểm thử tự động đọc được hai bộ xem có xoay theo nhau không).
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    node.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1100);
    camera.position.set(0, 0, 0.1);
    camera.rotation.order = 'YXZ';

    const geometry = new THREE.SphereGeometry(500, 60, 40);
    geometry.scale(-1, 1, 1);
    const material = new THREE.MeshBasicMaterial();
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);

    const raycaster = new THREE.Raycaster();
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    // Không truyền `look` thì mỗi bộ xem giữ hướng riêng như trước.
    const view: SharedLook = look ?? { yaw: 0, pitch: 0 };

    const onDown = (event: PointerEvent) => {
      dragging = true;
      moved = false;
      startX = event.clientX;
      startY = event.clientY;
    };

    const onMove = (event: PointerEvent) => {
      if (!dragging) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
      startX = event.clientX;
      startY = event.clientY;
      view.yaw += dx * 0.005;
      view.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, view.pitch + dy * 0.005));
    };

    const onUp = (event: PointerEvent) => {
      if (dragging && !moved && pickModeRef.current && onPickRef.current) {
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObject(mesh);
        const uv = hits[0]?.uv;
        if (uv) {
          onPickRef.current({ xPhanVan: clampBp(uv.x * 10_000), yPhanVan: clampBp((1 - uv.y) * 10_000) });
        }
      }
      dragging = false;
    };

    renderer.domElement.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    // GY-0047 (GY-0028): ghi hướng nhìn đang xem bằng chữ, để người dùng và bài kiểm thử thấy hai ảnh so cùng một điểm xoay theo nhau.
    let lastDirection = '';
    const showDirection = () => {
      const text = directionText(view);
      if (text === lastDirection || !readout.current) return;
      lastDirection = text;
      readout.current.textContent = text;
    };

    let lastOverlay = '';
    const updateOverlay = () => {
      const currentPins = pinsRef.current;
      if (!currentPins.length) {
        if (lastOverlay !== '') {
          lastOverlay = '';
          setProjected([]);
        }
        return;
      }
      const next: ProjectedPin[] = [];
      for (const pin of currentPins) {
        const pt = bpToSpherePoint(pin.xPhanVan, pin.yPhanVan, 500);
        const v = new THREE.Vector3(pt.x, pt.y, pt.z).project(camera);
        if (v.z < 1 && v.x >= -1 && v.x <= 1 && v.y >= -1 && v.y <= 1) {
          next.push({ pin, leftPct: Math.round((v.x * 0.5 + 0.5) * 1000) / 10, topPct: Math.round((-v.y * 0.5 + 0.5) * 1000) / 10 });
        }
      }
      const sig = next.map((p) => `${p.pin.id}:${p.leftPct}:${p.topPct}`).join('|');
      if (sig !== lastOverlay) {
        lastOverlay = sig;
        setProjected(next);
      }
    };

    const spin = () => {
      if (stopped) return;
      if (lookTargetRef.current) {
        view.yaw = lookTargetRef.current.yaw;
        view.pitch = lookTargetRef.current.pitch;
        lookTargetRef.current = null;
      }
      camera.rotation.y = view.yaw;
      camera.rotation.x = view.pitch;
      renderer.render(scene, camera);
      showDirection();
      updateOverlay();
      frame = requestAnimationFrame(spin);
    };

    void (async () => {
      try {
        const response = await fetch(`/api/anh-360/${photoId}/tep`, { headers: getToken() ? { Authorization: `Bearer ${getToken()}` } : {} });
        if (!response.ok) throw new Error('Không tải được ảnh.');
        const blob = await response.blob();
        url = URL.createObjectURL(blob);
        const texture = await new THREE.TextureLoader().loadAsync(url);
        material.map = texture;
        material.needsUpdate = true;
        if (!stopped) {
          setMessage(`${label}. Kéo chuột để xoay 360°${pickModeRef.current ? '; bấm vào vị trí lỗi để đặt ghim.' : '.'}`);
        }
      } catch (error) {
        if (!stopped) setMessage(error instanceof Error ? error.message : 'Không mở được ảnh 360.');
      }
    })();

    spin();
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      geometry.dispose();
      material.map?.dispose();
      material.dispose();
      renderer.dispose();
      if (url) URL.revokeObjectURL(url);
      if (renderer.domElement.parentNode === node) node.removeChild(renderer.domElement);
    };
  }, [photoId, label, look]);

  return (
    <div>
      <p className="ui-chu-phu">{message}</p>
      <p ref={readout} className="ui-chu-phu ui-chu-nho" data-huong-nhin aria-live="off">
        {directionText(look ?? { yaw: 0, pitch: 0 })}
      </p>
      <div className="p360-xem-3d">
        <div ref={host} />
        {projected.length > 0 && (
          <div className="p360-lop-ghim-3d" aria-label="Ghim lỗi trong góc nhìn 360">
            {projected.map(({ pin, leftPct, topPct }) => (
              <span
                key={pin.id}
                role="button"
                tabIndex={0}
                className={pinMarkerClass(pin, pin.id === selectedPinId)}
                style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                title={`${pin.phieu.so} — ${PIN_360_KIND_LABELS[pin.loai]}: ${pin.phieu.tieuDe}`}
                onClick={() => onSelectPin?.(pin)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPin?.(pin);
                  }
                }}
              >
                {PIN_360_SHORT_LABELS[pin.loai]}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
