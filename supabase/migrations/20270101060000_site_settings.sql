-- Cài đặt chung của website, mỗi dòng là một công tắc/giá trị.
-- Chỉ Edge Functions (service role, bỏ qua RLS) đọc và ghi bảng này:
-- get-family-members trả cài đặt kèm dữ liệu cây, manage-family-member lưu thay đổi.
CREATE TABLE IF NOT EXISTS public.site_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.site_settings FROM anon, authenticated;
GRANT ALL ON public.site_settings TO service_role;

-- Mặc định tắt: cây gia phả thu gọn từ đời 7 như trước.
INSERT INTO public.site_settings (key, value)
VALUES ('tree_default_expanded', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;
