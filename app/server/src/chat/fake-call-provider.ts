// M29-9: nhà cung cấp giả lập. Không mở mạng. Dùng trong bài kiểm thử và khi cấu hình là GIA_LAP.
import { randomOpaque, signJoinToken, verifyFakeWebhook } from './call-rules.js';
import { PUBLISH_AND_SUBSCRIBE, type CallProvider, type JoinTokenInput, type RoomInput } from './call-provider.js';

export class FakeCallProvider implements CallProvider {
  async createRoom(_input: RoomInput): Promise<void> {
    return undefined;
  }

  async issueJoinToken(input: JoinTokenInput): Promise<{ ma: string; hetHanLuc: Date; quyen: typeof PUBLISH_AND_SUBSCRIBE }> {
    const signed = signJoinToken(
      { phienId: input.phienId, danhTinh: input.danhTinh, phong: input.phong },
      input.ttlSeconds,
      input.nowMs,
    );
    return { ma: signed.token, hetHanLuc: signed.hetHanLuc, quyen: PUBLISH_AND_SUBSCRIBE };
  }

  async endRoom(_phong: string): Promise<void> {
    return undefined;
  }

  async startRecording(_phong: string): Promise<{ ma: string }> {
    return { ma: randomOpaque('ghi') };
  }

  async stopRecording(_ma: string): Promise<void> {
    return undefined;
  }

  async verifyWebhook(raw: Buffer, authorization: string | undefined): Promise<boolean> {
    return verifyFakeWebhook(raw, authorization);
  }

  async ping(): Promise<'on'> {
    return 'on';
  }
}
