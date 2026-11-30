// HTML tab → /api/admin/articles/:id/html (SMA-91, spec/capabilities/html-mode.md → API).
import type { HtmlResponse } from '@/lib/api/dto';

import { apiRequest, articleApi, type ApiResult } from '../api';
import { uploadMultipart, type UploadOptions } from '../listen/listen-api';

export function getHtml(articleId: string): Promise<ApiResult<HtmlResponse>> {
  return apiRequest<HtmlResponse>(articleApi(articleId, 'html'));
}

export function deleteHtml(articleId: string): Promise<ApiResult<HtmlResponse>> {
  return apiRequest<HtmlResponse>(articleApi(articleId, 'html'), { method: 'DELETE' });
}

export function uploadHtmlFile(articleId: string, file: File, opts: UploadOptions = {}): Promise<ApiResult<HtmlResponse>> {
  const form = new FormData();
  form.append('file', file, file.name);
  return uploadMultipart<HtmlResponse>(articleApi(articleId, 'html'), form, opts);
}

export function htmlDownloadUrl(articleId: string): string {
  return articleApi(articleId, 'html/download');
}
