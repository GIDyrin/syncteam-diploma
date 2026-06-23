'use client';

import * as React from 'react';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Loader2, Save } from 'lucide-react';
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
import { FieldError } from '@/components/ui/field-error';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createTag, updateTag } from '@/lib/api/tasks';
import { extractErrorMessage } from '@/lib/api/client';
import type { TagOut } from '@/lib/types/api';
import { cn } from '@/lib/utils';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  /** undefined = create, объект = edit. */
  tag?: TagOut | null;
}

/**
 * Дефолтная палитра — те же цвета что в редакторе статусов, чтобы
 * визуально статусы и теги жили в одной системе цветов и не выглядели
 * как два отдельных мира.
 */
const PRESET_COLORS = [
  '#94A3B8',
  '#60A5FA',
  '#34D399',
  '#FBBF24',
  '#F472B6',
  '#A78BFA',
  '#BA4220',
  '#1A140E',
];

const HEX_RE = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const schema = z.object({
  name: z
    .string()
    .min(1, 'Введите название')
    .max(50, 'Не длиннее 50 символов'),
  color: z
    .string()
    .regex(HEX_RE, 'Цвет в формате #RRGGBB или #RRGGBBAA'),
});

type FormValues = z.infer<typeof schema>;

export function TagEditorDialog({ open, onOpenChange, groupId, tag }: Props) {
  const queryClient = useQueryClient();
  const isEdit = tag != null;

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', color: PRESET_COLORS[0] },
  });

  useEffect(() => {
    if (!open) return;
    if (tag) {
      reset({ name: tag.name, color: tag.color ?? PRESET_COLORS[0] });
    } else {
      reset({ name: '', color: PRESET_COLORS[0] });
    }
  }, [open, tag, reset]);

  const createMutation = useMutation({
    mutationFn: (values: FormValues) =>
      createTag(groupId, { name: values.name, color: values.color }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tags', groupId] });
      toast.success('Тег создан.');
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const updateMutation = useMutation({
    mutationFn: (values: FormValues) =>
      updateTag(groupId, tag!.id, {
        name: values.name,
        color: values.color,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tags', groupId] });
      // Список задач рендерит теги inline (TaskCard, TaskDetails) —
      // нужно подтянуть свежее имя/цвет.
      queryClient.invalidateQueries({ queryKey: ['tasks', groupId] });
      toast.success('Изменения сохранены.');
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const isPending = createMutation.isPending || updateMutation.isPending;
  const currentColor = watch('color');

  function onSubmit(values: FormValues) {
    if (isEdit) updateMutation.mutate(values);
    else createMutation.mutate(values);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Редактировать тег' : 'Новый тег'}</DialogTitle>
          <DialogDescription>
            Теги помогают категоризировать задачи внутри группы (например,
            «бэк», «дизайн», «срочно»).
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="space-y-5"
        >
          <div className="space-y-2">
            <Label htmlFor="tag-name">Название</Label>
            <Input
              id="tag-name"
              type="text"
              autoFocus
              autoComplete="off"
              placeholder="Например, «бэк»"
              aria-invalid={!!errors.name}
              disabled={isPending}
              {...register('name')}
            />
            <FieldError message={errors.name?.message} />
          </div>

          <div className="space-y-2">
            <Label>Цвет</Label>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setValue('color', c, { shouldDirty: true })}
                  disabled={isPending}
                  aria-label={`Цвет ${c}`}
                  aria-pressed={currentColor.toLowerCase() === c.toLowerCase()}
                  className={cn(
                    'size-7 rounded-sm border-2 transition-transform',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
                    currentColor.toLowerCase() === c.toLowerCase()
                      ? 'border-foreground scale-110'
                      : 'border-foreground/15 hover:border-foreground/40',
                  )}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                hex
              </span>
              <Input
                type="text"
                placeholder="#RRGGBB"
                aria-invalid={!!errors.color}
                disabled={isPending}
                className="font-mono uppercase max-w-[10rem]"
                {...register('color')}
              />
            </div>
            <FieldError message={errors.color?.message} />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Отмена
            </Button>
            <Button type="submit" variant="terracotta" disabled={isPending}>
              {isPending ? (
                <>
                  <Loader2 className="animate-spin" />
                  {isEdit ? 'Сохранение…' : 'Создание…'}
                </>
              ) : isEdit ? (
                <>
                  <Save className="size-4" />
                  Сохранить
                </>
              ) : (
                <>
                  Создать
                  <ArrowRight />
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
