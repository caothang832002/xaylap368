// docs/71: bộ xem IFC. Tệp này chỉ được import() lười từ trang mô hình, không vào bó chính.
// SX-9 (docs/73): `colors` (expressId → màu) tô lại khối theo trạng thái tiến độ; khối không có trong bảng tô xám nhạt, mờ.
//   Bỏ `colors` (null) thì trả lại màu theo tệp IFC.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { IfcAPI } from 'web-ifc';
import { getToken } from '../api';
import { IfcNameTag } from './IfcNameTag';
import './bim.css';

const MESH_CAP = 400;
const UNLINKED_COLOR = '#c7ccd3';

/** SX-9: tô lại các khối theo bảng màu; giữ vật liệu gốc trong userData để trả lại khi tắt tô màu. */
type MeshLike = { isMesh?: boolean; material: unknown; userData: Record<string, unknown> };
function paint(group: { children: MeshLike[] }, colors: ReadonlyMap<number, string> | null | undefined) {
  for (const mesh of group.children) {
    if (!mesh.isMesh) continue;
    const original = (mesh.userData.originalMaterial ??= mesh.material);
    if (!colors) {
      mesh.material = original;
      continue;
    }
    const color = colors.get(mesh.userData.expressId as number);
    mesh.material = new THREE.MeshStandardMaterial({ color: color ?? UNLINKED_COLOR, transparent: !color, opacity: color ? 1 : 0.35, side: THREE.DoubleSide, roughness: 0.8 });
  }
}

/**
 * GY-0026: `nameOf` cho tên cấu kiện; `selectedId` là phần tử đang chọn. Tên phần tử đang chọn (hoặc đang rê chuột tới) hiện ngay trên khung
 * xem, khối đang chọn được viền sáng. Trước đây chỉ có mã số ở thẻ phía trên, cuộn xuống bộ xem thì không thấy.
 */
export function IfcViewport({ modelId, onPick, colors, selectedId = null, nameOf }: { modelId: string; onPick: (expressId: number) => void; colors?: ReadonlyMap<number, string> | null; selectedId?: number | null; nameOf?: (expressId: number) => string }) {
  const host = useRef<HTMLDivElement>(null);
  const groupRef = useRef<{ children: MeshLike[] } | null>(null);
  const colorsRef = useRef(colors);
  colorsRef.current = colors;
  const [message, setMessage] = useState('Đang mở mô hình…');
  const [hoverId, setHoverId] = useState<number | null>(null);
  const selectedRef = useRef<number | null>(selectedId);
  selectedRef.current = selectedId;
  useEffect(() => {
    if (groupRef.current) paint(groupRef.current, colors);
  }, [colors]);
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
    const light = new THREE.DirectionalLight('#ffffff', 1.1);
    light.position.set(10, 20, 10);
    const fill = new THREE.DirectionalLight('#ffffff', 0.35);
    fill.position.set(-10, 5, -10);
    scene.add(light, fill, new THREE.AmbientLight('#ffffff', 0.55));
    // Xoay quanh tâm mô hình: nhóm khối được dời về gốc tọa độ bên trong một trục quay.
    const pivot = new THREE.Group();
    const group = new THREE.Group();
    pivot.add(group);
    scene.add(pivot);
    groupRef.current = group;
    let distance = 40;
    const viewDir = new THREE.Vector3(0.7, 0.42, 0.7).normalize();
    const placeCamera = () => {
      camera.position.copy(viewDir.clone().multiplyScalar(distance));
      camera.lookAt(0, 0, 0);
    };
    let spinning = true;
    // Viền sáng quanh khối đang chọn, đặt trong cùng nhóm nên xoay theo mô hình.
    let outline: ReturnType<typeof THREE.LineSegments> | null = null;
    let outlined: number | null = null;
    const markSelected = () => {
      if (outlined === selectedRef.current) return;
      const target = group.children.find((child: MeshLike) => child.isMesh && child.userData.expressId === selectedRef.current);
      if (!target && selectedRef.current !== null && group.children.length === 0) return; // mô hình chưa vẽ xong
      if (outline) {
        group.remove(outline);
        outline.geometry.dispose();
        outline = null;
      }
      outlined = selectedRef.current;
      if (!target) return;
      outline = new THREE.LineSegments(new THREE.EdgesGeometry(target.geometry, 20), new THREE.LineBasicMaterial({ color: '#e4572e', depthTest: false }));
      outline.applyMatrix4(target.matrix);
      outline.renderOrder = 1;
      group.add(outline);
    };
    let drag: { x: number; y: number; moved: boolean } | null = null;
    const onDown = (event: PointerEvent) => {
      drag = { x: event.clientX, y: event.clientY, moved: false };
    };
    let hover: PointerEvent | null = null;
    const onHover = (event: PointerEvent) => {
      hover = event;
    };
    const onLeave = () => {
      hover = null;
      setHoverId(null);
    };
    const onMove = (event: PointerEvent) => {
      if (!drag) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      if (!drag.moved) return;
      spinning = false;
      pivot.rotation.y += dx * 0.01;
      pivot.rotation.x = Math.max(-1.2, Math.min(1.2, pivot.rotation.x + dy * 0.006));
      drag.x = event.clientX;
      drag.y = event.clientY;
    };
    let dragged = false;
    const onUp = () => {
      dragged = Boolean(drag?.moved);
      drag = null;
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      spinning = false;
      distance = Math.max(0.5, distance * Math.exp(event.deltaY * 0.001));
      placeCamera();
    };
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const hitAt = (event: MouseEvent): number | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(group.children.filter((child: MeshLike) => child.isMesh), false)[0];
      const expressId = hit?.object.userData.expressId;
      return typeof expressId === 'number' ? expressId : null;
    };
    const onClick = (event: MouseEvent) => {
      if (dragged) {
        dragged = false;
        return;
      }
      const expressId = hitAt(event);
      if (expressId === null) return;
      spinning = false;
      onPick(expressId);
    };
    renderer.domElement.addEventListener('pointermove', onHover);
    renderer.domElement.addEventListener('pointerleave', onLeave);
    renderer.domElement.addEventListener('click', onClick);
    renderer.domElement.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    renderer.domElement.style.cursor = 'grab';
    const spin = () => {
      if (stopped) return;
      if (spinning) pivot.rotation.y += 0.002;
      markSelected();
      // Mỗi khung hình dò nhiều nhất một lần, chỉ khi chuột vừa rê (không dò khi đang kéo xoay).
      if (hover && !drag) setHoverId(hitAt(hover));
      hover = null;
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
          // Màu theo tệp IFC (kiểu bề mặt); tệp không có màu thì dùng màu xanh xám mặc định.
          const tint = placed.color as { x: number; y: number; z: number; w: number } | undefined;
          const material = tint
            ? new THREE.MeshStandardMaterial({ color: new THREE.Color(tint.x, tint.y, tint.z), transparent: tint.w < 1, opacity: tint.w, side: THREE.DoubleSide, roughness: 0.85 })
            : new THREE.MeshStandardMaterial({ color: '#8aa4c4', side: THREE.DoubleSide });
          const mesh = new THREE.Mesh(buffer, material);
          mesh.userData.expressId = flat.expressID;
          const matrix = new THREE.Matrix4();
          matrix.fromArray(placed.flatTransformation);
          mesh.applyMatrix4(matrix);
          group.add(mesh);
        }
        api.CloseModel(model);
        if (colorsRef.current) paint(group, colorsRef.current);
        const box = new THREE.Box3().setFromObject(group);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        group.position.set(-center.x, -center.y, -center.z);
        // Khung vừa mô hình: cạnh dài nhất vừa bề ngang khung, chiều cao vừa bề dọc, chừa lề (mô hình cầu, đường thường dài và dẹt).
        const radius = Math.max(size.length() / 2, 0.5);
        const halfV = Math.PI / 6;
        const halfH = Math.atan(Math.tan(halfV) * camera.aspect);
        const longest = Math.max(size.x, size.z);
        distance = Math.max((longest / 2 / Math.tan(halfH)) * 1.35, (size.y / 2 / Math.tan(halfV)) * 1.6, radius * 0.6);
        camera.near = distance / 1000;
        camera.far = distance * 50;
        camera.updateProjectionMatrix();
        placeCamera();
        if (!stopped) setMessage(count ? `Đang xem ${count} khối. Kéo chuột để xoay, lăn chuột để phóng to, rê chuột tới một khối để xem tên, bấm để chọn.` : 'Tệp không có khối hình học để vẽ. Hãy chọn phần tử trong danh sách.');
      } catch (error) {
        if (!stopped) setMessage(error instanceof Error ? `${error.message} Vẫn chọn được phần tử trong danh sách.` : 'Không mở được bộ xem. Vẫn chọn được phần tử trong danh sách.');
      }
    })();
    spin();
    return () => {
      stopped = true;
      groupRef.current = null;
      cancelAnimationFrame(frame);
      renderer.domElement.removeEventListener('click', onClick);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointermove', onHover);
      renderer.domElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.dispose();
      node.removeChild(renderer.domElement);
    };
  }, [modelId, onPick]);
  const text = (id: number) => nameOf?.(id) ?? `Phần tử #${id}`;
  return (
    <div>
      <p className="ui-chu-phu">{message}</p>
      <div className="bim-khung">
        <div ref={host} style={{ width: '100%', minHeight: 420 }} />
        <IfcNameTag selected={selectedId === null ? null : text(selectedId)} hover={hoverId === null || hoverId === selectedId ? null : text(hoverId)} />
      </div>
    </div>
  );
}
