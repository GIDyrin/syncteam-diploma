'use client';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CommentsPanel } from '@/components/tasks/comments-panel';
import type { GroupMemberOut, TaskOut } from '@/lib/types/api';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: TaskOut | null;
  members: GroupMemberOut[];
  /** Owner группы — может удалять любые комментарии. */
  isGroupOwner: boolean;
}

/**
 * Отдельный диалог обсуждения задачи.
 *
 * Показывает заголовок задачи (для контекста, чтобы было понятно к чему
 * комментарии) и панель комментариев под ним.
 */
export function TaskCommentsDialog({
  open,
  onOpenChange,
  task,
  members,
  isGroupOwner,
}: Props) {
  if (!task) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[calc(100vh-6rem)] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground mb-2">
            <span className="size-1 bg-[hsl(var(--terracotta))]" />
            <span>Обсуждение</span>
          </div>
          <DialogTitle className="!text-xl !leading-tight pr-8 break-words">
            {task.title}
          </DialogTitle>
          <DialogDescription className="font-mono text-[11px] uppercase tracking-[0.14em]">
            Комментарии видят все участники группы.
          </DialogDescription>
        </DialogHeader>

        <CommentsPanel
          taskId={task.id}
          members={members}
          isGroupOwner={isGroupOwner}
        />
      </DialogContent>
    </Dialog>
  );
}
