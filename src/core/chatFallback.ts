export const FALLBACK_MODEL = "gpt-6.2-sol";

// The shared Responses stream can report a quota before or after HTTP headers.
export function isChatQuota(status: number, body: any): boolean {
  if (status && status !== 429) return false;
  if (!body || typeof body !== "object") return false;
  const error = body.response?.error ?? body.error ?? body;
  if (status === 429 && error === "Rate limit exceeded." &&
      (body.reason === "daily" || body.reason === "hourly")) return true;
  return [error?.code, error?.type, body.code, body.type].some(code =>
    code === "subscription_sharing_usage_limit_exceeded" || code === "usage_limit_reached");
}

export class ChatQuotaError extends Error {}

export type ChatHistoryTurn = { role: "user" | "assistant"; content: string };

export function replayChat<Context>(context: Context, history: readonly ChatHistoryTurn[], message: string) {
  return [context, ...history, { role: "user" as const, content: message }];
}

// One instance belongs to one conversation. A new conversation gets a new instance.
export class ChatFallback {
  usingApi = false;

  async send<T>(args: {
    primary: (onText: (delta: string) => void) => Promise<T>;
    api: (key: string, model: string, onText: (delta: string) => void) => Promise<T>;
    readKey: () => string;
    current: () => boolean;
    switched: () => void;
    onText: (delta: string) => void;
  }): Promise<T> {
    let partial = false;
    const onText = (delta: string) => {
      if (!delta || !args.current()) return;
      partial = true;
      args.onText(delta);
    };
    if (!args.current()) throw new Error("会話が切り替わりました");
    if (this.usingApi) {
      const key = args.readKey();
      if (!key) throw new Error("この会話に使うOpenAI APIキーがありません");
      return args.api(key, FALLBACK_MODEL, onText);
    }
    try {
      return await args.primary(onText);
    } catch (error) {
      if (!(error instanceof ChatQuotaError) || partial || !args.current()) throw error;
      const key = args.readKey();
      if (!key) throw error;
      this.usingApi = true;
      args.switched();
      return args.api(key, FALLBACK_MODEL, onText);
    }
  }
}
