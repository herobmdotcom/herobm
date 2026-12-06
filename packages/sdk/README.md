# @herobm/sdk

This package contains the auto-generated TypeScript SDK for the HeroBM API.

The SDK is generated using [Orval](https://orval.dev/) from the OpenAPI specification produced by the `apps/api` NestJS backend.

## Generation

Do **not** edit the generated code in `src/` directly. Instead, modify the controllers and DTOs in `apps/api`, add proper Swagger decorators (`@ApiProperty()`, `@ApiOkResponse()`, etc.), and then regenerate the SDK.

To regenerate the SDK from the root of the monorepo:

```bash
make dev-generate-sdk
```

This command will:
1. Build the API project.
2. Run the `generate-openapi.js` script to output `openapi.json`.
3. Run Orval to generate the strictly-typed Fetch client (`customFetch`) in `packages/sdk/src`.

## Usage

In the Next.js frontend (`apps/ops-portal`), the SDK is imported and configured via the `@herobm/sdk` workspace package (see `apps/ops-portal/lib/api.ts`). For Node.js / server-side integrations, `@herobm/sdk` also exports the `HeroBM` client and `WebhookReceiver` helpers.

### Configuration
Configure the Fetch mutator using `setSdkConfig` during app initialization:

```typescript
import { setSdkConfig } from '@herobm/sdk';

setSdkConfig({
  baseUrl: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001',
  // Portal uses httpOnly session cookies (credentials: 'same-origin');
  // programmatic clients may supply getToken or getApiKey instead:
  getApiKey: () => process.env.HEROBM_API_KEY,
  onUnauthorized: () => {
    // Handle 401 redirect or token refresh
  },
});
```

### Making Requests

Simply import the SDK methods. They map directly to the API controllers and are strictly typed.

```typescript
import * as api from '@herobm/sdk';

// Automatically typed Request & Response DTOs
const res = await api.productsControllerFindAll();
setProducts(res.data); // res.data is properly typed as ProductResponseDto[]

const newProduct = await api.productsControllerCreate({ name: 'New Item', code: 'ITM-01' });
```

## Strict Typings Policy

**No `any` casting is allowed.** 

ESLint (`@typescript-eslint/no-explicit-any` in `apps/ops-portal/eslint.config.mjs`) and the structural test (`infra/tests/test_no_untyped_api_boundaries.ts`) enforce that frontend code never uses `as any` or `: any` when interacting with the API SDK. 

If you find that an endpoint returns `unknown` or lacks specific property types:
1. Go to the corresponding controller in `apps/api`.
2. Ensure you have properly annotated the endpoint using `@ApiOkResponse({ type: MyResponseDto })`.
3. Ensure all properties in `MyResponseDto` have `@ApiProperty()` decorators.
4. Run `make dev-generate-sdk` to fix the types at the source.
