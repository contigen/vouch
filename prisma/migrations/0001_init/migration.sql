-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Verdict" AS ENUM ('VERIFIED_HUMAN', 'NEW_EXPLORER', 'SUSPECTED_BOT');

-- CreateEnum
CREATE TYPE "DropType" AS ENUM ('WAITLIST', 'EVENT_PASS');

-- CreateEnum
CREATE TYPE "DropStatus" AS ENUM ('PENDING', 'PUBLISHED', 'CLOSED', 'DELETED');

-- CreateEnum
CREATE TYPE "PriceClass" AS ENUM ('FACE', 'SURGE', 'BOND', 'FACE_PLUS_BOND', 'FACE_REFERRED');

-- CreateEnum
CREATE TYPE "ProofSource" AS ENUM ('WEB', 'BLINK', 'SIMULATOR', 'WIDGET');

-- CreateEnum
CREATE TYPE "ReferralStatus" AS ENUM ('UNUSED', 'RESERVED', 'CONSUMED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSignInAt" TIMESTAMP(3),
    "consentVersion" INTEGER,
    "consentAcceptedAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthNonce" (
    "id" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),

    CONSTRAINT "AuthNonce_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DropImage" (
    "sha256" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "bytes" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DropImage_pkey" PRIMARY KEY ("sha256")
);

-- CreateTable
CREATE TABLE "Drop" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "creatorWallet" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "type" "DropType" NOT NULL,
    "status" "DropStatus" NOT NULL DEFAULT 'PENDING',
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "imageSha256" TEXT,
    "basePriceLamports" BIGINT NOT NULL,
    "maxSupply" INTEGER NOT NULL,
    "gatedContentHash" TEXT NOT NULL,
    "onchainAddress" TEXT,
    "createTx" TEXT,
    "tokenQuotingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "referralsPerHuman" INTEGER NOT NULL DEFAULT 2,
    "secretCiphertext" BYTEA,
    "secretIv" BYTEA,
    "secretTag" BYTEA,
    "secretKeyVersion" INTEGER,
    "lastChainState" JSONB,
    "lastChainReadAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pendingExpiresAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Drop_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationProof" (
    "id" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "userId" TEXT,
    "source" "ProofSource" NOT NULL,
    "scorerVersion" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "verdict" "Verdict" NOT NULL,
    "auditTrail" JSONB NOT NULL,
    "derivedInputs" JSONB NOT NULL,
    "referenceTime" INTEGER NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VerificationProof_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProofCall" (
    "id" TEXT NOT NULL,
    "proofId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "endpointTemplate" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "query" JSONB NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL,
    "httpStatus" INTEGER NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "bodySnapshot" BYTEA,
    "snapshotExpiresAt" TIMESTAMP(3),

    CONSTRAINT "ProofCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attestation" (
    "id" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "proofId" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "dropAddress" TEXT NOT NULL,
    "priceClass" "PriceClass" NOT NULL,
    "requiredLamports" BIGINT NOT NULL,
    "score" INTEGER NOT NULL,
    "verdict" "Verdict" NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Attestation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClaimRecord" (
    "id" TEXT NOT NULL,
    "dropId" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "attestationId" TEXT,
    "verdict" "Verdict" NOT NULL,
    "priceClass" "PriceClass" NOT NULL,
    "receiptAddress" TEXT NOT NULL,
    "txSignature" TEXT NOT NULL,
    "paidLamports" BIGINT NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClaimRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BondRecord" (
    "id" TEXT NOT NULL,
    "dropId" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "escrowAddress" TEXT NOT NULL,
    "lamports" BIGINT NOT NULL,
    "stakedAt" TIMESTAMP(3) NOT NULL,
    "unlockAt" TIMESTAMP(3) NOT NULL,
    "refundedAt" TIMESTAMP(3),
    "stakeTx" TEXT NOT NULL,
    "refundTx" TEXT,

    CONSTRAINT "BondRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Referral" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "dropId" TEXT NOT NULL,
    "issuerWallet" TEXT NOT NULL,
    "status" "ReferralStatus" NOT NULL DEFAULT 'UNUSED',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "reservedFor" TEXT,
    "reservedUntil" TIMESTAMP(3),
    "consumedByWallet" TEXT,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Referral_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimitBucket" (
    "key" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key","windowStart")
);

-- CreateTable
CREATE TABLE "VerificationLease" (
    "walletAddress" TEXT NOT NULL,
    "holderId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VerificationLease_pkey" PRIMARY KEY ("walletAddress")
);

-- CreateTable
CREATE TABLE "VerificationEvent" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "walletTrunc" TEXT NOT NULL,
    "dropId" TEXT,
    "source" "ProofSource" NOT NULL,
    "score" INTEGER,
    "verdict" "Verdict",
    "cacheHit" BOOLEAN NOT NULL,
    "cgCalls" INTEGER NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "outcome" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceStatus" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceStatus_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ReputationSite" (
    "id" TEXT NOT NULL,
    "siteKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "allowedOrigins" TEXT[],
    "ownerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReputationSite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WidgetResult" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "verdict" "Verdict" NOT NULL,
    "band" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "signature" TEXT NOT NULL,

    CONSTRAINT "WidgetResult_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_walletAddress_key" ON "User"("walletAddress");

-- CreateIndex
CREATE UNIQUE INDEX "AuthNonce_nonce_key" ON "AuthNonce"("nonce");

-- CreateIndex
CREATE INDEX "AuthNonce_walletAddress_consumedAt_idx" ON "AuthNonce"("walletAddress", "consumedAt");

-- CreateIndex
CREATE INDEX "AuthNonce_expiresAt_idx" ON "AuthNonce"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Drop_slug_key" ON "Drop"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Drop_onchainAddress_key" ON "Drop"("onchainAddress");

-- CreateIndex
CREATE UNIQUE INDEX "Drop_createTx_key" ON "Drop"("createTx");

-- CreateIndex
CREATE INDEX "Drop_status_publishedAt_idx" ON "Drop"("status", "publishedAt");

-- CreateIndex
CREATE INDEX "Drop_creatorWallet_createdAt_idx" ON "Drop"("creatorWallet", "createdAt");

-- CreateIndex
CREATE INDEX "Drop_status_pendingExpiresAt_idx" ON "Drop"("status", "pendingExpiresAt");

-- CreateIndex
CREATE INDEX "VerificationProof_walletAddress_completedAt_idx" ON "VerificationProof"("walletAddress", "completedAt" DESC);

-- CreateIndex
CREATE INDEX "VerificationProof_expiresAt_idx" ON "VerificationProof"("expiresAt");

-- CreateIndex
CREATE INDEX "ProofCall_snapshotExpiresAt_idx" ON "ProofCall"("snapshotExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProofCall_proofId_seq_key" ON "ProofCall"("proofId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "Attestation_nonce_key" ON "Attestation"("nonce");

-- CreateIndex
CREATE INDEX "Attestation_walletAddress_issuedAt_idx" ON "Attestation"("walletAddress", "issuedAt");

-- CreateIndex
CREATE INDEX "Attestation_expiresAt_idx" ON "Attestation"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClaimRecord_attestationId_key" ON "ClaimRecord"("attestationId");

-- CreateIndex
CREATE UNIQUE INDEX "ClaimRecord_txSignature_key" ON "ClaimRecord"("txSignature");

-- CreateIndex
CREATE INDEX "ClaimRecord_walletAddress_createdAt_idx" ON "ClaimRecord"("walletAddress", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClaimRecord_dropId_walletAddress_key" ON "ClaimRecord"("dropId", "walletAddress");

-- CreateIndex
CREATE UNIQUE INDEX "BondRecord_stakeTx_key" ON "BondRecord"("stakeTx");

-- CreateIndex
CREATE INDEX "BondRecord_walletAddress_unlockAt_idx" ON "BondRecord"("walletAddress", "unlockAt");

-- CreateIndex
CREATE UNIQUE INDEX "BondRecord_dropId_walletAddress_key" ON "BondRecord"("dropId", "walletAddress");

-- CreateIndex
CREATE UNIQUE INDEX "Referral_code_key" ON "Referral"("code");

-- CreateIndex
CREATE INDEX "Referral_dropId_issuerWallet_idx" ON "Referral"("dropId", "issuerWallet");

-- CreateIndex
CREATE INDEX "Referral_expiresAt_idx" ON "Referral"("expiresAt");

-- CreateIndex
CREATE INDEX "RateLimitBucket_expiresAt_idx" ON "RateLimitBucket"("expiresAt");

-- CreateIndex
CREATE INDEX "VerificationEvent_createdAt_idx" ON "VerificationEvent"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReputationSite_siteKey_key" ON "ReputationSite"("siteKey");

-- CreateIndex
CREATE INDEX "WidgetResult_expiresAt_idx" ON "WidgetResult"("expiresAt");

-- AddForeignKey
ALTER TABLE "Drop" ADD CONSTRAINT "Drop_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Drop" ADD CONSTRAINT "Drop_imageSha256_fkey" FOREIGN KEY ("imageSha256") REFERENCES "DropImage"("sha256") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationProof" ADD CONSTRAINT "VerificationProof_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProofCall" ADD CONSTRAINT "ProofCall_proofId_fkey" FOREIGN KEY ("proofId") REFERENCES "VerificationProof"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attestation" ADD CONSTRAINT "Attestation_proofId_fkey" FOREIGN KEY ("proofId") REFERENCES "VerificationProof"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimRecord" ADD CONSTRAINT "ClaimRecord_dropId_fkey" FOREIGN KEY ("dropId") REFERENCES "Drop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimRecord" ADD CONSTRAINT "ClaimRecord_attestationId_fkey" FOREIGN KEY ("attestationId") REFERENCES "Attestation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BondRecord" ADD CONSTRAINT "BondRecord_dropId_fkey" FOREIGN KEY ("dropId") REFERENCES "Drop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_dropId_fkey" FOREIGN KEY ("dropId") REFERENCES "Drop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReputationSite" ADD CONSTRAINT "ReputationSite_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WidgetResult" ADD CONSTRAINT "WidgetResult_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "ReputationSite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

