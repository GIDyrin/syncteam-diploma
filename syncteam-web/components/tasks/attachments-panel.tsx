'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  File as FileIcon,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';

import { Avatar } from '@/components/ui/avatar';
import { Skeleton } from '@/components/ui/skeleton';
import {
  deleteAttachment,
  downloadAttachment,
  fetchAttachmentBlobUrl,
  listAttachments,
  uploadAttachment,
} from '@/lib/api/attachments';
import { extractErrorMessage } from '@/lib/api/client';
import { useAuthStore } from '@/lib/stores/auth';
import { formatRelativeTime, formatAbsoluteTime } from '@/lib/format-time';
import type { AttachmentOut, GroupMemberOut } from '@/lib/types/api';
import { cn } from '@/lib/utils';

interface Props {
  taskId: string;
  members: GroupMemberOut[];
  /** Owner группы — может удалить любое вложение, не только свои. */
  isGroupOwner: boolean;
}

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB — должно совпадать с ATTACHMENT_MAX_SIZE_MB на бэке
const MAX_PER_TASK = 20;

/**
 * Панель прикреплённых файлов задачи.
 *
 * Зона drag-and-drop сверху, список файлов снизу. У каждого файла —
 * превью (миниатюра для изображений, иконка для остального), имя,
 * размер, аватар и имя загрузившего, время загрузки.
 *
 * Действия: скачать (всем) и удалить (uploader или owner группы).
 */
export function AttachmentsPanel({
  taskId,
  members,
  isGroupOwner,
}: Props) {
  const queryClient = useQueryClient();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);

  const memberById = new Map(members.map((m) => [m.user.id, m.user]));

  const query = useQuery({
    queryKey: ['attachments', taskId],
    queryFn: () => listAttachments(taskId),
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) => uploadAttachment(taskId, file),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['attachments', taskId],
      });
      // Бейдж файлов на карточке должен обновиться (см. коммент в comments-panel).
      queryClient.invalidateQueries({
        predicate: (q) =>
          Array.isArray(q.queryKey) &&
          q.queryKey[0] === 'tasks' &&
          q.queryKey[q.queryKey.length - 1] === 'counters',
      });
      toast.success('Файл загружен.');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (attachmentId: string) =>
      deleteAttachment(taskId, attachmentId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['attachments', taskId],
      });
      queryClient.invalidateQueries({
        predicate: (q) =>
          Array.isArray(q.queryKey) &&
          q.queryKey[0] === 'tasks' &&
          q.queryKey[q.queryKey.length - 1] === 'counters',
      });
      toast.success('Файл удалён.');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const attachments = query.data ?? [];

  function validateAndUpload(files: FileList | File[]) {
    const arr = Array.from(files);
    if (arr.length === 0) return;

    // Лимит на задачу — фронтовая проверка (бэк тоже отдаст 409, но
    // проще пользователю объяснить ДО отправки).
    const remaining = MAX_PER_TASK - attachments.length;
    if (arr.length > remaining) {
      toast.error(
        `На задачу можно прикрепить ещё ${remaining} ${pluralize(
          remaining,
          'файл',
          'файла',
          'файлов',
        )}. Удалите ненужные и попробуйте снова.`,
      );
      return;
    }

    // Размер каждого файла
    for (const f of arr) {
      if (f.size > MAX_BYTES) {
        toast.error(`«${f.name}» больше 10 МБ.`);
        return;
      }
      if (f.size === 0) {
        toast.error(`«${f.name}» пустой.`);
        return;
      }
    }

    // Загружаем последовательно — это проще чем Promise.all и даёт
    // понятную обратную связь по ошибкам в toast'ах. На небольших
    // объёмах (3–5 файлов) разница в скорости несущественна.
    for (const f of arr) uploadMutation.mutate(f);
  }

  function onFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.files) validateAndUpload(e.target.files);
    e.target.value = '';
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files) validateAndUpload(e.dataTransfer.files);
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

  return (
    <section aria-labelledby="attachments-heading" className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h3
          id="attachments-heading"
          className="font-mono text-xs uppercase tracking-[0.18em] text-foreground/70"
        >
          Файлы
        </h3>
        {query.data && (
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground tabular-nums">
            {attachments.length} / {MAX_PER_TASK}
          </span>
        )}
      </div>

      {/* Drag-and-drop зона */}
      <div
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        className={cn(
          'border border-dashed rounded-sm p-5 sm:p-6 text-center',
          'transition-colors cursor-pointer',
          dragActive
            ? 'border-[hsl(var(--terracotta))] bg-[hsl(var(--terracotta))]/5'
            : 'border-foreground/25 bg-canvas hover:border-foreground/45',
        )}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          onChange={onFileSelect}
          className="sr-only"
          aria-label="Выбрать файлы"
        />
        <Upload
          className="size-5 text-muted-foreground/60 mx-auto mb-2"
          aria-hidden
        />
        <p className="text-sm text-foreground/85 font-medium mb-1">
          Перетащите файлы или нажмите для выбора
        </p>
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
          до 10 МБ · pdf, doc, xls, изображения, архивы
        </p>
      </div>

      {/* Список */}
      {query.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      ) : query.isError ? (
        <div className="border border-destructive/30 bg-destructive/5 rounded-sm p-3 text-sm text-destructive">
          {extractErrorMessage(query.error)}
        </div>
      ) : attachments.length === 0 ? (
        // Пустое состояние интегрировано в drop-зону выше — просто
        // ничего не рендерим тут.
        null
      ) : (
        <ul className="border border-foreground/15 bg-canvas rounded-sm divide-y divide-foreground/10">
          {attachments.map((att) => {
            const uploader = memberById.get(att.uploader_id);
            const isOwn = att.uploader_id === currentUserId;
            const canDelete = isOwn || isGroupOwner;
            const isDeleting =
              deleteMutation.isPending &&
              deleteMutation.variables === att.id;

            return (
              <li
                key={att.id}
                className={cn(
                  'flex items-center gap-3 px-4 py-3 group/file',
                  isDeleting && 'opacity-50 pointer-events-none',
                )}
              >
                <FilePreview attachment={att} />

                <div className="flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      downloadAttachment(att).catch((err) =>
                        toast.error(extractErrorMessage(err)),
                      );
                    }}
                    className="
                      block text-left text-sm font-medium text-foreground truncate w-full
                      hover:text-[hsl(var(--terracotta))] transition-colors
                    "
                    title={`Скачать ${att.filename}`}
                  >
                    {att.filename}
                  </button>
                  <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground flex items-center gap-2 flex-wrap mt-0.5">
                    <span className="tabular-nums">
                      {formatBytes(att.size_bytes)}
                    </span>
                    <span aria-hidden>·</span>
                    {uploader && (
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <Avatar
                            user={uploader}
                            size="sm"
                            className="!size-4"
                          />
                          <span className="normal-case tracking-normal">
                            {uploader.name ?? uploader.login}
                          </span>
                        </span>
                        <span aria-hidden>·</span>
                      </>
                    )}
                    <time
                      dateTime={att.created_at}
                      title={formatAbsoluteTime(att.created_at)}
                      className="normal-case tracking-normal"
                    >
                      {formatRelativeTime(att.created_at)}
                    </time>
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      downloadAttachment(att).catch((err) =>
                        toast.error(extractErrorMessage(err)),
                      );
                    }}
                    aria-label="Скачать файл"
                    title="Скачать"
                    className="
                      size-7 inline-flex items-center justify-center rounded-sm
                      text-muted-foreground/50 hover:text-foreground hover:bg-foreground/5
                      opacity-0 group-hover/file:opacity-100 focus:opacity-100
                      transition-all
                    "
                  >
                    <Download className="size-3.5" />
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`Удалить «${att.filename}»?`))
                          deleteMutation.mutate(att.id);
                      }}
                      disabled={isDeleting}
                      aria-label="Удалить файл"
                      title="Удалить"
                      className="
                        size-7 inline-flex items-center justify-center rounded-sm
                        text-muted-foreground/50 hover:text-destructive hover:bg-destructive/8
                        opacity-0 group-hover/file:opacity-100 focus:opacity-100
                        transition-all
                      "
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Индикатор активной загрузки */}
      {uploadMutation.isPending && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Загрузка…
        </div>
      )}
    </section>
  );
}

/**
 * Превью файла. Для изображений — миниатюра с blob-URL'ом
 * (axios грузит файл с Bearer-токеном, мы делаем ObjectURL для img).
 * Для остальных типов — иконка по content-type / расширению.
 */
function FilePreview({ attachment }: { attachment: AttachmentOut }) {
  const isImage = attachment.content_type.startsWith('image/');

  if (isImage) {
    return (
      <button
        type="button"
        onClick={() => {
          downloadAttachment(attachment).catch(() => {
            /* error toast уже покажет родительский handler если что */
          });
        }}
        className="
          shrink-0 size-10 rounded-sm border border-foreground/15
          overflow-hidden bg-foreground/5
          hover:border-foreground/40 transition-colors
        "
        title="Скачать изображение"
      >
        <AttachmentImage
          downloadUrl={attachment.download_url}
          alt={attachment.filename}
        />
      </button>
    );
  }

  const Icon = iconForType(attachment.content_type, attachment.filename);
  return (
    <div
      className="
        shrink-0 size-10 inline-flex items-center justify-center
        rounded-sm border border-foreground/15 bg-foreground/5
        text-muted-foreground
      "
      aria-hidden
    >
      <Icon className="size-4" />
    </div>
  );
}

/**
 * Самостоятельный компонент для inline-картинок: тянет файл через axios
 * (с Bearer'ом), создаёт ObjectURL, освобождает его при размонтировании.
 *
 * Зачем такой огород: <img src={url}> не передаёт Authorization-заголовок,
 * а наш токен живёт только в памяти. Альтернатива — токен в query-параметре
 * URL, но это компромисс по безопасности (попадает в логи nginx и историю).
 */
function AttachmentImage({
  downloadUrl,
  alt,
}: {
  downloadUrl: string;
  alt: string;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    fetchAttachmentBlobUrl(downloadUrl)
      .then((url) => {
        if (cancelled) {
          // Если компонент уже размонтировался — сразу освобождаем
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setBlobUrl(url);
      })
      .catch(() => {
        if (!cancelled) setErrored(true);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [downloadUrl]);

  if (errored) {
    return (
      <div className="w-full h-full flex items-center justify-center text-muted-foreground/60">
        <FileImage className="size-4" aria-hidden />
      </div>
    );
  }

  if (!blobUrl) {
    return (
      <div className="w-full h-full bg-foreground/8 animate-pulse" aria-hidden />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={blobUrl}
      alt={alt}
      width={40}
      height={40}
      className="w-full h-full object-cover"
    />
  );
}

function iconForType(contentType: string, filename: string) {
  // PDF
  if (contentType === 'application/pdf' || filename.endsWith('.pdf')) {
    return FileText;
  }
  // Spreadsheets
  if (
    contentType.includes('spreadsheet') ||
    contentType === 'application/vnd.ms-excel' ||
    /\.(xlsx?|csv)$/i.test(filename)
  ) {
    return FileSpreadsheet;
  }
  // Word / text
  if (
    contentType.startsWith('text/') ||
    contentType.includes('word') ||
    /\.(docx?|md|txt)$/i.test(filename)
  ) {
    return FileText;
  }
  // Image (handled above, but as fallback)
  if (contentType.startsWith('image/')) {
    return FileImage;
  }
  // Archive
  if (
    contentType.includes('zip') ||
    contentType.includes('compressed') ||
    contentType.includes('tar') ||
    contentType.includes('gzip') ||
    /\.(zip|7z|rar|tar|gz)$/i.test(filename)
  ) {
    return FileArchive;
  }
  return FileIcon;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

function pluralize(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
