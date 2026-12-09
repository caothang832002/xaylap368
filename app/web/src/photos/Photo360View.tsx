// docs/71: xem ảnh equirectangular. Chỉ được import() lười, không vào bó chính.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { getToken } from '../api';

export function Photo360View({ photoId, label }: { photoId: string; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState(`Đang mở ${label}…`);
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let stopped = false;
    let frame = 0;
    let url: string | null = null;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(node.clientWidth || 480, 320);
    node.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, (node.clientWidth || 480) / 320, 0.1, 1100);
    camera.position.set(0, 0, 0.1);
    const geometry = new THREE.SphereGeometry(500, 60, 40);
    geometry.scale(-1, 1, 1);
    const material = new THREE.MeshBasicMaterial();
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    const onMove = (event: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - 0.5;
      const y = (event.clientY - rect.top) / rect.height - 0.5;
      camera.rotation.y = -x * Math.PI;
      camera.rotation.x = y * Math.PI * 0.5;
    };
    renderer.domElement.addEventListener('mousemove', onMove);
    const spin = () => {
      if (stopped) return;
      renderer.render(scene, camera);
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
        if (!stopped) setMessage(`${label}. Di chuột để nhìn quanh.`);
      } catch (error) {
        if (!stopped) setMessage(error instanceof Error ? error.message : 'Không mở được ảnh 360.');
      }
    })();
    spin();
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      renderer.domElement.removeEventListener('mousemove', onMove);
      geometry.dispose();
      material.map?.dispose();
      material.dispose();
      renderer.dispose();
      if (url) URL.revokeObjectURL(url);
      node.removeChild(renderer.domElement);
    };
  }, [photoId, label]);
  return (
    <div>
      <p className="ui-chu-phu">{message}</p>
      <div ref={host} />
    </div>
  );
}
