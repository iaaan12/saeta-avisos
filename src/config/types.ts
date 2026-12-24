export type AiProviderName = 'gemini' | 'nvidia' | 'cerebras';

export interface AppConfig {
  telegramBotToken: string;
  telegramTestBotToken: string | null;
  useTelegramTestBot: boolean;
  telegramOwnerChatId: string | null;
  dataEncryptionKey: string | null;
  geminiApiKey: string | null;
  nvidiaApiKey: string | null;
  cerebrasApiKey: string | null;
  aiPrimaryProvider: AiProviderName;
  aiFallbackProvider: AiProviderName;
  aiTestProvider: AiProviderName;
  geminiModel: string;
  nvidiaModel: string;
  cerebrasModel: string;
  aiTimeoutMs: number;
  aiMaxToolIterations: number;
  aiGlobalConcurrency: number;
  aiPerUserRateLimit: number;
  aiOwnerRateLimit: number;
  aiChatQueueLimit: number;
  saetaBaseUrl: string;
  maxConcurrentRequests: number;
  defaultPollIntervalSeconds: number;
  allLinesPollIntervalSeconds: number;
  cleanupIntervalMinutes: number;
  catalogSyncIntervalHours: number;
  defaultWalkingTimeMinutes: number;
  defaultSafetyMarginMinutes: number;
  enableSaldoAutomatico: boolean;
  autoSyncCatalogOnStartup: boolean;
  publicBaseUrl: string | null;
}
