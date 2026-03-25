export interface AiChatProduct {
    id: string;
    name: string;
    slug: string;
    price: number;
    image: string | null;
    variantId: string;
}

export interface AiChatCollection {
    id: string;
    name: string;
    slug: string;
}

export interface AddToCartAction {
    variantId: string;
    quantity: number;
    productName?: string;
}

export interface AiChatOrderLine {
    productName: string;
    quantity: number;
    slug: string;
    variantId: string;
    image: string | null;
    linePriceWithTax: number;
}

export interface AiChatOrder {
    id: string;
    code: string;
    state: string;
    total: number;
    orderPlacedAt: string | null;
    lines: AiChatOrderLine[];
    fulfillments: Array<{
        state: string;
        method: string;
        trackingCode: string | null;
    }>;
}

export interface AiCartLine {
    orderLineId: string;
    productName: string;
    variantId: string;
    quantity: number;
    linePriceWithTax: number;
}

export interface AiActiveOrder {
    id: string;
    code: string;
    totalQuantity: number;
    totalWithTax: number;
    lines: AiCartLine[];
}

export interface SetShippingAddressAction {
    fullName: string;
    streetLine1: string;
    streetLine2?: string;
    city: string;
    province: string;
    postalCode: string;
    countryCode: string;
    phoneNumber: string;
    company?: string;
}

export interface SetBillingAddressAction {
    fullName: string;
    streetLine1: string;
    streetLine2?: string;
    city: string;
    province: string;
    postalCode: string;
    countryCode: string;
    phoneNumber: string;
    company?: string;
}

export interface SetShippingMethodAction {
    shippingMethodId: string;
}

export interface ChatResult {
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

export interface StreamingChatResult {
    stream: ReadableStream<Uint8Array>;
    dataPromise: Promise<Omit<ChatResult, 'message'>>;
}

export interface ToolResult {
    products: AiChatProduct[];
    collections: AiChatCollection[];
    summary: string;
    addToCartAction?: AddToCartAction;
    orders?: AiChatOrder[];
    activeOrder?: AiActiveOrder;
    setShippingAddressAction?: SetShippingAddressAction;
    setBillingAddressAction?: SetBillingAddressAction;
    setShippingMethodAction?: SetShippingMethodAction;
}
