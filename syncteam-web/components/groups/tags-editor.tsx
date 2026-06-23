'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { TagEditorDialog } from '@/components/groups/tag-editor-dialog';
import { deleteTag, listTags } from '@/lib/api/tasks';
import { extractErrorMessage } from '@/lib/api/client';
import type { TagOut } from '@/lib/types/api';

interface Props {
  groupId: string;
}

/**
 * Раздел «Теги» на странице настроек группы.
 *
 * Параллель с разделом статусов: список + add/edit/delete. У тегов нет
 * порядка и ролевых флагов (initial/terminal), поэтому форма проще —
 * только название и цвет.
 *
 * Удаление: бэк удаляет тег и автоматически отвязывает от всех задач
 * (CASCADE на TaskTag.tag_id). Поэтому отдельной «миграции задач» не
 * нужно — в отличие от статусов. Просто confirm.
 */
export function TagsEditor({ groupId }: Props) {
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<TagOut | null>(null);
  const [deleting, setDeleting] = useState<TagOut | null>(null);

  const query = useQuery({
    queryKey: ['tags', groupId],
    queryFn: () => listTags(groupId),
  });

  const tags = useMemo(
    () => [...(query.data ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    [query.data],
  );

  if (query.isLoading) {
    return <Skeleton className="h-32" />;
  }

  return (
    <section className="space-y-4">
      {tags.length === 0 ? (
        <div className="border border-dashed border-foreground/20 rounded-sm p-8 text-center">
          <p className="text-sm text-muted-foreground mb-3">
            Тегов пока нет. Добавьте первый, чтобы начать категоризировать
            задачи.
          </p>
          <Button
            variant="outline"
            onClick={() => setCreateOpen(true)}
            className="gap-1.5"
          >
            <Plus className="size-4" />
            Добавить тег
          </Button>
        </div>
      ) : (
        <>
          <div className="border border-foreground/15 bg-canvas rounded-sm divide-y divide-foreground/10">
            {tags.map((tag) => (
              <TagRow
                key={tag.id}
                tag={tag}
                onEdit={() => setEditing(tag)}
                onDelete={() => setDeleting(tag)}
              />
            ))}
          </div>
          <div className="flex justify-end">
            <Button
              variant="outline"
              onClick={() => setCreateOpen(true)}
              className="gap-1.5"
            >
              <Plus className="size-4" />
              Добавить тег
            </Button>
          </div>
        </>
      )}

      <TagEditorDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        groupId={groupId}
      />
      <TagEditorDialog
        open={editing != null}
        onOpenChange={(o) => !o && setEditing(null)}
        groupId={groupId}
        tag={editing}
      />
      <DeleteTagDialog
        open={deleting != null}
        onOpenChange={(o) => !o && setDeleting(null)}
        target={deleting}
        groupId={groupId}
      />
    </section>
  );
}

function TagRow({
  tag,
  onEdit,
  onDelete,
}: {
  tag: TagOut;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-4 px-5 py-3.5">
      <span
        className="size-4 shrink-0 rounded-sm border border-foreground/15"
        style={{
          backgroundColor: tag.color ?? 'hsl(var(--foreground) / 0.4)',
        }}
        aria-hidden
      />

      <div className="flex-1 min-w-0">
        <div className="font-medium text-foreground truncate">{tag.name}</div>
        {tag.color && (
          <div className="font-mono text-[11px] text-muted-foreground">
            {tag.color}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <Button variant="ghost" size="sm" onClick={onEdit} title="Редактировать">
          <Pencil className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={onDelete}
          className="text-muted-foreground hover:text-destructive"
          title="Удалить"
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function DeleteTagDialog({
  open,
  onOpenChange,
  target,
  groupId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  target: TagOut | null;
  groupId: string;
}) {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => deleteTag(groupId, target!.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tags', groupId] });
      // Бэк автоматически отвязывает тег от всех задач (CASCADE на TaskTag) —
      // нужно перезапросить задачи чтобы пропали бейджи на карточках.
      queryClient.invalidateQueries({ queryKey: ['tasks', groupId] });
      toast.success('Тег удалён.');
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  if (!target) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Удалить тег «{target.name}»?</DialogTitle>
          <DialogDescription>
            Тег отвяжется от всех задач, где он сейчас стоит. Сами задачи
            не пострадают. Действие необратимо.
          </DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            Отмена
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
            className="gap-1.5"
          >
            {mutation.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Удаление…
              </>
            ) : (
              <>
                <Trash2 className="size-4" />
                Удалить
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
