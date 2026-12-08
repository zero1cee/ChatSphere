-- Per-member conversation muting timestamp. NULL or past timestamps are unmuted.
ALTER TABLE "ConversationMember"
  ADD COLUMN "mutedUntil" TIMESTAMP(3);
