# Document Ingestion Lambda Deployment Guide

## Architecture Overview

- **EC2 (NestJS `ai_service`)**: Handles public APIs, RBAC authentication, presigned S3 uploads, job lifecycle management, question generation, RAG, and all PostgreSQL (`pgvector` + RLS) persistence.
- **SQS Ingestion Queue + DLQ**: Receives `document-ingestion` job messages (`{ "id": "<jobId>" }`). Non-ingestion jobs (`question-generation`, `embedding-generation`, `topic-extraction`) remain on `AI_QUEUE_URL`.
- **AWS Lambda (Node.js 22 ARM64 Container)**: Streams source documents from S3 to `/tmp`, extracts native text and tables locally (PDF, images, DOC/DOCX, CSV, XLS/XLSX, PPT/PPTX, TXT), invokes the configured multimodal LLM only for visual content, generates embeddings, and persists chunks/checkpoints/usage through authenticated `/internal/jobs/*` NestJS endpoints.
- **No Direct Database Access**: Lambda has zero PostgreSQL credentials or network access to RDS.

## Prerequisites

1. Build and push the ARM64 Lambda container image (`ai_service/Dockerfile.lambda`) to ECR:
   ```bash
   docker buildx build --platform linux/arm64 \
     -f ai_service/Dockerfile.lambda \
     -t <ECR_REGISTRY>/<REPO>:ai_ingestion_lambda-<TAG> \
     --push ai_service
   ```
2. Configure EC2 `/etc/edumanage/ai.env` with:
   - `AI_INGESTION_QUEUE_URL=<IngestionQueueUrl from CloudFormation outputs>`
   - `AI_INTERNAL_TOKEN=<long random secret matching Lambda InternalToken>`
3. Grant the EC2 AI role `sqs:SendMessage` on `IngestionQueue` (see `iam/ec2-ai-service-policy.json`).

## Deploy Infrastructure

Deploy `ai_service/infra/template.yaml` with `EnableSqsEventSource=false` initially:

```bash
aws cloudformation deploy \
  --template-file ai_service/infra/template.yaml \
  --stack-name edbook-ai-ingestion-dev \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides \
    EnvironmentName=dev \
    ImageUri=<ECR_REGISTRY>/<REPO>:ai_ingestion_lambda-<TAG> \
    AiBucketName=<AI_BUCKET> \
    InternalApiUrl=https://<EC2_OR_ALB_INTERNAL_BASE_URL> \
    InternalToken=<AI_INTERNAL_TOKEN> \
    Ec2AiRoleArn=<EC2_ROLE_ARN> \
    EnableSqsEventSource=false
```

## Verification Before Enabling Event Source

1. Run build, unit tests, and integration tests:
   ```bash
   cd ai_service
   npm run lint
   npm run build
   npm test
   npm run test:e2e
   ```
2. Invoke the Lambda manually with a synthetic SQS test event or verify `/internal/jobs/:id/claim` reachability from Lambda.
3. Once verified, enable the SQS event source mapping:
   ```bash
   aws lambda update-event-source-mapping \
     --uuid <EventSourceMappingId> \
     --enabled
   ```
   Or redeploy the CloudFormation stack with `EnableSqsEventSource=true`.
