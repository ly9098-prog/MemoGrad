export type NotificationAudience = "all" | "selected";

export type Notification = {
  id: number;
  title: string;
  body: string;
  audience: NotificationAudience;
  sent_at: string;
  is_read: boolean;
  read_at: string | null;
};

export type AdminNotification = {
  id: number;
  title: string;
  body: string;
  audience: NotificationAudience;
  sent_at: string;
  recipient_count: number;
  created_by: number;
  send_email?: boolean;
  email_recipient_count?: number;
  email_delivery?: Record<string, number>;
};

export type NotificationRecipient = {
  id: number;
  nickname: string | null;
  identifier: string;
};

export type NotificationFilter = "all" | "unread";

export type NotificationComposePayload = {
  title: string;
  body: string;
  audience: NotificationAudience;
  recipient_ids: number[];
  send_email?: boolean;
};

export type NotificationCreatePayload = NotificationComposePayload & {
  request_id: string;
};
