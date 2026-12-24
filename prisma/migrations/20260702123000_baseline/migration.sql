-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Linea" (
    "id" SERIAL NOT NULL,
    "codLinea" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL,
    "grupo" TEXT,
    "pathGrupo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Linea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Parada" (
    "id" SERIAL NOT NULL,
    "codLinea" TEXT NOT NULL,
    "codigoParada" TEXT NOT NULL,
    "descripcionParada" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "orden" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Parada_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NodoRuta" (
    "id" SERIAL NOT NULL,
    "codLinea" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "orden" INTEGER NOT NULL,
    "esParada" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "NodoRuta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusPosition" (
    "id" SERIAL NOT NULL,
    "codLinea" TEXT NOT NULL,
    "nombreLinea" TEXT,
    "interno" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "orientacion" DOUBLE PRECISION,
    "proximaParada" TEXT,
    "vehiculoRampa" BOOLEAN,
    "vehiculoNoVisibles" BOOLEAN,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusPosition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserConfig" (
    "id" SERIAL NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "monitorAllLines" BOOLEAN NOT NULL DEFAULT false,
    "selectedLineCodesJson" TEXT NOT NULL DEFAULT '[]',
    "selectedStopsJson" TEXT NOT NULL DEFAULT '{}',
    "walkingTimeMinutes" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "safetyMarginMinutes" DOUBLE PRECISION NOT NULL DEFAULT 1.5,
    "alertsPaused" BOOLEAN NOT NULL DEFAULT false,
    "targetTime" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlertState" (
    "id" SERIAL NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "codLinea" TEXT NOT NULL,
    "interno" TEXT NOT NULL,
    "lastAlertAt" TIMESTAMP(3) NOT NULL,
    "etaAtAlert" DOUBLE PRECISION,

    CONSTRAINT "AlertState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StopPassage" (
    "id" SERIAL NOT NULL,
    "codLinea" TEXT NOT NULL,
    "nombreLinea" TEXT,
    "codigoParada" TEXT NOT NULL,
    "descripcionParada" TEXT,
    "interno" TEXT NOT NULL,
    "passedAt" TIMESTAMP(3) NOT NULL,
    "progressKm" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StopPassage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StopRouteProgress" (
    "id" SERIAL NOT NULL,
    "codLinea" TEXT NOT NULL,
    "codigoParada" TEXT NOT NULL,
    "progressKm" DOUBLE PRECISION NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "descripcion" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StopRouteProgress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusTrackingState" (
    "id" SERIAL NOT NULL,
    "codLinea" TEXT NOT NULL,
    "interno" TEXT NOT NULL,
    "lastLat" DOUBLE PRECISION NOT NULL,
    "lastLng" DOUBLE PRECISION NOT NULL,
    "lastProgressKm" DOUBLE PRECISION,
    "speedKmh" DOUBLE PRECISION,
    "lastChangedAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusTrackingState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaetaCard" (
    "id" SERIAL NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "numeroTarjeta" TEXT NOT NULL,
    "alias" TEXT,
    "saldoManual" DOUBLE PRECISION,
    "fechaSaldoManual" TIMESTAMP(3),
    "saldoManualNota" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SaetaCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PendingSaldoQuery" (
    "id" SERIAL NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "numeroTarjeta" TEXT NOT NULL,
    "sessionCookie" TEXT NOT NULL,
    "captchaCacheKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PendingSaldoQuery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaldoQueryLog" (
    "id" SERIAL NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "numeroMasked" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "estadoTarjeta" TEXT,
    "tipoTarjeta" TEXT,
    "fechaSaldo" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SaldoQueryLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Linea_codLinea_key" ON "Linea"("codLinea");

-- CreateIndex
CREATE INDEX "Parada_codLinea_idx" ON "Parada"("codLinea");

-- CreateIndex
CREATE UNIQUE INDEX "Parada_codLinea_codigoParada_key" ON "Parada"("codLinea", "codigoParada");

-- CreateIndex
CREATE INDEX "NodoRuta_codLinea_orden_idx" ON "NodoRuta"("codLinea", "orden");

-- CreateIndex
CREATE INDEX "BusPosition_codLinea_idx" ON "BusPosition"("codLinea");

-- CreateIndex
CREATE INDEX "BusPosition_interno_idx" ON "BusPosition"("interno");

-- CreateIndex
CREATE INDEX "BusPosition_timestamp_idx" ON "BusPosition"("timestamp");

-- CreateIndex
CREATE INDEX "BusPosition_codLinea_interno_timestamp_idx" ON "BusPosition"("codLinea", "interno", "timestamp");

-- CreateIndex
CREATE UNIQUE INDEX "UserConfig_telegramChatId_key" ON "UserConfig"("telegramChatId");

-- CreateIndex
CREATE INDEX "AlertState_telegramChatId_idx" ON "AlertState"("telegramChatId");

-- CreateIndex
CREATE UNIQUE INDEX "AlertState_telegramChatId_codLinea_interno_key" ON "AlertState"("telegramChatId", "codLinea", "interno");

-- CreateIndex
CREATE INDEX "StopPassage_codLinea_idx" ON "StopPassage"("codLinea");

-- CreateIndex
CREATE INDEX "StopPassage_codigoParada_idx" ON "StopPassage"("codigoParada");

-- CreateIndex
CREATE INDEX "StopPassage_passedAt_idx" ON "StopPassage"("passedAt");

-- CreateIndex
CREATE INDEX "StopPassage_codLinea_codigoParada_passedAt_idx" ON "StopPassage"("codLinea", "codigoParada", "passedAt");

-- CreateIndex
CREATE UNIQUE INDEX "StopRouteProgress_codLinea_codigoParada_key" ON "StopRouteProgress"("codLinea", "codigoParada");

-- CreateIndex
CREATE UNIQUE INDEX "BusTrackingState_codLinea_interno_key" ON "BusTrackingState"("codLinea", "interno");

-- CreateIndex
CREATE INDEX "SaetaCard_telegramChatId_idx" ON "SaetaCard"("telegramChatId");

-- CreateIndex
CREATE UNIQUE INDEX "SaetaCard_telegramChatId_numeroTarjeta_key" ON "SaetaCard"("telegramChatId", "numeroTarjeta");

-- CreateIndex
CREATE INDEX "PendingSaldoQuery_telegramChatId_idx" ON "PendingSaldoQuery"("telegramChatId");

-- CreateIndex
CREATE INDEX "PendingSaldoQuery_expiresAt_idx" ON "PendingSaldoQuery"("expiresAt");

-- CreateIndex
CREATE INDEX "SaldoQueryLog_telegramChatId_idx" ON "SaldoQueryLog"("telegramChatId");

-- CreateIndex
CREATE INDEX "SaldoQueryLog_createdAt_idx" ON "SaldoQueryLog"("createdAt");

-- AddForeignKey
ALTER TABLE "Parada" ADD CONSTRAINT "Parada_codLinea_fkey" FOREIGN KEY ("codLinea") REFERENCES "Linea"("codLinea") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NodoRuta" ADD CONSTRAINT "NodoRuta_codLinea_fkey" FOREIGN KEY ("codLinea") REFERENCES "Linea"("codLinea") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusPosition" ADD CONSTRAINT "BusPosition_codLinea_fkey" FOREIGN KEY ("codLinea") REFERENCES "Linea"("codLinea") ON DELETE RESTRICT ON UPDATE CASCADE;
