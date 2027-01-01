-- Vai trò USER (thành viên thường) từng được gán mọi quyền lúc khởi tạo, nên gọi thẳng
-- Edge Function manage-family-member là sửa được gia phả. Chỉ giữ lại quyền xem.
-- Quản trị viên phụ không bị ảnh hưởng: quyền của họ nằm trong user_permissions.
DELETE FROM public.role_permissions rp
USING public.roles r, public.permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND r.code = 'USER'
  AND p.code NOT IN ('VIEW_FAMILY_TREE', 'VIEW_MEMBER_DETAIL');
