-- CreateTable
CREATE TABLE "platform_email" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "email" VARCHAR(250) NOT NULL,
    "fromName" VARCHAR(120),
    "provider" VARCHAR(20) NOT NULL,
    "host" VARCHAR(250) NOT NULL,
    "port" INTEGER NOT NULL,
    "username" VARCHAR(250) NOT NULL,
    "passCiphertext" TEXT NOT NULL,
    "passIv" TEXT NOT NULL,
    "passAuthTag" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_email_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_resets" (
    "id" TEXT NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "companyId" TEXT,
    "userId" TEXT NOT NULL,
    "email" VARCHAR(250) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_resets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "password_resets_tokenHash_key" ON "password_resets"("tokenHash");

-- CreateIndex
CREATE INDEX "password_resets_email_createdAt_idx" ON "password_resets"("email", "createdAt");

-- CreateTable
CREATE TABLE "platform_web" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "rootUrl" VARCHAR(250) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_web_pkey" PRIMARY KEY ("id")
);
