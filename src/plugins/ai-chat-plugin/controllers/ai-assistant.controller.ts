import { Body, Controller, Inject, Post, Req, Res, Logger } from '@nestjs/common';
import { Request, Response } from 'express';
import { RequestContextService, CustomerService, SessionService, ConfigService } from '@vendure/core';

import { ConversationCacheService } from '../services/chat/conversation-cache.service';
import { AI_ASSISTANT_OPTIONS, type AiAssistantPluginOptions } from '../constants';
import { AddToCartAction, AiActiveOrder, AiChatCollection, AiChatOrder, AiChatProduct, SetBillingAddressAction, SetShippingAddressAction, SetShippingMethodAction } from '../services/chat/types';
import { AiChatService } from '../services/chat/ai-chat.service';

export interface AiChatRequest {
    message?: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    messages?: Array<{
        role: string;
        content?: string;
        parts?: Array<{ type: string; text?: string; [key: string]: unknown }>;
        [key: string]: unknown;
    }>;
    conversationId?: string;
}

export interface AiChatResponse {
    message: string;
    products: AiChatProduct[];
    collections: AiChatCollection[];
    addToCartAction?: AddToCartAction;
    orders?: AiChatOrder[];
    activeOrder?: AiActiveOrder;
    setShippingAddressAction?: SetShippingAddressAction;
    setBillingAddressAction?: SetBillingAddressAction;
    setShippingMethodAction?: SetShippingMethodAction;
}

@Controller('ai-assistant')
export class AiAssistantController {
    private readonly logger = new Logger(AiAssistantController.name);

    private readonly cacheEnabled: boolean;

    constructor(
        @Inject(AI_ASSISTANT_OPTIONS) private options: AiAssistantPluginOptions,
        private requestContextService: RequestContextService,
        private customerService: CustomerService,
        private sessionService: SessionService,
        private configService: ConfigService,
        private aiChatService: AiChatService,
        private conversationCacheService: ConversationCacheService,
    ) {
        this.cacheEnabled = options.enableConversationCache !== false;
        this.logger.log(`Conversation cache: ${this.cacheEnabled ? 'enabled' : 'disabled'}`);
    }

    private extractMessageAndHistory(body: AiChatRequest): {
        message: string;
        history: Array<{ role: 'user' | 'assistant'; content: string }>;
    } {
        if (body.messages && Array.isArray(body.messages) && body.messages.length > 0) {
            const msgs = body.messages;
            const lastUserMsg = [...msgs].reverse().find(m => m.role === 'user');
            const message = lastUserMsg ? this.getTextFromUIMessage(lastUserMsg) : '';

            const lastUserIndex = msgs.lastIndexOf(lastUserMsg!);
            const historyMsgs = lastUserIndex > 0 ? msgs.slice(0, lastUserIndex) : [];
            const history = historyMsgs
                .filter(m => m.role === 'user' || m.role === 'assistant')
                .map(m => ({
                    role: m.role as 'user' | 'assistant',
                    content: m.role === 'assistant'
                        ? this.getAssistantTextWithToolContext(m)
                        : this.getTextFromUIMessage(m),
                }))
                .filter(m => m.content.length > 0);

            return { message: message.trim(), history };
        }

        return {
            message: (body.message ?? '').trim(),
            history: (body.history ?? []).map(msg => ({
                role: msg.role as 'user' | 'assistant',
                content: msg.content,
            })),
        };
    }

    private getTextFromUIMessage(msg: Record<string, unknown>): string {
        if (Array.isArray(msg.parts)) {
            return (msg.parts as Array<Record<string, unknown>>)
                .filter(p => p.type === 'text' && typeof p.text === 'string')
                .map(p => p.text as string)
                .join('');
        }
        if (typeof msg.content === 'string') {
            return msg.content;
        }
        return '';
    }

    private getAssistantTextWithToolContext(msg: Record<string, unknown>): string {
        if (!Array.isArray(msg.parts)) {
            return typeof msg.content === 'string' ? msg.content : '';
        }
        const parts: string[] = [];
        for (const p of msg.parts as Array<Record<string, unknown>>) {
            if (p.type === 'text' && typeof p.text === 'string') {
                parts.push(p.text);
            }
            if (typeof p.type === 'string' && p.state === 'output-available' && p.output) {
                const output = p.output as Record<string, unknown>;
                if (typeof output.summary === 'string') {
                    parts.push(`[Tool result: ${output.summary}]`);
                }
            }
        }
        return parts.join('\n');
    }

    private async resolveHistory(body: AiChatRequest): Promise<{
        message: string;
        history: Array<{ role: 'user' | 'assistant'; content: string }>;
        conversationId?: string;
    }> {
        const { message, history: bodyHistory } = this.extractMessageAndHistory(body);
        const conversationId = body.conversationId;

        if (this.cacheEnabled && conversationId) {
            const cached = await this.conversationCacheService.getHistory(conversationId);
            const history = cached?.messages ?? [];
            this.logger.log(
                `[CACHE] Conversation ${conversationId}: ${history.length} cached messages (skipped ${bodyHistory.length} from request body)`,
            );
            return { message, history, conversationId };
        }

        return { message, history: bodyHistory };
    }

    private async resolveAuthContext(req: Request) {
        const authHeader = req.get('Authorization');
        const tokenMatch = authHeader?.trim().match(/^bearer\s(.+)$/i);
        const sessionToken = tokenMatch?.[1];

        this.logger.log(`[AUTH] Session token present: ${!!sessionToken}`);

        let session;
        if (sessionToken) {
            session = await this.sessionService.getSessionFromToken(sessionToken);
            this.logger.log(`[AUTH] Session found: ${!!session}, userId: ${session?.user?.id ?? 'NONE'}`);
        }

        const ctx = await this.requestContextService.fromRequest(req, undefined, undefined, session);
        this.logger.log(`[AUTH] ctx.activeUserId: ${ctx.activeUserId ?? 'NONE'}`);

        let customerId: string | number | undefined;
        if (ctx.activeUserId) {
            const customer = await this.customerService.findOneByUserId(ctx, ctx.activeUserId);
            customerId = customer?.id;
            this.logger.log(`[AUTH] customerId: ${customerId ?? 'NONE'}`);
        }

        return { ctx, customerId };
    }

    @Post('chat')
    async chat(@Body() body: AiChatRequest, @Req() req: Request): Promise<AiChatResponse> {
        const { ctx, customerId } = await this.resolveAuthContext(req);
        const { message: query, history, conversationId } = await this.resolveHistory(body);

        if (!query) {
            return {
                message: 'Hi! I\'m your shopping assistant. How can I help you today? You can ask me about products, collections, your orders, or anything about our store.',
                products: [],
                collections: [],
            };
        }

        const result = await this.aiChatService.chat(ctx, query, history, customerId);

        if (conversationId) {
            await this.conversationCacheService.appendMessages(
                conversationId,
                query,
                result.message,
                customerId,
            );
        }

        return {
            message: result.message,
            products: result.products,
            collections: result.collections,
            addToCartAction: result.addToCartAction,
            orders: result.orders,
            activeOrder: result.activeOrder,
            setShippingAddressAction: result.setShippingAddressAction,
            setBillingAddressAction: result.setBillingAddressAction,
            setShippingMethodAction: result.setShippingMethodAction,
        };
    }

    @Post('stream')
    async stream(@Body() body: AiChatRequest, @Req() req: Request, @Res() res: Response): Promise<void> {
        const { ctx, customerId } = await this.resolveAuthContext(req);
        const { message: query, history, conversationId } = await this.resolveHistory(body);

        if (!query) {
            res.setHeader('Content-Type', 'application/json');
            res.status(200).json({
                message: 'Hi! I\'m your shopping assistant. How can I help you today?',
                products: [],
                collections: [],
            });
            return;
        }

        const streamResult = this.aiChatService.streamChat(ctx, query, history, customerId);

        const streamResponse = streamResult.toUIMessageStreamResponse();

        res.status(streamResponse.status ?? 200);
        streamResponse.headers.forEach((value: string, key: string) => {
            res.setHeader(key, value);
        });

        if (streamResponse.body) {
            const reader = streamResponse.body.getReader();
            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    res.write(value);
                }
            } catch (e) {
                this.logger.error(`Stream error: ${e}`);
            } finally {
                res.end();
            }
        } else {
            res.end();
        }

        if (conversationId) {
            try {
                const fullText = await streamResult.text;
                await this.conversationCacheService.appendMessages(
                    conversationId,
                    query,
                    fullText,
                    customerId,
                );
            } catch (e) {
                this.logger.error(`Failed to cache conversation turn: ${e}`);
            }
        }
    }
}
