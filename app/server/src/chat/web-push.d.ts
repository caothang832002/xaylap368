declare module 'web-push' {
  export class WebPushError extends Error {
    statusCode: number;
    body: string | Buffer | null;
    endpoint: string;
  }

  export function sendNotification(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string | Buffer | null,
    options?: {
      TTL?: number;
      vapidDetails?: { subject: string; publicKey: string; privateKey: string };
    },
  ): Promise<{ statusCode: number; body: string; headers: Record<string, string> }>;
}
