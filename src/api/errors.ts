export class ApiError extends Error {
  constructor(
    message: string,
    public status = 0,
    public kind: 'http' | 'network' | 'timeout' | 'format' | 'cancelled' | 'unreachable' = 'http',
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
export const formatError = (error: unknown) =>
  error instanceof ApiError ? error.message : '操作未完成，请刷新后重试';
export const formatMismatch = () =>
  new ApiError('响应格式不兼容，请确认 API Base 指向 Mihomo 控制接口', 0, 'format');
