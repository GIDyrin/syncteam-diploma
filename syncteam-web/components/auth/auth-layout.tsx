import type { ReactNode } from 'react';

import { LogoMark, Wordmark } from '@/components/brand/wordmark';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh grid md:grid-cols-[5fr_6fr] lg:grid-cols-[1fr_1fr]">
      {/* ───────────── Левая панель: technical specimen ───────────── */}
      <aside
        className="
          relative hidden md:flex flex-col
          bg-[hsl(25_22%_8%)] text-[hsl(38_38%_94%)]
          px-12 py-10 lg:px-16 lg:py-14
          overflow-hidden
        "
      >
        {/* Register marks по углам */}
        <span
          aria-hidden
          className="corner-mark corner-mark--tl"
          style={{ top: 24, left: 24, color: 'hsl(38 38% 94% / 0.4)' }}
        />
        <span
          aria-hidden
          className="corner-mark corner-mark--tr"
          style={{ top: 24, right: 24, color: 'hsl(38 38% 94% / 0.4)' }}
        />
        <span
          aria-hidden
          className="corner-mark corner-mark--bl"
          style={{ bottom: 24, left: 24, color: 'hsl(38 38% 94% / 0.4)' }}
        />
        <span
          aria-hidden
          className="corner-mark corner-mark--br"
          style={{ bottom: 24, right: 24, color: 'hsl(38 38% 94% / 0.4)' }}
        />

        {/* Едва заметная типографическая разлиновка */}
        <div
          aria-hidden
          className="absolute inset-0 opacity-40"
          style={{
            backgroundImage:
              'linear-gradient(to bottom, transparent 0, transparent 31px, hsl(38 38% 94% / 0.05) 31px, hsl(38 38% 94% / 0.05) 32px)',
            backgroundSize: '100% 32px',
          }}
        />

        {/* ── Top: только тонкая отметка времени, без метаданных проекта ── */}
        <header className="relative z-10 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.22em] text-[hsl(38_38%_94%)]/55">
          <div className="flex items-center gap-2.5">
            <span className="size-1 bg-[hsl(var(--terracotta))]" />
            <span>SyncTeam</span>
          </div>
        </header>

        {/* ── Center: ключевое заявление ── */}
        <div className="relative z-10 my-auto py-12 max-w-[32rem]">
          <LogoMark
            size={56}
            className="text-[hsl(var(--terracotta))] mb-12"
          />

          <h1 className="font-display text-5xl lg:text-[3.4rem] leading-[1.05] tracking-tight text-[hsl(38_38%_94%)]">
            Команда. Задачи.
            <br />
            Календарь.
            <br />
            <span className="text-[hsl(var(--terracotta))]">
              На&nbsp;одном&nbsp;листе.
            </span>
          </h1>

          <div className="hairline mt-10 mb-6 !border-[hsl(38_38%_94%)]/15" />

          <p className="font-sans text-[0.95rem] leading-relaxed text-[hsl(38_38%_94%)]/80 max-w-md">
            Платформа для синхронизации работы небольших команд. Задачи, события
            и встречи, уведомления — без переключения между разными сервисами.
          </p>
        </div>

        {/* ── Bottom: только тонкая подпись ── */}
        <footer className="relative z-10 font-mono text-[10px] uppercase tracking-[0.22em] text-[hsl(38_38%_94%)]/45 pt-6 border-t border-[hsl(38_38%_94%)]/15">
          Команда. Задачи. Календарь.
        </footer>
      </aside>

      {/* ───────────── Правая панель: форма ───────────── */}
      <main className="relative flex flex-col bg-graph-paper min-h-svh">
        {/* Header с wordmark */}
        <header className="flex items-center justify-between px-8 sm:px-12 py-7 border-b border-foreground/10 bg-canvas/90">
          <Wordmark size="md" />
        </header>

        <div className="flex-1 flex items-center justify-center px-6 sm:px-12 py-10">
          <div className="w-full max-w-[26rem]">{children}</div>
        </div>

        <footer className="px-8 sm:px-12 py-5 border-t border-foreground/10 font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
          © 2026 · SyncTeam
        </footer>
      </main>
    </div>
  );
}
