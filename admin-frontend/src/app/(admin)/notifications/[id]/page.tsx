import { NotificationDetailWorkspace } from "@/components/learner/notifications/notification-detail-workspace";

export default async function NotificationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <NotificationDetailWorkspace notificationId={id} />;
}
