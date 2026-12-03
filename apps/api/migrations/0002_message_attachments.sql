-- File names and types of a message's stored attachments, for the inbox list.
ALTER TABLE inbound_messages ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]';
