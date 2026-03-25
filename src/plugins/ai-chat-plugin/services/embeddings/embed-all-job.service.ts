import { Injectable, OnModuleInit } from '@nestjs/common';
import {
    JobQueueService,
    JobQueue,
    RequestContextService,
    TransactionalConnection,
    Product,
    ProductVariant,
    Collection,
} from '@vendure/core';
import { EMBED_ALL_QUEUE_NAME } from '../../constants';
import { EmbeddingService } from './embedding.service';
import { ProductEmbeddingService } from './product-embedding.service';
import { VariantEmbeddingService } from './variant-embedding.service';
import { CollectionEmbeddingService } from './collection-embedding.service';

export type EmbedAllJobData = Record<string, never>;

const RATE_LIMIT_PER_MINUTE = 90;
const MAX_RETRIES = 3;


@Injectable()
export class EmbedAllJobService implements OnModuleInit {
    private jobQueue!: JobQueue<EmbedAllJobData>;

    constructor(
        private jobQueueService: JobQueueService,
        private requestContextService: RequestContextService,
        private connection: TransactionalConnection,
        private embeddingService: EmbeddingService,
        private productEmbeddingService: ProductEmbeddingService,
        private variantEmbeddingService: VariantEmbeddingService,
        private collectionEmbeddingService: CollectionEmbeddingService,
    ) {}

    async onModuleInit() {
        this.jobQueue = await this.jobQueueService.createQueue({
            name: EMBED_ALL_QUEUE_NAME,
            process: async () => {
                const ctx = await this.requestContextService.create({
                    apiType: 'admin',
                });
                await this.runEmbedAll(ctx);
            },
        });
    }

    async enqueue(): Promise<{ jobId: string }> {
        const job = await this.jobQueue.add({});
        return { jobId: String(job.id) };
    }

    private requestTimestamps: number[] = [];

    private async rateLimitedEmbed(text: string): Promise<number[]> {
        const now = Date.now();
        this.requestTimestamps = this.requestTimestamps.filter(t => now - t < 60_000);

        if (this.requestTimestamps.length >= RATE_LIMIT_PER_MINUTE) {
            const oldestTs = this.requestTimestamps[0];
            const waitMs = 60_000 - (now - oldestTs) + 500; // +500ms buffer
            console.log(`[embed-all] Rate limit reached, waiting ${Math.round(waitMs / 1000)}s...`);
            await sleep(waitMs);
            this.requestTimestamps = this.requestTimestamps.filter(t => Date.now() - t < 60_000);
        }

        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
            try {
                this.requestTimestamps.push(Date.now());
                return await this.embeddingService.embed(text);
            } catch (err: any) {
                const is429 = err?.status === 429 || err?.message?.includes('429');
                if (is429 && attempt < MAX_RETRIES) {
                    const retryDelay = attempt * 4_000;
                    console.log(`[embed-all] 429 rate limited, retry ${attempt}/${MAX_RETRIES} in ${retryDelay / 1000}s...`);
                    await sleep(retryDelay);
                    this.requestTimestamps = this.requestTimestamps.filter(t => Date.now() - t < 60_000);
                    continue;
                }
                throw err;
            }
        }
        throw new Error('rateLimitedEmbed: exhausted retries');
    }

    private async runEmbedAll(ctx: unknown): Promise<void> {
        const reqCtx = ctx as any;
        const conn = this.connection.rawConnection;
        const productRepo = conn.getRepository(Product);
        const variantRepo = conn.getRepository(ProductVariant);
        const collectionRepo = conn.getRepository(Collection);

        this.requestTimestamps = [];

        const products = await productRepo.find({
            relations: ['translations'],
        });
        let embedded = 0;
        const total = products.length;
        for (const product of products) {
            const text = buildProductText(product);
            if (text.trim()) {
                try {
                    const embedding = await this.rateLimitedEmbed(text);
                    await this.productEmbeddingService.upsertEmbedding(
                        reqCtx,
                        product.id as number,
                        embedding,
                    );
                    embedded++;
                    if (embedded % 25 === 0) {
                        console.log(`[embed-all] Products: ${embedded}/${total}`);
                    }
                } catch (e) {
                    console.error('[embed-all] product', product.id, e);
                }
            }
        }
        console.log(`[embed-all] Products done: ${embedded}/${total}`);

        const variants = await variantRepo.find({
            relations: ['translations', 'product', 'product.translations'],
        });
        embedded = 0;
        const varTotal = variants.length;
        for (const variant of variants) {
            const text = buildVariantText(variant);
            if (text.trim()) {
                try {
                    const embedding = await this.rateLimitedEmbed(text);
                    await this.variantEmbeddingService.upsertEmbedding(
                        reqCtx,
                        variant.id as number,
                        embedding,
                    );
                    embedded++;
                    if (embedded % 50 === 0) {
                        console.log(`[embed-all] Variants: ${embedded}/${varTotal}`);
                    }
                } catch (e) {
                    console.error('[embed-all] variant', variant.id, e);
                }
            }
        }
        console.log(`[embed-all] Variants done: ${embedded}/${varTotal}`);

        const collections = await collectionRepo.find({
            relations: ['translations'],
        });
        embedded = 0;
        for (const collection of collections) {
            const text = buildCollectionText(collection);
            if (text.trim()) {
                try {
                    const embedding = await this.rateLimitedEmbed(text);
                    await this.collectionEmbeddingService.upsertEmbedding(
                        reqCtx,
                        collection.id as number,
                        embedding,
                    );
                    embedded++;
                } catch (e) {
                    console.error('[embed-all] collection', collection.id, e);
                }
            }
        }
        console.log(`[embed-all] Collections done: ${embedded}/${collections.length}`);
        console.log('[embed-all] All embeddings complete!');
    }
}

function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function buildProductText(product: Product): string {
    const parts: string[] = [];
    for (const t of (product.translations as { name?: string; description?: string }[]) || []) {
        if (t?.name) parts.push(String(t.name));
        if (t?.description) parts.push(String(t.description));
    }
    return parts.join(' ').trim();
}

function buildVariantText(
    variant: ProductVariant & { product?: Product; translations?: { name?: string }[] },
): string {
    const parts: string[] = [];
    for (const t of variant.translations || []) {
        if (t?.name) parts.push(String(t.name));
    }
    const sku = (variant as { sku?: string }).sku;
    if (sku) parts.push(sku);
    if (variant.product) {
        for (const pt of (variant.product as Product & { translations?: { name?: string }[] })
            .translations || []) {
            if (pt?.name) parts.push(String(pt.name));
        }
    }
    return parts.join(' ').trim();
}

function buildCollectionText(
    collection: Collection & { translations?: { name?: string; description?: string }[] },
): string {
    const parts: string[] = [];
    for (const t of collection.translations || []) {
        if (t?.name) parts.push(String(t.name));
        if (t?.description) parts.push(String(t.description));
    }
    return parts.join(' ').trim();
}
