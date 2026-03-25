export const AI_ASSISTANT_OPTIONS = Symbol('AI_ASSISTANT_OPTIONS');
export const EMBEDDING_DIMENSIONS = 1536;
export const EMBED_ALL_QUEUE_NAME = 'embed-all';
export const SIMILARITY_THRESHOLD = 0.28;
export const FALLBACK_MIN_SCORE = 0.25;
export const MAX_CHAT_PRODUCTS = 5;
export const MAX_CHAT_COLLECTIONS = 3;

export function formatPrice(cents: number): string {
    return `$${(cents / 100).toFixed(2)}`;
}

export interface AiAssistantPluginOptions {
    openaiApiKey: string;
    embeddingModel?: string;
    assetBaseUrl?: string;
    enableConversationCache?: boolean;
    azureOpenai?: {
        apiKey: string;
        resourceName: string;
        deploymentName: string;
    };
}
