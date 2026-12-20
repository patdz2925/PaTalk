import {
  type AIProvider,
  type NormalizedProviderRequest,
  ProviderCallError,
  type ProviderResult,
} from "./types";

// TODO: Wire up the official OpenAI API (https://api.openai.com/v1/responses)
// using an OPENAI_API_KEY Wrangler secret (paid API billing required; not included
// with ChatGPT Free). Do not use scraping, session tokens, or unofficial endpoints.
export class OpenAIProvider implements AIProvider {
  readonly name = "openai";
  readonly model = "gpt-4o-mini";
  readonly supportsAudio = false;
  readonly supportsSearch = false;

  async generate(_req: NormalizedProviderRequest): Promise<ProviderResult> {
    throw new ProviderCallError("provider_not_configured", 501, "OpenAI provider is not configured.");
  }
}
