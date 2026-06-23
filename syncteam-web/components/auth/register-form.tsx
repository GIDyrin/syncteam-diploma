'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRight, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FieldError } from '@/components/ui/field-error';
import {
  register as registerRequest,
  login as loginRequest,
  getCurrentUser,
} from '@/lib/api/auth';
import { extractErrorMessage } from '@/lib/api/client';
import { useAuthStore } from '@/lib/stores/auth';

const registerSchema = z.object({
  login: z
    .string()
    .min(3, 'Не короче 3 символов')
    .max(50, 'Не длиннее 50 символов')
    .regex(
      /^[a-zA-Z0-9_.\-]+$/,
      'Только латиница, цифры и символы _ . -',
    ),
  email: z.string().min(1, 'Введите email').email('Это не похоже на email'),
  name: z
    .string()
    .max(100, 'Не длиннее 100 символов')
    .optional()
    .or(z.literal('')),
  password: z
    .string()
    .min(8, 'Не короче 8 символов')
    .max(128, 'Не длиннее 128 символов'),
});

type RegisterValues = z.infer<typeof registerSchema>;

export function RegisterForm() {
  const router = useRouter();
  const setAccessToken = useAuthStore((s) => s.setAccessToken);
  const setUser = useAuthStore((s) => s.setUser);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { login: '', email: '', name: '', password: '' },
  });

  async function onSubmit(values: RegisterValues) {
    setSubmitting(true);
    try {
      await registerRequest({
        login: values.login,
        email: values.email,
        name: values.name?.trim() || null,
        password: values.password,
      });
      const tokenResp = await loginRequest(values.login, values.password);
      setAccessToken(tokenResp.access_token, tokenResp.expires_in);
      try {
        const me = await getCurrentUser();
        setUser(me);
      } catch {
        /* ok */
      }
      toast.success('Аккаунт создан. Добро пожаловать.');
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-9">
      <header className="space-y-3">
        <h2 className="font-display text-[2.4rem] leading-[1.1] tracking-tight text-foreground">
          Создайте аккаунт
        </h2>
        <p className="text-[0.95rem] leading-relaxed text-muted-foreground max-w-[24rem]">
          Это займёт меньше минуты. Никаких подтверждений по email.
        </p>
      </header>

      <div className="double-rule" />

      <form
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        className="space-y-5"
      >
        <div className="space-y-2">
          <Label htmlFor="login">Логин</Label>
          <Input
            id="login"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="alice"
            aria-invalid={!!errors.login}
            disabled={submitting}
            {...register('login')}
          />
          <FieldError message={errors.login?.message} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="alice@example.com"
            aria-invalid={!!errors.email}
            disabled={submitting}
            {...register('email')}
          />
          <FieldError message={errors.email?.message} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="name">
            Имя{' '}
            <span className="lowercase tracking-normal text-muted-foreground/70 normal-case">
              · опционально
            </span>
          </Label>
          <Input
            id="name"
            type="text"
            autoComplete="name"
            placeholder="Алиса"
            aria-invalid={!!errors.name}
            disabled={submitting}
            {...register('name')}
          />
          <FieldError message={errors.name?.message} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">Пароль</Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            placeholder="не короче 8 символов"
            aria-invalid={!!errors.password}
            disabled={submitting}
            {...register('password')}
          />
          <FieldError message={errors.password?.message} />
        </div>

        <Button
          type="submit"
          variant="terracotta"
          size="lg"
          className="w-full mt-7"
          disabled={submitting}
        >
          {submitting ? (
            <>
              <Loader2 className="animate-spin" />
              Создание…
            </>
          ) : (
            <>
              Создать аккаунт
              <ArrowRight />
            </>
          )}
        </Button>
      </form>

      <div className="hairline" />

      <p className="text-sm text-muted-foreground">
        Уже есть аккаунт?{' '}
        <Link
          href="/login"
          className="font-medium text-foreground underline underline-offset-4 decoration-foreground/30 hover:decoration-[hsl(var(--terracotta))] hover:text-[hsl(var(--terracotta))] transition-colors"
        >
          Войти
        </Link>
      </p>
    </div>
  );
}
