-- Issue #13 / ADR 0021: atraso de login por conta e IP. O IP é sempre um HMAC (IP_HASH_SALT), nunca o IP cru.
-- Reversão: DROP TABLE "LoginThrottle";
CREATE TABLE "LoginThrottle" (
    "userId" TEXT NOT NULL,
    "ipHash" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),

    CONSTRAINT "LoginThrottle_pkey" PRIMARY KEY ("userId","ipHash")
);

ALTER TABLE "LoginThrottle" ADD CONSTRAINT "LoginThrottle_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
