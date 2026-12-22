// Kiểm kiểu không nạp @types/three (làm lệnh tsc vượt 4 GB). Tệp này không chạy trên trình duyệt:
// vite.config.ts ánh xạ tên gói `three` về gói thật khi đóng gói.
export const WebGLRenderer: any = undefined;
export const Scene: any = undefined;
export const Color: any = undefined;
export const PerspectiveCamera: any = undefined;
export const DirectionalLight: any = undefined;
export const AmbientLight: any = undefined;
export const Group: any = undefined;
export const Raycaster: any = undefined;
export const Vector2: any = undefined;
export const Vector3: any = undefined;
export const BufferGeometry: any = undefined;
export const BufferAttribute: any = undefined;
export const Mesh: any = undefined;
export const MeshStandardMaterial: any = undefined;
export const MeshBasicMaterial: any = undefined;
export const Matrix4: any = undefined;
export const Box3: any = undefined;
export const SphereGeometry: any = undefined;
export const TextureLoader: any = undefined;
export const DoubleSide: any = undefined;
export const LineSegments: any = undefined;
export const EdgesGeometry: any = undefined;
export const LineBasicMaterial: any = undefined;
