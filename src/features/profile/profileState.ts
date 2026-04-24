export type ProcessedQueueLogItem = {
  id: string;
  category: 'learning' | 'reminder' | 'course';
  title: string;
  detail: string;
  actionLabel: string;
  impactCount: number;
  dateKey: string;
  processedAt: string;
  processedLabel: string;
};

function formatTimeOnly(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value));
}

function getDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function createProcessedQueueLogItem({
  category,
  title,
  detail,
  actionLabel,
  impactCount = 1,
  now = new Date(),
}: {
  category: ProcessedQueueLogItem['category'];
  title: string;
  detail: string;
  actionLabel: string;
  impactCount?: number;
  now?: Date;
}): ProcessedQueueLogItem {
  return {
    id: `handled-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    category,
    title,
    detail,
    actionLabel,
    impactCount,
    dateKey: getDateKey(now),
    processedAt: now.toISOString(),
    processedLabel: formatTimeOnly(now.toISOString()),
  };
}
