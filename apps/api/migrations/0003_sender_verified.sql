-- 1 when the From domain was authenticated (DMARC pass aligned with From, from our own mail
-- server's Authentication-Results) or the message is our own sample or eval case.
ALTER TABLE inbound_messages ADD COLUMN sender_verified INTEGER NOT NULL DEFAULT 0;
