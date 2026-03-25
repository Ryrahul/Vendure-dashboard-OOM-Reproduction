import { DeepPartial } from '@vendure/common/lib/shared-types';
import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { ProductVariant, VendureEntity } from '@vendure/core';
import { EMBEDDING_DIMENSIONS } from '../constants';
@Entity('variant_embedding')
export class VariantEmbedding extends VendureEntity {
    constructor(input?: DeepPartial<VariantEmbedding>) {
        super(input);
    }

    @ManyToOne(() => ProductVariant, { onDelete: 'CASCADE' })
    @JoinColumn()
    productVariant: ProductVariant;

    @Column()
    productVariantId: number;

    @Column({ type: 'vector', length: EMBEDDING_DIMENSIONS, select: false, nullable: true })
    embedding?: string;
}
