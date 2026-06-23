'use client';

import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2, Upload, Trash2, Camera } from 'lucide-react';
import { toast } from 'sonner';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { uploadAvatar, deleteAvatar } from '@/lib/api/auth';
import { extractErrorMessage } from '@/lib/api/client';
import { useAuthStore } from '@/lib/stores/auth';
import { cn } from '@/lib/utils';

const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB — должно совпадать с бэком (AVATAR_MAX_SIZE_MB=5)

/**
 * Загрузчик аватара — drag-n-drop зона с превью и кнопкой удаления.
 *
 * Валидация на фронте идентична бэку (тип файла, размер) — чтобы
 * пользователь сразу видел ошибку, не дожидаясь 415/413 от сервера.
 *
 * После успешной загрузки/удаления синхронизирует Zustand auth store —
 * чтобы аватар в шапке (через AppShell → useAuthStore) сразу обновился
 * без лишнего refetch'а.
 */
export function AvatarUploader() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const uploadMutation = useMutation({
    mutationFn: uploadAvatar,
    onSuccess: (updatedUser) => {
      setUser(updatedUser);
      toast.success('Аватар обновлён.');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteAvatar,
    onSuccess: (updatedUser) => {
      setUser(updatedUser);
      toast.success('Аватар удалён.');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  function validateAndUpload(file: File) {
    if (!ACCEPTED_TYPES.includes(file.type)) {
      toast.error('Поддерживаются только JPEG, PNG и WEBP.');
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error('Размер файла не должен превышать 5 МБ.');
      return;
    }
    uploadMutation.mutate(file);
  }

  function onFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) validateAndUpload(file);
    // сбрасываем input, чтобы повторный выбор того же файла триггерил change
    e.target.value = '';
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) validateAndUpload(file);
  }

  function onDragOver(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!dragActive) setDragActive(true);
  }

  function onDragLeave(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
  }

  if (!user) return null;

  const isPending = uploadMutation.isPending || deleteMutation.isPending;

  return (
    <div
      onDrop={onDrop}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      className={cn(
        'border border-foreground/15 bg-canvas rounded-sm p-6 sm:p-8',
        'transition-colors',
        dragActive && 'border-[hsl(var(--terracotta))] bg-[hsl(var(--terracotta))]/5',
      )}
    >
      <div className="flex flex-col sm:flex-row items-start gap-6">
        {/* Превью */}
        <div className="relative">
          <Avatar user={user} size="xl" />
          {isPending && (
            <div className="absolute inset-0 bg-foreground/40 flex items-center justify-center rounded-sm">
              <Loader2 className="size-5 text-white animate-spin" />
            </div>
          )}
        </div>

        {/* Действия */}
        <div className="flex-1 min-w-0">
          <h3 className="font-display text-xl text-foreground mb-1">Аватар</h3>
          <p className="text-sm text-muted-foreground mb-4">
            Перетащите изображение в эту область или выберите файл.
            Поддерживаются JPEG, PNG, WEBP до 5 МБ.
          </p>

          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED_TYPES.join(',')}
            onChange={onFileSelect}
            className="sr-only"
          />

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => inputRef.current?.click()}
              disabled={isPending}
              className="gap-1.5"
            >
              {user.avatar_url ? (
                <Camera className="size-3.5" />
              ) : (
                <Upload className="size-3.5" />
              )}
              {user.avatar_url ? 'Заменить' : 'Загрузить'}
            </Button>

            {user.avatar_url && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (window.confirm('Удалить текущий аватар?')) {
                    deleteMutation.mutate();
                  }
                }}
                disabled={isPending}
                className="gap-1.5 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3.5" />
                Удалить
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
