import { api } from './client';
import type { AttachmentOut } from '@/lib/types/api';

/**
 * API прикреплённых файлов.
 *
 * Загрузка multipart, как и аватар: бэкенд валидирует тип/размер,
 * сохраняет файл на диск, возвращает метаданные.
 *
 * Лимиты на бэке (см. task_service/app/config.py):
 *   - 10 MB на файл (ATTACHMENT_MAX_SIZE_MB)
 *   - 20 файлов на задачу (ATTACHMENT_MAX_PER_TASK)
 *
 * ВАЖНО про доступ к файлам: эндпойнт раздачи требует Bearer-токен,
 * а access-токен у нас живёт только в памяти (Zustand). Поэтому
 * прямой `<a href={download_url}>` НЕ работает — браузер не приложит
 * Authorization-заголовок к обычному переходу по ссылке. Скачивание
 * идёт через `downloadAttachment()` ниже, а inline-превью картинок —
 * через blob-URL'ы (см. компонент AttachmentImage).
 */

export async function listAttachments(
  taskId: string,
): Promise<AttachmentOut[]> {
  const { data } = await api.get<AttachmentOut[]>(
    `/api/v1/tasks/${taskId}/attachments`,
  );
  return data;
}

export async function uploadAttachment(
  taskId: string,
  file: File,
): Promise<AttachmentOut> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post<AttachmentOut>(
    `/api/v1/tasks/${taskId}/attachments`,
    form,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  );
  return data;
}

export async function deleteAttachment(
  taskId: string,
  attachmentId: string,
): Promise<void> {
  await api.delete(`/api/v1/tasks/${taskId}/attachments/${attachmentId}`);
}

/**
 * Скачать файл и инициировать сохранение через временную ссылку.
 *
 * Через axios (с Bearer'ом из interceptor'а) тянем blob, делаем
 * ObjectURL, программно кликаем по `<a download>` и сразу освобождаем
 * URL. Это стандартный браузерный паттерн для аутентифицированного
 * скачивания: токен не попадает в URL, история браузера не засоряется.
 */
export async function downloadAttachment(
  attachment: AttachmentOut,
): Promise<void> {
  const response = await api.get<Blob>(attachment.download_url, {
    responseType: 'blob',
  });
  const blobUrl = URL.createObjectURL(response.data);
  try {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = attachment.filename;
    // Аппенд в DOM нужен для Firefox — тот не кликает по «оторванным»
    // элементам. Сразу после клика убираем.
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    // Освобождаем ресурс — даже если что-то выше упало
    URL.revokeObjectURL(blobUrl);
  }
}

/**
 * Загружает содержимое файла как ObjectURL для inline-рендеринга
 * (например в `<img src>`). Возвращает URL, который вызывающий код
 * обязан освободить через URL.revokeObjectURL когда компонент
 * размонтируется.
 */
export async function fetchAttachmentBlobUrl(
  downloadUrl: string,
): Promise<string> {
  const response = await api.get<Blob>(downloadUrl, {
    responseType: 'blob',
  });
  return URL.createObjectURL(response.data);
}
