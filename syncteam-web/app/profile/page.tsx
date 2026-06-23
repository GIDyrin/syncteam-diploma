'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { AppShell } from '@/components/app/app-shell';
import { AvatarUploader } from '@/components/profile/avatar-uploader';
import { ProfileEditForm } from '@/components/profile/profile-edit-form';

export default function ProfilePage() {
  return (
    <AppShell>
      <div className="container py-12 sm:py-14 max-w-3xl">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground hover:text-foreground mb-7 transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          К дашборду
        </Link>

        <header className="mb-10">
          <h1 className="font-display text-4xl sm:text-5xl leading-[1.05] tracking-tight text-foreground mb-3">
            Профиль
          </h1>
          <p className="text-[0.95rem] leading-relaxed text-muted-foreground max-w-xl">
            Эти данные видят другие участники ваших групп.
          </p>
        </header>

        <div className="double-rule mb-8" />

        <div className="space-y-6">
          <AvatarUploader />
          <ProfileEditForm />
        </div>
      </div>
    </AppShell>
  );
}
