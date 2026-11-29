CREATE TABLE "chatbot_sessions" (
  "id" TEXT NOT NULL, "orgId" TEXT NOT NULL, "conversationId" TEXT NOT NULL,
  "flowId" TEXT NOT NULL, "version" TIMESTAMP(3) NOT NULL, "nodeId" TEXT NOT NULL,
  "waitToken" TEXT NOT NULL, "retries" INTEGER NOT NULL DEFAULT 0, "sequence" INTEGER NOT NULL DEFAULT 0, "deadlineReady" BOOLEAN NOT NULL DEFAULT false, "variables" JSONB NOT NULL DEFAULT '{}',
  "expiresAt" TIMESTAMP(3) NOT NULL, "status" TEXT NOT NULL DEFAULT 'WAITING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "chatbot_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chatbot_sessions_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "chatbot_sessions_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "chatbot_sessions_conversationId_key" ON "chatbot_sessions"("conversationId");
CREATE INDEX "chatbot_sessions_status_expiresAt_idx" ON "chatbot_sessions"("status", "expiresAt");

CREATE TABLE "chatbot_answers" (
  "id" TEXT NOT NULL, "orgId" TEXT NOT NULL, "sessionId" TEXT NOT NULL, "waitToken" TEXT NOT NULL,
  "nodeId" TEXT NOT NULL, "variableName" TEXT NOT NULL, "value" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "chatbot_answers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chatbot_answers_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "chatbot_answers_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "chatbot_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "chatbot_answers_sessionId_waitToken_key" ON "chatbot_answers"("sessionId", "waitToken");

CREATE TABLE "chatbot_turns" (
  "id" TEXT NOT NULL, "orgId" TEXT NOT NULL, "conversationId" TEXT NOT NULL, "eventKey" TEXT NOT NULL, "sequence" INTEGER NOT NULL,
  "result" JSONB NOT NULL, "nextResponse" INTEGER NOT NULL DEFAULT 0, "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "chatbot_turns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chatbot_turns_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "chatbot_turns_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "chatbot_turns_orgId_eventKey_key" ON "chatbot_turns"("orgId", "eventKey");
CREATE UNIQUE INDEX "chatbot_turns_conversationId_sequence_key" ON "chatbot_turns"("conversationId", "sequence");
CREATE INDEX "chatbot_turns_status_nextAttemptAt_idx" ON "chatbot_turns"("status", "nextAttemptAt");
CREATE INDEX "chatbot_turns_conversationId_createdAt_idx" ON "chatbot_turns"("conversationId", "createdAt");
