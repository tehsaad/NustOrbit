-- Consent to keep a copy of university data, and "due in 2 days" alert bookkeeping.
ALTER TABLE "UserPreference" ADD COLUMN "dataConsentAt" TIMESTAMP(3),
ADD COLUMN "dataConsentDeclinedAt" TIMESTAMP(3);

ALTER TABLE "Assignment" ADD COLUMN "dueAlertSentAt" TIMESTAMP(3);
