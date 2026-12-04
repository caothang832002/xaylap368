// M29-9 (docs/62 mục 4.7, 8): cổng nhà cung cấp cuộc gọi. Phần mềm không gắn chặt một hãng.
export interface JoinTokenInput {
  phienId: string;
  phong: string;
  danhTinh: string;
  tenHienThi: string;
  ttlSeconds: number;
  nowMs: number;
}

export interface RoomInput {
  phong: string;
  soNguoiToiDa: number;
}

/** Quyền vào phòng: nói và nghe. Không gửi họ tên. */
export interface CallMediaGrant {
  roomJoin: true;
  canPublish: true;
  canSubscribe: true;
}

export interface CallProvider {
  createRoom(input: RoomInput): Promise<void>;
  issueJoinToken(input: JoinTokenInput): Promise<{ ma: string; hetHanLuc: Date; quyen: CallMediaGrant }>;
  endRoom(phong: string): Promise<void>;
  /** Chưa lưu tệp. Việc lưu bản ghi là M29-11. */
  startRecording(phong: string): Promise<{ ma: string }>;
  stopRecording(ma: string): Promise<void>;
  verifyWebhook(raw: Buffer, authorization: string | undefined): Promise<boolean>;
  /**
   * M29-10: kiểm tra nối được máy chủ gọi hay không.
   * `thieu-dia-chi` và `thieu-khoa` phải trả về mà không mở mạng.
   */
  ping(): Promise<'on' | 'thieu-dia-chi' | 'thieu-khoa'>;
}

export const PUBLISH_AND_SUBSCRIBE: CallMediaGrant = { roomJoin: true, canPublish: true, canSubscribe: true };
