// docs/71: bộ xem IFC. Tệp này chỉ được import() lười từ trang mô hình, không vào bó chính.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { IfcAPI } from 'web-ifc';
import { getToken } from '../api';

const MESH_CAP = 400;

export function IfcViewport({ modelId, onPick }: { modelId: string; onPick: (expressId: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState('Đang mở mô hình…');
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let stopped = false;
    let frame = 0;
    const api = new IfcAPI();
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(node.clientWidth || 640, 420);
    node.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#e8eef5');
    const camera = new THREE.PerspectiveCamera(60, (node.clientWidth || 640) / 420, 0.1, 1_000_000);
    camera.position.set(20, 20, 20);
    const light = new THREE.DirectionalLight('#ffffff', 1);
    light.position.set(10, 20, 10);
    scene.add(light, new THREE.AmbientLight('#ffffff', 0.6));
    const group = new THREE.Group();
    scene.add(group);
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onClick = (event: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(group.children, false)[0];
      const expressId = hit?.object.userData.expressId;
      if (typeof expressId === 'number') onPick(expressId);
    };
    renderer.domElement.addEventListener('click', onClick);
    const spin = () => {
      if (stopped) return;
      group.rotation.y += 0.002;
      renderer.render(scene, camera);
      frame = requestAnimationFrame(spin);
    };
    void (async () => {
      try {
        api.SetWasmPath('/web-ifc/');
        await api.Init();
        const response = await fetch(`/api/mo-hinh/${modelId}/tep`, { headers: getToken() ? { Authorization: `Bearer ${getToken()}` } : {} });
        if (!response.ok) throw new Error('Không tải được tệp mô hình.');
        const bytes = new Uint8Array(await response.arrayBuffer());
        const model = api.OpenModel(bytes);
        const meshes = api.LoadAllGeometry(model);
        const count = Math.min(meshes.size(), MESH_CAP);
        for (let i = 0; i < count; i += 1) {
          const flat = meshes.get(i);
          const placed = flat.geometries.size() ? flat.geometries.get(0) : null;
          if (!placed) continue;
          const geometry = api.GetGeometry(model, placed.geometryExpressID);
          const verts = api.GetVertexArray(geometry.GetVertexData(), geometry.GetVertexDataSize());
          const indices = api.GetIndexArray(geometry.GetIndexData(), geometry.GetIndexDataSize());
          const buffer = new THREE.BufferGeometry();
          const stride = verts.length % 6 === 0 ? 6 : 3;
          const vertexCount = Math.floor(verts.length / stride);
          const positions = new Float32Array(vertexCount * 3);
          const normals = stride === 6 ? new Float32Array(vertexCount * 3) : null;
          for (let v = 0; v < vertexCount; v += 1) {
            positions[v * 3] = verts[v * stride] ?? 0;
            positions[v * 3 + 1] = verts[v * stride + 1] ?? 0;
            positions[v * 3 + 2] = verts[v * stride + 2] ?? 0;
            if (normals) {
              normals[v * 3] = verts[v * stride + 3] ?? 0;
              normals[v * 3 + 1] = verts[v * stride + 4] ?? 0;
              normals[v * 3 + 2] = verts[v * stride + 5] ?? 0;
            }
          }
          buffer.setAttribute('position', new THREE.BufferAttribute(positions, 3));
          if (normals) buffer.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
          buffer.setIndex(Array.from(indices));
          if (!normals) buffer.computeVertexNormals();
          const mesh = new THREE.Mesh(buffer, new THREE.MeshStandardMaterial({ color: '#8aa4c4', side: THREE.DoubleSide }));
          mesh.userData.expressId = flat.expressID;
          const matrix = new THREE.Matrix4();
          matrix.fromArray(placed.flatTransformation);
          mesh.applyMatrix4(matrix);
          group.add(mesh);
        }
        api.CloseModel(model);
        const box = new THREE.Box3().setFromObject(group);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        camera.position.set(center.x + size.length(), center.y + size.length(), center.z + size.length());
        camera.lookAt(center);
        if (!stopped) setMessage(count ? `Đang xem ${count} khối. Bấm một khối để chọn phần tử.` : 'Tệp không có khối hình học để vẽ. Hãy chọn phần tử trong danh sách.');
      } catch (error) {
        if (!stopped) setMessage(error instanceof Error ? `${error.message} Vẫn chọn được phần tử trong danh sách.` : 'Không mở được bộ xem. Vẫn chọn được phần tử trong danh sách.');
      }
    })();
    spin();
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      renderer.domElement.removeEventListener('click', onClick);
      renderer.dispose();
      node.removeChild(renderer.domElement);
    };
  }, [modelId, onPick]);
  return (
    <div>
      <p className="ui-chu-phu">{message}</p>
      <div ref={host} style={{ width: '100%', minHeight: 420 }} />
    </div>
  );
}
