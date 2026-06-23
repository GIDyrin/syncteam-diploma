'use client';

import * as React from 'react';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Save, ArrowRight } from 'lucide-react';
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
import { createStatus, updateStatus } from '@/lib/api/tasks';
import { extractErrorMessage } from '@/lib/api/client';
import type { StatusOut } from '@/lib/types/api';
import { cn } from '@/lib/utils';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  /** undefined = create mode, объект = edit mode. */
  status?: StatusOut | null;
  /**
   * Все статусы группы — нужны чтобы показать предупреждение «этот флаг
   * сейчас на другом статусе, он будет снят» при выборе is_initial /
   * is_terminal. Снятие происходит на бэке автоматически (см.
   * _enforce_unique_flag в workflows.py), здесь только информируем.
   */
  existingStatuses?: StatusOut[];
}

/**
 * Бэк хочет цвет в формате `#RRGGBB` или `#RRGGBBAA`. Палитра предложена
 * как пресеты (никто не должен подбирать hex'ы вручную) + кастомный
 * input на крайний случай.
 */
const PRESET_COLORS = [
  '#94A3B8', // slate
  '#60A5FA', // blue
  '#34D399', // emerald
  '#FBBF24', // amber
  '#F472B6', // pink
  '#A78BFA', // violet
  '#BA4220', // terracotta — наш брендовый
  '#1A140E', // ink
];

const HEX_RE = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const schema = z
  .object({
    name: z
      .string()
      .min(1, 'Введите название')
      .max(50, 'Не длиннее 50 символов'),
    color: z
      .string()
      .regex(HEX_RE, 'Цвет в формате #RRGGBB или #RRGGBBAA'),
    order: z
      .string()
      .regex(/^\d+$/, 'Целое неотрицательное число'),
    is_initial: z.boolean(),
    is_terminal: z.boolean(),
  })
  .refine((d) => !(d.is_initial && d.is_terminal), {
    message: 'Статус не может быть и стартовым, и финальным',
    path: ['is_terminal'],
  });

type FormValues = z.infer<typeof schema>;

/**
 * Диалог создания/редактирования статуса.
 *
 * Не делаем dropdown'ом или поповером: статусов мало, операция редкая,
 * полный диалог даёт место под пресеты цвета и явные чекбоксы initial/terminal.
 */
export function StatusEditorDialog({
  open,
  onOpenChange,
  groupId,
  status,
  existingStatuses = [],
}: Props) {
  const queryClient = useQueryClient();
  const isEdit = status != null;

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      color: PRESET_COLORS[0],
      order: '0',
      is_initial: false,
      is_terminal: false,
    },
  });

  useEffect(() => {
    if (!open) return;
    if (status) {
      reset({
        name: status.name,
        color: status.color ?? PRESET_COLORS[0],
        order: String(status.order),
        is_initial: status.is_initial,
        is_terminal: status.is_terminal,
      });
    } else {
      // Подсказка по умолчанию для нового обычного статуса — встанет
      // прямо перед terminal'ом (если есть). Это совпадает с тем, что
      // сделает бэк, поэтому юзер видит тот же итог что получит.
      const defaultOrder = computeDefaultOrderForNew(existingStatuses);
      reset({
        name: '',
        color: PRESET_COLORS[0],
        order: String(defaultOrder),
        is_initial: false,
        is_terminal: false,
      });
    }
  }, [open, status, existingStatuses, reset]);

  const createMutation = useMutation({
    mutationFn: (values: FormValues) =>
      createStatus(groupId, {
        name: values.name,
        color: values.color,
        order: parseInt(values.order, 10),
        is_initial: values.is_initial,
        is_terminal: values.is_terminal,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workflow', groupId] });
      toast.success('Статус создан.');
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const updateMutation = useMutation({
    mutationFn: (values: FormValues) =>
      updateStatus(groupId, status!.id, {
        name: values.name,
        color: values.color,
        order: parseInt(values.order, 10),
        is_initial: values.is_initial,
        is_terminal: values.is_terminal,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workflow', groupId] });
      // Задачи кешируются с вложенным StatusOut — инвалидируем тоже.
      queryClient.invalidateQueries({ queryKey: ['tasks', groupId] });
      toast.success('Изменения сохранены.');
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const isPending = createMutation.isPending || updateMutation.isPending;
  const currentColor = watch('color');
  const watchIsInitial = watch('is_initial');
  const watchIsTerminal = watch('is_terminal');

  function onSubmit(values: FormValues) {
    if (isEdit) updateMutation.mutate(values);
    else createMutation.mutate(values);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? 'Редактировать статус' : 'Новый статус'}
          </DialogTitle>
          <DialogDescription>
            Стартовый статус автоматически назначается новым задачам.
            Финальный — статус «закрытой» задачи.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="space-y-5"
        >
          <div className="space-y-2">
            <Label htmlFor="status-name">Название</Label>
            <Input
              id="status-name"
              type="text"
              autoFocus
              autoComplete="off"
              placeholder="Например, «На ревью»"
              aria-invalid={!!errors.name}
              disabled={isPending}
              {...register('name')}
            />
            <FieldError message={errors.name?.message} />
          </div>

          {/* Цвет: пресеты + кастомный */}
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

          {/* Роль определяется позицией: статус с минимальным порядком —
              стартовый, с максимальным — финальный. Чекбоксы — это UX-шорткаты
              для смены order (is_initial=true → order=0; is_terminal=true →
              order=max). Бэк пересчитает флаги по итоговым order'ам. */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <div className="space-y-2 sm:col-span-1">
              <Label htmlFor="status-order">Порядок</Label>
              <Input
                id="status-order"
                type="number"
                min={0}
                step={1}
                aria-invalid={!!errors.order}
                disabled={isPending || watchIsInitial || watchIsTerminal}
                placeholder={
                  watchIsInitial
                    ? '0 (авто)'
                    : watchIsTerminal
                    ? 'последний (авто)'
                    : undefined
                }
                {...register('order')}
              />
              <FieldError message={errors.order?.message} />
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground leading-relaxed">
                {watchIsInitial
                  ? 'Стартовому всегда 0.'
                  : watchIsTerminal
                  ? 'Финальный всегда последний.'
                  : 'Существующие статусы с этого порядка сдвинутся.'}
              </p>
            </div>

            <div className="space-y-2 sm:col-span-2">
              <Label>Роль в workflow</Label>
              <div className="flex flex-col gap-2 pt-1">
                <CheckboxField
                  id="is_initial"
                  label="Стартовый — задача попадает сюда при создании"
                  disabled={isPending}
                  {...register('is_initial')}
                />
                <CheckboxField
                  id="is_terminal"
                  label="Финальный — задача считается закрытой"
                  disabled={isPending}
                  {...register('is_terminal')}
                />
              </div>
              <FieldError message={errors.is_terminal?.message} />
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground pt-1 leading-relaxed">
                Роль определяется позицией. Чекбокс просто переставляет
                статус в нужный конец списка.
              </p>
            </div>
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

/**
 * Чекбокс в стиле дизайн-системы. Отдельный компонент, потому что
 * native <input type=checkbox> не очень дружит с тёплой палитрой —
 * проще сверстать кастомный.
 *
 * forwardRef нужен, чтобы react-hook-form'овский `register` корректно
 * привязал ref к input'у — без него RHF не сможет сфокусировать поле
 * с ошибкой при focus-on-error.
 */
type CheckboxFieldProps = React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
};

const CheckboxField = React.forwardRef<HTMLInputElement, CheckboxFieldProps>(
  ({ label, id, className, ...props }, ref) => (
    <label
      htmlFor={id}
      className={cn(
        'flex items-start gap-2.5 cursor-pointer text-sm leading-snug',
        'select-none',
        className,
      )}
    >
      <input
        ref={ref}
        id={id}
        type="checkbox"
        className="
          mt-0.5 size-4 shrink-0 rounded-[2px]
          border border-input bg-canvas
          accent-[hsl(var(--terracotta))]
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas
        "
        {...props}
      />
      <span className="text-foreground/90">{label}</span>
    </label>
  ),
);
CheckboxField.displayName = 'CheckboxField';

/**
 * Подсказка по умолчанию для нового статуса. Зеркалит логику бэка
 * «дефолт — перед последним»:
 *  - Если в группе уже есть статусы — занимаем позицию max'а
 *    (старый последний сдвинется +1 и останется финальным).
 *  - Если группа пустая — order=0 (новый сразу и initial, и terminal,
 *    но это нормально пока статус один; бэк ругаться не будет).
 */
function computeDefaultOrderForNew(
  existing: Pick<StatusOut, 'order'>[],
): number {
  if (existing.length === 0) return 0;
  return Math.max(...existing.map((s) => s.order));
}
