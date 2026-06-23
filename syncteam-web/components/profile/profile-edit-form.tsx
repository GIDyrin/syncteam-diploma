'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation } from '@tanstack/react-query';
import { Loader2, Eye, EyeOff, Check } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FieldError } from '@/components/ui/field-error';
import { updateProfile } from '@/lib/api/auth';
import { extractErrorMessage } from '@/lib/api/client';
import { useAuthStore } from '@/lib/stores/auth';
import type { UserOut } from '@/lib/types/api';
import { cn } from '@/lib/utils';

// ─── Zod-схемы ──────────────────────────────────────────────────────────────

const profileSchema = z
  .object({
    login: z
      .string()
      .min(3, 'Не короче 3 символов')
      .max(50, 'Не длиннее 50 символов')
      .regex(/^[a-zA-Z0-9_.\-]+$/, 'Только латиница, цифры и символы _ . -'),
    email: z.string().min(1, 'Введите email').email('Это не похоже на email'),
    name: z.string().max(100, 'Не длиннее 100 символов').optional().or(z.literal('')),
    current_password: z.string().optional().or(z.literal('')),
    new_password: z
      .string()
      .min(8, 'Не короче 8 символов')
      .max(128, 'Не длиннее 128 символов')
      .optional()
      .or(z.literal('')),
  })
  .superRefine((data, ctx) => {
    // Если задан новый пароль — текущий обязателен
    if (data.new_password && !data.current_password) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['current_password'],
        message: 'Введите текущий пароль для смены',
      });
    }
  });

type ProfileValues = z.infer<typeof profileSchema>;

// ─── Вспомогательные компоненты ─────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground mb-5">
      {children}
    </p>
  );
}

function FormField({
  label,
  htmlFor,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      <FieldError message={error} />
    </div>
  );
}

// ─── Компонент ──────────────────────────────────────────────────────────────

export function ProfileEditForm() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);

  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      login: user?.login ?? '',
      email: user?.email ?? '',
      name: user?.name ?? '',
      current_password: '',
      new_password: '',
    },
  });

  const mutation = useMutation({
    mutationFn: updateProfile,
    onSuccess: (updatedUser: UserOut) => {
      setUser(updatedUser);
      // Сбросить поля паролей, остальные — отразить новые данные с сервера
      reset({
        login: updatedUser.login,
        email: updatedUser.email,
        name: updatedUser.name ?? '',
        current_password: '',
        new_password: '',
      });
      toast.success('Данные сохранены.');
    },
    onError: (err: unknown) => {
      const msg = extractErrorMessage(err);
      // Точечное маппирование известных конфликтов на поля
      if (msg.toLowerCase().includes('login')) {
        setError('login', { message: 'Этот логин уже занят' });
      } else if (msg.toLowerCase().includes('email')) {
        setError('email', { message: 'Этот email уже занят' });
      } else if (msg.toLowerCase().includes('current password') || msg.toLowerCase().includes('incorrect')) {
        setError('current_password', { message: 'Неверный текущий пароль' });
      } else {
        toast.error(msg);
      }
    },
  });

  function onSubmit(values: ProfileValues) {
    // Отправляем только изменённые поля
    const patch: Parameters<typeof updateProfile>[0] = {};

    if (values.login !== user?.login) patch.login = values.login;
    if (values.email !== user?.email) patch.email = values.email;

    const trimmedName = values.name?.trim() || null;
    if (trimmedName !== (user?.name ?? null)) patch.name = trimmedName ?? undefined;

    if (values.new_password) {
      patch.current_password = values.current_password;
      patch.new_password = values.new_password;
    }

    // Если реально ничего не изменилось — не делаем запрос
    if (Object.keys(patch).length === 0) {
      toast('Вы ничего не изменили.');
      return;
    }

    mutation.mutate(patch);
  }

  if (!user) return null;

  return (
    <section className="border border-foreground/15 bg-canvas rounded-sm p-6 sm:p-8">
      <h3 className="font-display text-xl text-foreground mb-6">Учётные данные</h3>

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-8">
        {/* ── Основные данные ─────────────────────────────────────── */}
        <div className="space-y-4">
          <SectionLabel>Основное</SectionLabel>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Логин" htmlFor="login" error={errors.login?.message}>
              <Input
                id="login"
                autoComplete="username"
                aria-invalid={!!errors.login}
                {...register('login')}
              />
            </FormField>

            <FormField label="Имя" htmlFor="name" error={errors.name?.message}>
              <Input
                id="name"
                autoComplete="name"
                placeholder="Не указано"
                aria-invalid={!!errors.name}
                {...register('name')}
              />
            </FormField>
          </div>

          <FormField label="Email" htmlFor="email" error={errors.email?.message}>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              aria-invalid={!!errors.email}
              {...register('email')}
            />
          </FormField>
        </div>

        <div className="border-t border-foreground/10" />

        {/* ── Смена пароля ─────────────────────────────────────────── */}
        <div className="space-y-4">
          <SectionLabel>Смена пароля</SectionLabel>
          <p className="text-xs text-muted-foreground -mt-3">
            Оставьте поля пустыми, если менять пароль не нужно.
          </p>

          <FormField
            label="Текущий пароль"
            htmlFor="current_password"
            error={errors.current_password?.message}
          >
            <div className="relative">
              <Input
                id="current_password"
                type={showCurrentPw ? 'text' : 'password'}
                autoComplete="current-password"
                aria-invalid={!!errors.current_password}
                className="pr-11"
                {...register('current_password')}
              />
              <button
                type="button"
                onClick={() => setShowCurrentPw((v) => !v)}
                className="absolute inset-y-0 right-0 px-3 flex items-center text-muted-foreground hover:text-foreground transition-colors"
                aria-label={showCurrentPw ? 'Скрыть пароль' : 'Показать пароль'}
                tabIndex={-1}
              >
                {showCurrentPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </FormField>

          <FormField
            label="Новый пароль"
            htmlFor="new_password"
            error={errors.new_password?.message}
          >
            <div className="relative">
              <Input
                id="new_password"
                type={showNewPw ? 'text' : 'password'}
                autoComplete="new-password"
                aria-invalid={!!errors.new_password}
                className="pr-11"
                {...register('new_password')}
              />
              <button
                type="button"
                onClick={() => setShowNewPw((v) => !v)}
                className="absolute inset-y-0 right-0 px-3 flex items-center text-muted-foreground hover:text-foreground transition-colors"
                aria-label={showNewPw ? 'Скрыть пароль' : 'Показать пароль'}
                tabIndex={-1}
              >
                {showNewPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </FormField>
        </div>

        {/* ── Кнопка ───────────────────────────────────────────────── */}
        <div className="pt-1 flex justify-end">
          <Button
            type="submit"
            disabled={mutation.isPending}
            className={cn('gap-2 min-w-[140px]', !isDirty && 'opacity-60')}
          >
            {mutation.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Сохранение…
              </>
            ) : (
              <>
                <Check className="size-4" />
                Сохранить
              </>
            )}
          </Button>
        </div>
      </form>
    </section>
  );
}
