export type NotificationAudience = "all" | "selected";

export type NotificationStatus = "scheduled" | "sent" | "revoked";

export type NotificationChannel = "station" | "email" | "both";

export type NotificationMark = "bold" | "italic" | "underline" | "strike";

export type NotificationSpan = {
  text: string;
  marks?: NotificationMark[];
};

export type NotificationParagraphBlock = {
  type: "paragraph";
  spans: NotificationSpan[];
};

export type NotificationHeadingBlock = {
  type: "heading";
  level: 2 | 3;
  spans: NotificationSpan[];
};

export type NotificationQuoteBlock = {
  type: "quote";
  spans: NotificationSpan[];
};

export type NotificationListBlock = {
  type: "list";
  ordered: boolean;
  items: NotificationSpan[][];
};

export type NotificationImageBlock = {
  type: "image";
  url: string;
  alt?: string;
};

export type NotificationContentBlock =
  | NotificationParagraphBlock
  | NotificationHeadingBlock
  | NotificationQuoteBlock
  | NotificationListBlock
  | NotificationImageBlock;

export type Notification = {
  id: number;
  title: string;
  body: string;
  content?: NotificationContentBlock[] | null;
  audience: NotificationAudience;
  sent_at: string;
  is_read: boolean;
  read_at: string | null;
};

export type AdminNotification = {
  id: number;
  title: string;
  body: string;
  content?: NotificationContentBlock[] | null;
  audience: NotificationAudience;
  status: NotificationStatus;
  sent_at: string;
  scheduled_at: string | null;
  updated_at: string | null;
  revoked_at: string | null;
  recipient_count: number;
  created_by: number;
  channel: NotificationChannel;
  email_recipient_count?: number;
  email_delivery?: Record<string, number>;
  recipients?: NotificationRecipient[] | null;
  email_recipients?: NotificationEmailRecipient[] | null;
};

export type NotificationRecipient = {
  id: number;
  nickname: string | null;
  identifier: string;
};

export type NotificationEmailRecipient = {
  user_id: number;
  nickname: string | null;
  email: string;
  current_identifier: string | null;
  status: string;
  attempts: number;
  sent_at: string | null;
  last_error: string | null;
};

export type NotificationFilter = "all" | "unread";

export type NotificationComposePayload = {
  title: string;
  body: string;
  content?: NotificationContentBlock[];
  audience: NotificationAudience;
  recipient_ids: number[];
  channel?: NotificationChannel;
  scheduled_at?: string;
};

export type NotificationCreatePayload = NotificationComposePayload & {
  request_id: string;
};

export type NotificationUpdatePayload = NotificationComposePayload & {
  scheduled_at: string;
};

export type NotificationDeleteResult = {
  id: number;
  deleted: boolean;
};
