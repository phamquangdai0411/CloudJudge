# Token quản trị "cloudjudge-admin" (scripts/setup-vault.sh): đủ để áp lại cấu hình CloudJudge, thay cho root
# token (root token bị thu hồi ngay sau init). KHÔNG có quyền mã hoá/giải mã, không đọc/xuất/xoá khóa, không sửa
# policy của chính nó, không tạo token mới.
path "sys/mounts" {
  capabilities = ["read"]
}
path "sys/mounts/transit" {
  capabilities = ["create", "read", "update"]
}
path "transit/keys/cloudjudge-source" {
  capabilities = ["create", "read", "update"]
}
path "transit/keys/cloudjudge-source/config" {
  capabilities = ["update"]
}
path "transit/keys/cloudjudge-source/rotate" {
  capabilities = ["update"]
}
path "sys/policies/acl/cloudjudge-backend" {
  capabilities = ["create", "read", "update"]
}
path "sys/auth" {
  capabilities = ["read"]
}
path "sys/auth/kubernetes" {
  capabilities = ["create", "read", "update", "sudo"]
}
path "auth/kubernetes/config" {
  capabilities = ["create", "read", "update"]
}
path "auth/kubernetes/role/backend" {
  capabilities = ["create", "read", "update"]
}
path "sys/audit" {
  capabilities = ["read", "sudo"]
}
path "sys/audit/stdout" {
  capabilities = ["create", "read", "update", "sudo"]
}
