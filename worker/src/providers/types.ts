// Policy: Official, key-based APIs only. Never add scraping, browser automation,
// session tokens, reverse-engineered endpoints, or any other unofficial way to
// reach ChatGPT (including the free plan) or any consumer web app.

export type Emotion = "happy" | "confused" | "speaking";

export type ResponseLength = "short" | "normal" | "detailed";

export interface NormalizedAudioInput {
  base64: string;
  mime: string;
}

export interface NormalizedProviderRequest {
  text?: string;
  audio?: NormalizedAudioInput;
  systemPrompt: string;
  maxOutputTokens: number;
  useSearch: boolean;
}

export interface ProviderUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ProviderResult {
  reply: string;
  emotion: Emotion;
  searched: boolean;
  finishReason: string;
  usage: ProviderUsage;
}

export interface AIProvider {
  readonly name: string;
  readonly model: string;
  readonly supportsAudio: boolean;
  readonly supportsSearch: boolean;
  generate(req: NormalizedProviderRequest): Promise<ProviderResult>;
}

export class ProviderCallError extends Error {
  readonly code: string;
  readonly status: number;
  readonly publicMessage: string;

  constructor(code: string, status: number, publicMessage: string) {
    super(publicMessage);
    this.code = code;
    this.status = status;
    this.publicMessage = publicMessage;
  }
}
