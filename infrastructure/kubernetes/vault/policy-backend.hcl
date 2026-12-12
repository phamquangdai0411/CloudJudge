# Quyền của Backend trong Vault: CHỈ mã hoá / giải mã / mã hoá lại (sau khi xoay khóa) bằng khóa Transit
# cloudjudge-source. Không đọc, xuất, xoá hay cấu hình khóa; không truy cập engine khác.
path "transit/encrypt/cloudjudge-source" {
  capabilities = ["update"]
}

path "transit/decrypt/cloudjudge-source" {
  capabilities = ["update"]
}

path "transit/rewrap/cloudjudge-source" {
  capabilities = ["update"]
}
