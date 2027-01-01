-- Chính sách cũ áp dụng cho PUBLIC với điều kiện "true", nên bất kỳ ai có khóa công khai
-- của website đều đọc hoặc tự tạo được phiên đăng nhập của người khác.
-- Chỉ Edge Functions (service role, bỏ qua RLS) cần dùng bảng này.
DROP POLICY IF EXISTS "Service role can manage sessions" ON public.app_user_sessions;

ALTER TABLE public.app_user_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.app_user_sessions FROM anon, authenticated;
