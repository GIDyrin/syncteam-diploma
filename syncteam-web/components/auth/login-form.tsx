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
import { login as loginRequest, getCurrentUser } from '@/lib/api/auth';
import { extractErrorMessage } from '@/lib/api/client';
import { useAuthStore } from '@/lib/stores/auth';

const loginSchema = z.object({
  login: z
    .string()
    .min(1, 'Введите логин')
    .max(50, 'Слишком длинный логин'),
  password: z
    .string()
    .min(1, 'Введите пароль')
    .max(128, 'Слишком длинный пароль'),
});

type LoginValues = z.infer<typeof loginSchema>;

export function LoginForm() {
  const router = useRouter();
  const setAccessToken = useAuthStore((s) => s.setAccessToken);
  const setUser = useAuthStore((s) => s.setUser);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { login: '', password: '' },
  });

  async function onSubmit(values: LoginValues) {
    setSubmitting(true);
    try {
      const tokenResp = await loginRequest(values.login, values.password);
      setAccessToken(tokenResp.access_token, tokenResp.expires_in);
      try {
        const me = await getCurrentUser();
        setUser(me);
      } catch {
        /* ok */
      }
      toast.success('С возвращением.');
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
      {/* Header */}
      <header className="space-y-3">
        <h2 className="font-display text-[2.4rem] leading-[1.1] tracking-tight text-foreground">
          С&nbsp;возвращением
        </h2>
        <p className="text-[0.95rem] leading-relaxed text-muted-foreground max-w-[24rem]">
          Войдите в аккаунт, чтобы продолжить работу с командой и задачами.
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
          <Label htmlFor="password">Пароль</Label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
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
              Вход…
            </>
          ) : (
            <>
              Войти
              <ArrowRight />
            </>
          )}
        </Button>
      </form>

      <div className="hairline" />

      <p className="text-sm text-muted-foreground">
        Ещё нет аккаунта?{' '}
        <Link
          href="/register"
          className="font-medium text-foreground underline underline-offset-4 decoration-foreground/30 hover:decoration-[hsl(var(--terracotta))] hover:text-[hsl(var(--terracotta))] transition-colors"
        >
          Создать
        </Link>
      </p>
    </div>
  );
}
