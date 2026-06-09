export interface MailAccount {
  id: string;
  name: string;
  account_type: string;
  email_addresses: string[];
  enabled: boolean;
}

export interface Mailbox {
  account: string;
  name: string;
  unread_count: number;
  message_count: number;
}

export interface MessageSummary {
  message_id: string;
  account: string;
  mailbox: string;
  subject: string;
  sender: string;
  date_received: string;
  read: boolean;
  flagged: boolean;
  has_attachments: boolean;
  preview: string;
  // IMAP \Answered flag. True when the user replied from any client (Mail.app,
  // web, phone), so it works even when the Sent folder is not synced locally.
  was_replied_to?: boolean;
}

export interface MessageDetail extends MessageSummary {
  recipients_to: string;
  recipients_cc: string;
  reply_to: string;
  date_sent: string;
  body: string;
  body_truncated: boolean;
  body_bytes: number;
  attachments: Array<{ name: string; mime_type: string; size: number }>;
}
