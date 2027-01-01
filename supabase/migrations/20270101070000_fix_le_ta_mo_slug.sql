-- Bài "Lễ tạ mộ dòng họ Hà Quang năm 2026" đã đổi tiêu đề sau khi tạo nên slug còn theo tiêu đề cũ.
-- Đổi trước khi website bắt đầu dùng slug làm đường link, nên không có link nào bị hỏng.
UPDATE public.posts
SET slug = 'le-ta-mo-dong-ho-ha-quang-nam-2026'
WHERE slug = 'buoi-an-uong-sum-vay-sau-le-ta-mo-2026'
  AND NOT EXISTS (SELECT 1 FROM public.posts WHERE slug = 'le-ta-mo-dong-ho-ha-quang-nam-2026');
