'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { FieldError } from '@/components/ui/field-error';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { createGroup } from '@/lib/api/groups';
import { extractErrorMessage } from '@/lib/api/client';

/**
 * Модал создания новой группы.
 * Зеркалит ограничения GroupCreate schema'ы (name 1..100, description ≤ 2000).
 * После успешного создания инвалидирует react-query кеш списка групп
 * и редиректит на страницу новой группы.
 */
const groupSchema = z.object({
  name: z
    .string()
    .min(1, 'Введите название')
    .max(100, 'Не длиннее 100 символов'),
  description: z
    .string()
    .max(2000, 'Не длиннее 2000 символов')
    .optional()
    .or(z.literal('')),
});

type GroupValues = z.infer<typeof groupSchema>;

export function CreateGroupDialog() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<GroupValues>({
    resolver: zodResolver(groupSchema),
    defaultValues: { name: '', description: '' },
  });

  const mutation = useMutation({
    mutationFn: (values: GroupValues) =>
      createGroup({
        name: values.name,
        description: values.description?.trim() || null,
      }),
    onSuccess: (group) => {
      queryClient.invalidateQueries({ queryKey: ['groups'] });
      toast.success(`Группа «${group.name}» создана.`);
      setOpen(false);
      reset();
      router.push(`/groups/${group.id}`);
    },
    onError: (err) => {
      toast.error(extractErrorMessage(err));
    },
  });

  function onSubmit(values: GroupValues) {
    mutation.mutate(values);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="terracotta" size="lg" className="gap-2">
          <Plus className="size-4" />
          Новая группа
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Создать группу</DialogTitle>
          <DialogDescription>
            Группа объединяет участников вокруг общих задач, событий и
            календаря. Вы будете её владельцем.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="space-y-5"
        >
          <div className="space-y-2">
            <Label htmlFor="name">Название</Label>
            <Input
              id="name"
              type="text"
              autoComplete="off"
              autoFocus
              placeholder="например, Команда дизайна"
              aria-invalid={!!errors.name}
              disabled={mutation.isPending}
              {...register('name')}
            />
            <FieldError message={errors.name?.message} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">
              Описание{' '}
              <span className="lowercase tracking-normal text-muted-foreground/70 normal-case">
                · опционально
              </span>
            </Label>
            <Textarea
              id="description"
              rows={4}
              placeholder="Чем занимается команда, какие у неё цели"
              aria-invalid={!!errors.description}
              disabled={mutation.isPending}
              {...register('description')}
            />
            <FieldError message={errors.description?.message} />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={mutation.isPending}
            >
              Отмена
            </Button>
            <Button
              type="submit"
              variant="terracotta"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="animate-spin" />
                  Создание…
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
