/** Extracts a user-presentable message from an unknown thrown value (incl. Supabase errors). */
export function errorMessage(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  if (typeof e === 'object' && e && 'message' in e && typeof e.message === 'string') return e.message;
  return 'Something went wrong. Please try again.';
}
