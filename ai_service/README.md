# EdBook AI Service

Independently deployable NestJS service for document ingestion, topic hierarchy management, question generation & reuse, and grounded student RAG using PostgreSQL (`pgvector` + RLS), Amazon Bedrock, Amazon S3, and Amazon SQS.

## Architecture

- **Controllers / Services / Repositories**:
  - `documents`: Presigned S3 PDF uploads, SHA-256 deduplication, `document_access` grants.
  - `processing`: Poppler-based PDF text extraction (`pdfinfo`, `pdftotext`, `pdfimages`, `pdftoppm`), selective multimodal page transcription, chunking, and Titan V2 embeddings.
  - `topics`: Centralised `ai.topics` taxonomy with exact, alias, and semantic equivalence matching.
  - `questions`: Repository-first reuse (including cross-document validation), bounded batch generation, exact content-hash & semantic deduplication, and authorised shared publication.
  - `rag`: Grounded student Q&A (`POST /ai/chat`) with exact + semantic answer reuse before hybrid vector/full-text document retrieval.
  - `jobs`: Persistent `ai.generation_jobs` tracking, SQS dispatch/recovery, lease heartbeats, and token/cost accounting.
  - `providers`: `Models` abstraction for Gemma 4 E2B (Bedrock Mantle), Amazon Nova Lite fallback (`ConverseCommand`), and Titan Text Embeddings V2 (512-dim).

## Prerequisites

- Node.js 22+
- PostgreSQL 15+ with `pgvector` extension
- `poppler-utils` (`pdfinfo`, `pdftotext`, `pdfimages`, `pdftoppm`)
- AWS IAM credentials (via EC2/ECS IAM role or `AWS_PROFILE`)

## Database Migrations & RLS Roles

Run core migrations using the schema-owner connection configured in `.env`:

```bash
npm run migrate
```

Build optional cosine HNSW indexes for `ai.document_chunks`, `ai.topics`, and `ai.questions`:

```bash
npm run migrate:vectors
```

For runtime tenant isolation:
- `AI_TENANT_DATABASE_URL`: Non-owner PostgreSQL role **without** `BYPASSRLS`, granted `USAGE` on `ai` and `SELECT` on `ai.*`. `Database.tenant()` verifies active RLS on startup/pool initialization and sets `ai.organisation_id` transaction-locally via `set_config('ai.organisation_id', $1, true)`.
- `AI_WRITER_DATABASE_URL`: Restricted writer role used for document grants, ingestion chunks, job state transitions, and verified writes.

## Running Locally & Docker

```bash
cp .env.example .env
npm install
npm run start:dev
```

Build and run with Docker (includes `poppler-utils` and `/health` check):

```bash
docker build -t edbook-ai-service .
docker run -p 3004:3004 --env-file .env edbook-ai-service
```

## Testing

```bash
npm run build
npm test
```
