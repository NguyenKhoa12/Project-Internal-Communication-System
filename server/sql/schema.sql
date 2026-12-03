
CREATE DATABASE IF NOT EXISTS schoolpbx CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE schoolpbx;
SET NAMES utf8mb4;

-- Vai trò
CREATE TABLE IF NOT EXISTS roles (
  id          VARCHAR(32) PRIMARY KEY,
  sort_order  INT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

-- Quyền
CREATE TABLE IF NOT EXISTS permissions (
  id        VARCHAR(64) PRIMARY KEY,
  group_id  VARCHAR(32) NOT NULL
) ENGINE=InnoDB;

-- Quyền mặc định của từng vai trò
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id        VARCHAR(32) NOT NULL,
  permission_id  VARCHAR(64) NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Tài khoản đăng nhập
CREATE TABLE IF NOT EXISTS accounts (
  id                      INT AUTO_INCREMENT PRIMARY KEY,
  staff_id                BIGINT NULL,
  username                VARCHAR(32) NOT NULL,
  uid                     VARCHAR(32) NULL,
  password_hash           VARCHAR(100) NOT NULL,
  role_id                 VARCHAR(32) NOT NULL,
  use_custom_permissions  TINYINT(1) NOT NULL DEFAULT 0,
  status                  ENUM('active', 'locked') NOT NULL DEFAULT 'active',
  must_change_password    TINYINT(1) NOT NULL DEFAULT 0,
  created_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login              DATETIME NULL,
  last_seen               DATETIME NULL,
  failed_logins           INT NOT NULL DEFAULT 0,
  login_locked_until      DATETIME NULL,
  token_version           INT NOT NULL DEFAULT 0,
  session_id              VARCHAR(32) NULL,
  UNIQUE KEY uq_accounts_username (username),
  UNIQUE KEY uq_accounts_uid (uid),
  UNIQUE KEY uq_accounts_staff (staff_id),
  FOREIGN KEY (role_id) REFERENCES roles(id)
) ENGINE=InnoDB;

-- Quyền riêng của tài khoản
CREATE TABLE IF NOT EXISTS account_permissions (
  account_id     INT NOT NULL,
  permission_id  VARCHAR(64) NOT NULL,
  PRIMARY KEY (account_id, permission_id),
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
  FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Ảnh đại diện
CREATE TABLE IF NOT EXISTS profile_photos (
  extension   VARCHAR(32) PRIMARY KEY,
  mime_type   VARCHAR(32) NOT NULL,
  data        MEDIUMBLOB NOT NULL,
  updated_by  INT NULL,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (updated_by) REFERENCES accounts(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Ảnh dùng chung của trang
CREATE TABLE IF NOT EXISTS site_assets (
  name        VARCHAR(32) PRIMARY KEY,
  mime_type   VARCHAR(32) NOT NULL,
  data        MEDIUMBLOB NOT NULL,
  updated_by  INT NULL,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (updated_by) REFERENCES accounts(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Danh bạ nhân sự
CREATE TABLE IF NOT EXISTS staff (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(100) NOT NULL,
  position    VARCHAR(100) NOT NULL DEFAULT '',
  extension   VARCHAR(32) NOT NULL DEFAULT '',
  department  VARCHAR(32) NOT NULL,
  status      VARCHAR(32) NOT NULL,
  phone       VARCHAR(20) NOT NULL DEFAULT '',
  birth_date  DATE NULL,
  KEY idx_staff_extension (extension)
) ENGINE=InnoDB;

-- Khoa / phòng ban
SET @new_departments = (
  SELECT COUNT(*) FROM information_schema.tables
  WHERE table_schema = DATABASE() AND table_name = 'departments'
) = 0;
CREATE TABLE IF NOT EXISTS departments (
  id          VARCHAR(32) PRIMARY KEY,
  name        VARCHAR(100) NOT NULL,
  group_id    VARCHAR(16) NOT NULL,
  sort_order  INT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

-- Danh sách ban đầu
INSERT INTO departments (id, name, group_id, sort_order)
SELECT d.id, d.name, d.group_id, d.sort_order FROM (
  SELECT 'admin' AS id, 'Quản lý và vận hành hệ thống' AS name, 'admin' AS group_id, 0 AS sort_order
  UNION ALL SELECT 'reception', 'Tổng đài', 'admin', 1
  UNION ALL SELECT 'bgh', 'Ban Giám hiệu', 'admin', 2
  UNION ALL SELECT 'daotao', 'Phòng Đào tạo', 'admin', 3
  UNION ALL SELECT 'ctsv', 'Phòng Công tác sinh viên', 'admin', 4
  UNION ALL SELECT 'taichinh', 'Phòng Tài chính - Kế toán', 'admin', 5
  UNION ALL SELECT 'thuvien', 'Thư viện', 'admin', 6
  UNION ALL SELECT 'baove', 'Phòng Bảo vệ', 'admin', 7
  UNION ALL SELECT 'yte', 'Phòng Y tế', 'admin', 8
  UNION ALL SELECT 'cntt', 'Khoa Công nghệ thông tin', 'faculty', 9
  UNION ALL SELECT 'qtkd', 'Khoa Quản trị kinh doanh', 'faculty', 10
  UNION ALL SELECT 'duoc', 'Khoa Dược', 'faculty', 11
  UNION ALL SELECT 'ngoaingu', 'Khoa Ngoại ngữ', 'faculty', 12
  UNION ALL SELECT 'luat', 'Khoa Luật', 'faculty', 13
) d WHERE @new_departments;

-- Tin nhắn
CREATE TABLE IF NOT EXISTS chat_messages (
  id           BIGINT AUTO_INCREMENT PRIMARY KEY,
  client_id    VARCHAR(64) NULL,
  conv_id      VARCHAR(100) NOT NULL,
  member_a     VARCHAR(32) NULL,
  member_b     VARCHAR(32) NULL,
  sender_ext   VARCHAR(32) NOT NULL,
  sender_name  VARCHAR(100) NOT NULL,
  text         TEXT NOT NULL,
  attachment   TEXT NULL,
  meeting      TEXT NULL,
  event        TEXT NULL,
  created_at   DATETIME(3) NOT NULL,
  UNIQUE KEY uq_chat_client (client_id),
  KEY idx_chat_conv (conv_id),
  KEY idx_chat_member_a (member_a),
  KEY idx_chat_member_b (member_b)
) ENGINE=InnoDB;

-- Trạng thái đã đọc tin nhắn
CREATE TABLE IF NOT EXISTS chat_reads (
  username   VARCHAR(32) NOT NULL,
  conv_id    VARCHAR(100) NOT NULL,
  last_read  VARCHAR(40) NOT NULL,
  PRIMARY KEY (username, conv_id)
) ENGINE=InnoDB;

-- Thông báo
CREATE TABLE IF NOT EXISTS notifications (
  id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  client_id     VARCHAR(64) NULL,
  title         VARCHAR(200) NOT NULL,
  message       TEXT NOT NULL,
  sender_name   VARCHAR(100) NOT NULL,
  sender_ext    VARCHAR(32) NOT NULL DEFAULT '',
  category      VARCHAR(32) NOT NULL DEFAULT 'general',
  pinned        TINYINT(1) NOT NULL DEFAULT 0,
  target_type   VARCHAR(16) NOT NULL,
  target_value  TEXT NULL,
  created_at    DATETIME(3) NOT NULL,
  UNIQUE KEY uq_noti_client (client_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notification_reads (
  notification_id  BIGINT NOT NULL,
  username         VARCHAR(32) NOT NULL,
  PRIMARY KEY (notification_id, username),
  FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Ảnh bìa của thông báo
CREATE TABLE IF NOT EXISTS notification_images (
  notification_id  BIGINT PRIMARY KEY,
  mime_type        VARCHAR(32) NOT NULL,
  data             MEDIUMBLOB NOT NULL,
  FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notification_photos (
  id               BIGINT AUTO_INCREMENT PRIMARY KEY,
  notification_id  BIGINT NOT NULL,
  position         INT NOT NULL,
  caption          VARCHAR(500) NOT NULL DEFAULT '',
  mime_type        VARCHAR(32) NOT NULL,
  data             MEDIUMBLOB NOT NULL,
  UNIQUE KEY uq_noti_photo (notification_id, position),
  FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Lượt thích bài trên bảng tin
CREATE TABLE IF NOT EXISTS notification_likes (
  notification_id  BIGINT NOT NULL,
  username         VARCHAR(32) NOT NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (notification_id, username),
  FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Phòng họp trực tuyến
CREATE TABLE IF NOT EXISTS conference_rooms (
  id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  code          VARCHAR(16) NOT NULL,
  title         VARCHAR(200) NOT NULL,
  description   TEXT NOT NULL,
  host_ext      VARCHAR(32) NOT NULL,
  host_name     VARCHAR(100) NOT NULL,
  participants  TEXT NOT NULL,
  start_time    DATETIME(3) NOT NULL,
  duration_min  INT NOT NULL DEFAULT 60,
  instant       TINYINT(1) NOT NULL DEFAULT 0,
  created_at    DATETIME(3) NOT NULL,
  started_at    DATETIME(3) NULL,
  ended_at      DATETIME(3) NULL,
  UNIQUE KEY uq_room_code (code)
) ENGINE=InnoDB;

-- Thời khóa biểu
CREATE TABLE IF NOT EXISTS schedule_events (
  slot_key  VARCHAR(20) PRIMARY KEY,
  title     VARCHAR(200) NOT NULL
) ENGINE=InnoDB;

-- Bảng phân công
CREATE TABLE IF NOT EXISTS assignments (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  client_id   VARCHAR(64) NULL,
  staff_name  VARCHAR(500) NOT NULL,
  staff_ids   TEXT NULL,
  task        VARCHAR(500) NOT NULL,
  kind        VARCHAR(16) NOT NULL DEFAULT 'other',
  work_date   VARCHAR(10) NOT NULL DEFAULT '',
  start_time  VARCHAR(5) NOT NULL DEFAULT '',
  end_time    VARCHAR(5) NOT NULL DEFAULT '',
  location    VARCHAR(100) NOT NULL DEFAULT '',
  deadline    VARCHAR(10) NOT NULL DEFAULT '',
  status      VARCHAR(32) NOT NULL,
  created_at  DATETIME(3) NOT NULL,
  updated_at  DATETIME(3) NULL,
  UNIQUE KEY uq_assign_client (client_id)
) ENGINE=InnoDB;

-- Cuộc gọi thất bại
CREATE TABLE IF NOT EXISTS failed_calls (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  client_id   VARCHAR(64) NULL,
  account_id  INT NULL,
  caller      VARCHAR(32) NOT NULL,
  callee      VARCHAR(40) NOT NULL,
  reason      VARCHAR(255) NOT NULL DEFAULT '',
  call_date   VARCHAR(10) NOT NULL,
  call_time   VARCHAR(8) NOT NULL,
  created_at  DATETIME(3) NOT NULL,
  UNIQUE KEY uq_failed_client (client_id),
  KEY idx_failed_account (account_id)
) ENGINE=InnoDB;

-- Nhóm chat tự tạo
CREATE TABLE IF NOT EXISTS chat_groups (
  id           BIGINT AUTO_INCREMENT PRIMARY KEY,
  name         VARCHAR(100) NOT NULL,
  department   VARCHAR(32) NULL,
  admins_only  TINYINT(1) NOT NULL DEFAULT 0,
  created_by   VARCHAR(32) NOT NULL,
  created_at   DATETIME(3) NOT NULL,
  deleted_at   DATETIME(3) NULL,
  deleted_by   VARCHAR(32) NULL
) ENGINE=InnoDB;

-- Thành viên nhóm
CREATE TABLE IF NOT EXISTS chat_group_members (
  group_id   BIGINT NOT NULL,
  username   VARCHAR(32) NOT NULL,
  role       ENUM('admin', 'member') NOT NULL DEFAULT 'member',
  blocked    TINYINT(1) NOT NULL DEFAULT 0,
  joined_at  DATETIME(3) NOT NULL,
  PRIMARY KEY (group_id, username),
  KEY idx_group_member (username),
  FOREIGN KEY (group_id) REFERENCES chat_groups(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Đoạn chat đã tắt thông báo
CREATE TABLE IF NOT EXISTS chat_mutes (
  username  VARCHAR(32) NOT NULL,
  conv_id   VARCHAR(100) NOT NULL,
  PRIMARY KEY (username, conv_id)
) ENGINE=InnoDB;

-- Cài đặt riêng của tài khoản
CREATE TABLE IF NOT EXISTS user_prefs (
  account_id  INT NOT NULL,
  pref_key    VARCHAR(32) NOT NULL,
  value       MEDIUMTEXT NOT NULL,
  PRIMARY KEY (account_id, pref_key),
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Thông tin chữ dùng chung của trang
CREATE TABLE IF NOT EXISTS site_info (
  name        VARCHAR(32) PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_by  INT NULL,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (updated_by) REFERENCES accounts(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Số lượt truy cập trang theo ngày
CREATE TABLE IF NOT EXISTS site_visits (
  day     DATE PRIMARY KEY,
  visits  INT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB;

-- Nâng cấp: máy nhánh mặc định
UPDATE staff s JOIN accounts a ON a.staff_id = s.id SET s.extension = a.username WHERE s.extension = '';

-- Nâng cấp: kiểu của staff_id
ALTER TABLE accounts MODIFY staff_id BIGINT NULL;

-- Nâng cấp: cột last_seen
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS last_seen DATETIME NULL;

-- Nâng cấp: tạm khóa đăng nhập khi nhập sai mật khẩu nhiều lần liên tiếp
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS failed_logins INT NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS login_locked_until DATETIME NULL;

-- Nâng cấp: nhóm chat đã xóa
ALTER TABLE chat_groups ADD COLUMN IF NOT EXISTS deleted_at DATETIME(3) NULL;
ALTER TABLE chat_groups ADD COLUMN IF NOT EXISTS deleted_by VARCHAR(32) NULL;

-- Nâng cấp: tin hệ thống của nhóm và nhóm tạo theo phòng ban
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS event TEXT NULL;
ALTER TABLE chat_groups ADD COLUMN IF NOT EXISTS department VARCHAR(32) NULL;

-- Nâng cấp: phân công theo ngày giờ
ALTER TABLE assignments MODIFY staff_name VARCHAR(500) NOT NULL;
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS staff_ids TEXT NULL;
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS kind VARCHAR(16) NOT NULL DEFAULT 'other';
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS work_date VARCHAR(10) NOT NULL DEFAULT '';
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS start_time VARCHAR(5) NOT NULL DEFAULT '';
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS end_time VARCHAR(5) NOT NULL DEFAULT '';
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS location VARCHAR(100) NOT NULL DEFAULT '';

-- Nâng cấp: lần cuối phân công thay đổi
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS updated_at DATETIME(3) NULL;

-- Nâng cấp: vai trò giảng viên
SET @new_role = (SELECT COUNT(*) FROM roles WHERE id = 'lecturer') = 0;
INSERT IGNORE INTO roles (id, sort_order) VALUES ('lecturer', 4);
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT 'lecturer', permission_id FROM role_permissions WHERE role_id = 'staff' AND @new_role;

-- Nâng cấp: cuộc họp kết thúc sớm khi mọi người đã rời phòng
ALTER TABLE conference_rooms ADD COLUMN IF NOT EXISTS ended_at DATETIME(3) NULL;

-- Nâng cấp: lúc người đầu tiên vào được phòng họp
SET @new_started_at = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'conference_rooms' AND column_name = 'started_at'
) = 0;
ALTER TABLE conference_rooms ADD COLUMN IF NOT EXISTS started_at DATETIME(3) NULL AFTER created_at;
UPDATE conference_rooms SET started_at = start_time WHERE @new_started_at AND start_time <= NOW(3);

-- Nâng cấp: quyền tạo nhóm chat theo phòng ban
SET @new_permission = (SELECT COUNT(*) FROM permissions WHERE id = 'chat.department_group') = 0;
INSERT IGNORE INTO permissions (id, group_id) VALUES ('chat.department_group', 'contact');
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT id, 'chat.department_group' FROM roles WHERE id IN ('admin', 'manager') AND @new_permission;

-- Nâng cấp: thu hồi token khi đổi / đặt lại mật khẩu
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0;

-- Nâng cấp: cuộc gọi thất bại gắn với tài khoản đã gọi
ALTER TABLE failed_calls ADD COLUMN IF NOT EXISTS account_id INT NULL AFTER client_id;
ALTER TABLE failed_calls ADD INDEX IF NOT EXISTS idx_failed_account (account_id);
UPDATE failed_calls f JOIN accounts a ON a.username = f.caller SET f.account_id = a.id WHERE f.account_id IS NULL;
UPDATE failed_calls f JOIN staff s ON s.extension = f.caller JOIN accounts a ON a.staff_id = s.id
  SET f.account_id = a.id WHERE f.account_id IS NULL;

-- Nâng cấp: mã số 3 chữ số của khoa / phòng ban và số SIP cấp cố định cho tài khoản theo mã đó
ALTER TABLE departments ADD COLUMN IF NOT EXISTS code VARCHAR(3) NULL AFTER name;
ALTER TABLE departments ADD UNIQUE KEY IF NOT EXISTS uq_departments_code (code);
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS sip_extension VARCHAR(32) NULL AFTER username;

-- Nâng cấp: SIP secret admin đặt cho máy nhánh mang mã khoa trên FreePBX
ALTER TABLE departments ADD COLUMN IF NOT EXISTS sip_secret VARCHAR(64) NULL AFTER code;

-- Nâng cấp: thu hồi tin nhắn
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS recalled_at DATETIME(3) NULL;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS forwarded TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE chat_messages ADD INDEX IF NOT EXISTS idx_chat_recalled (recalled_at);
CREATE TABLE IF NOT EXISTS chat_hidden (
  username    VARCHAR(32) NOT NULL,
  message_id  BIGINT NOT NULL,
  hidden_at   DATETIME(3) NOT NULL,
  PRIMARY KEY (username, message_id),
  KEY idx_chat_hidden_time (username, hidden_at),
  FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Nâng cấp: ghim tin nhắn và lần cuối đổi ghim
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS pinned_at DATETIME(3) NULL;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS pinned_by VARCHAR(32) NULL;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS pin_changed_at DATETIME(3) NULL;
ALTER TABLE chat_messages ADD INDEX IF NOT EXISTS idx_chat_pin_changed (pin_changed_at);

-- Nâng cấp: hộp thư thoại
CREATE TABLE IF NOT EXISTS voicemails (
  id           BIGINT AUTO_INCREMENT PRIMARY KEY,
  account_id   INT NOT NULL,
  name         VARCHAR(64) NOT NULL,
  mime_type    VARCHAR(32) NOT NULL,
  data         MEDIUMBLOB NOT NULL,
  duration_sec INT NOT NULL DEFAULT 0,
  peer_number  VARCHAR(32) NOT NULL DEFAULT '',
  peer_name    VARCHAR(100) NOT NULL DEFAULT '',
  created_at   DATETIME(3) NOT NULL,
  UNIQUE KEY uq_voicemail_name (account_id, name),
  KEY idx_voicemail_account (account_id, created_at),
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Nâng cấp: lời nhắn thoại người gọi để lại trên voicemail của FreePBX khi không ai nghe máy
ALTER TABLE voicemails ADD COLUMN IF NOT EXISTS kind ENUM('recording', 'message') NOT NULL DEFAULT 'recording' AFTER account_id;
ALTER TABLE voicemails ADD COLUMN IF NOT EXISTS heard_at DATETIME(3) NULL;
ALTER TABLE voicemails ADD INDEX IF NOT EXISTS idx_voicemail_kind (account_id, kind, created_at);
ALTER TABLE voicemails ADD COLUMN IF NOT EXISTS source_id VARCHAR(80) NULL;
ALTER TABLE voicemails ADD UNIQUE KEY IF NOT EXISTS uq_voicemail_source (source_id);

-- Nâng cấp: hộp thư hỗ trợ dùng chung
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS agent VARCHAR(32) NULL;
INSERT IGNORE INTO permissions (id, group_id) VALUES ('support.reply', 'contact');

-- Nâng cấp: trạng thái yêu cầu hỗ trợ
CREATE TABLE IF NOT EXISTS support_threads (
  conv_id     VARCHAR(100) PRIMARY KEY,
  status      ENUM('new', 'in_progress', 'done') NOT NULL DEFAULT 'new',
  updated_by  VARCHAR(32) NULL,
  updated_at  DATETIME(3) NOT NULL
) ENGINE=InnoDB;

-- Nâng cấp: vai trò nhân viên hỗ trợ
SET @new_support_role = (SELECT COUNT(*) FROM roles WHERE id = 'support') = 0;
INSERT IGNORE INTO roles (id, sort_order) VALUES ('support', 5);
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT 'support', permission_id FROM role_permissions WHERE role_id = 'staff' AND @new_support_role;
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT DISTINCT 'support', 'support.reply' FROM role_permissions WHERE role_id = 'staff' AND @new_support_role;
DELETE FROM role_permissions WHERE permission_id = 'support.reply' AND role_id NOT IN ('admin', 'support');
DELETE ap FROM account_permissions ap JOIN accounts a ON a.id = ap.account_id
  WHERE ap.permission_id = 'support.reply' AND a.role_id NOT IN ('admin', 'support');

-- Nâng cấp: chuyển quản trị
CREATE TABLE IF NOT EXISTS support_escalations (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  conv_id     VARCHAR(100) NULL,
  category    VARCHAR(16) NOT NULL,
  details     TEXT NOT NULL,
  status      ENUM('pending', 'approved', 'rejected', 'done') NOT NULL DEFAULT 'pending',
  created_by  VARCHAR(32) NOT NULL,
  created_at  DATETIME(3) NOT NULL,
  handled_by  VARCHAR(32) NULL,
  handled_at  DATETIME(3) NULL,
  admin_note  TEXT NULL,
  KEY idx_escalation_status (status),
  KEY idx_escalation_conv (conv_id)
) ENGINE=InnoDB;

-- Nâng cấp: nhật ký kiểm tra
CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  created_at  DATETIME(3) NOT NULL,
  account_id  INT NULL,
  username    VARCHAR(32) NULL,
  ip          VARCHAR(64) NOT NULL DEFAULT '',
  action      VARCHAR(40) NOT NULL,
  target      VARCHAR(100) NULL,
  detail      TEXT NULL,
  KEY idx_audit_time (created_at),
  KEY idx_audit_action (action, id)
) ENGINE=InnoDB;

-- Nâng cấp: SIP secret lưu dạng mã hóa AES-256-GCM
ALTER TABLE departments MODIFY sip_secret VARCHAR(255) NULL;

-- Nâng cấp: phòng kín
ALTER TABLE conference_rooms ADD COLUMN IF NOT EXISTS is_private TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE conference_rooms ADD COLUMN IF NOT EXISTS allowed_departments TEXT NULL;

-- Nâng cấp: link khách vào phòng họp
CREATE TABLE IF NOT EXISTS conference_guest_links (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  room_id     BIGINT NOT NULL,
  key_hash    CHAR(64) NOT NULL,
  label       VARCHAR(100) NOT NULL DEFAULT '',
  expires_at  DATETIME(3) NOT NULL,
  created_by  VARCHAR(32) NOT NULL,
  created_at  DATETIME(3) NOT NULL,
  revoked_at  DATETIME(3) NULL,
  UNIQUE KEY uq_guest_key (key_hash),
  KEY idx_guest_room (room_id),
  FOREIGN KEY (room_id) REFERENCES conference_rooms(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Nâng cấp: thả cảm xúc vào tin nhắn
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS reactions TEXT NULL;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS reaction_changed_at DATETIME(3) NULL;
ALTER TABLE chat_messages ADD INDEX IF NOT EXISTS idx_chat_reaction_changed (reaction_changed_at);

-- Nâng cấp: gửi ảnh
CREATE TABLE IF NOT EXISTS chat_files (
  id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  conv_id       VARCHAR(100) NOT NULL,
  uploader      VARCHAR(32) NOT NULL,
  kind          VARCHAR(8) NOT NULL,
  name          VARCHAR(255) NOT NULL,
  mime_type     VARCHAR(100) NOT NULL,
  size          INT UNSIGNED NOT NULL,
  storage_path  VARCHAR(100) NOT NULL,
  created_at    DATETIME(3) NOT NULL,
  KEY idx_chat_files_created (created_at)
) ENGINE=InnoDB;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS file_id BIGINT NULL;
ALTER TABLE chat_messages ADD INDEX IF NOT EXISTS idx_chat_file (file_id);

-- Nâng cấp: bộ vai trò theo danh sách của trường
SET @has_role_data = (SELECT COUNT(*) FROM role_permissions) > 0;
SET @new_board = (SELECT COUNT(*) FROM roles WHERE id = 'board') = 0;
SET @new_it = (SELECT COUNT(*) FROM roles WHERE id = 'it') = 0;
SET @new_academic = (SELECT COUNT(*) FROM roles WHERE id = 'academic') = 0;
INSERT IGNORE INTO roles (id, sort_order) VALUES ('board', 1), ('it', 4), ('academic', 5);
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT 'board', id FROM permissions WHERE @new_board AND @has_role_data AND id IN (
    'calls.view_own', 'calls.view_all', 'calls.click_to_call', 'chat.use', 'chat.department_group',
    'conference.join', 'conference.create', 'staff.view', 'notifications.send');
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT 'it', id FROM permissions WHERE @new_it AND @has_role_data AND id IN (
    'calls.view_own', 'calls.view_all', 'calls.click_to_call', 'chat.use', 'conference.join', 'staff.view',
    'accounts.manage');
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT 'academic', id FROM permissions WHERE @new_academic AND @has_role_data AND id IN (
    'calls.view_own', 'calls.click_to_call', 'chat.use', 'conference.join', 'conference.create', 'staff.view',
    'schedule.manage', 'notifications.send');
UPDATE accounts SET role_id = 'lecturer' WHERE role_id = 'staff';
UPDATE staff SET position = 'lecturer' WHERE position = 'staff';
DELETE FROM roles WHERE id = 'staff';
UPDATE roles SET sort_order = FIELD(id, 'admin', 'board', 'manager', 'support', 'it', 'academic', 'operator', 'lecturer') - 1
  WHERE id IN ('admin', 'board', 'manager', 'support', 'it', 'academic', 'operator', 'lecturer');

-- Nâng cấp: yêu cầu hỗ trợ
CREATE TABLE IF NOT EXISTS support_request_groups (
  id          VARCHAR(32) PRIMARY KEY,
  name        VARCHAR(100) NOT NULL,
  sort_order  INT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

-- Loại yêu cầu hỗ trợ
CREATE TABLE IF NOT EXISTS support_request_types (
  id                VARCHAR(40) PRIMARY KEY,
  group_id          VARCHAR(32) NOT NULL,
  name              VARCHAR(120) NOT NULL,
  description       VARCHAR(300) NOT NULL DEFAULT '',
  template          TEXT NULL,
  handler_role      VARCHAR(32) NOT NULL,
  approver_role     VARCHAR(32) NULL,
  default_priority  ENUM('normal', 'high', 'urgent') NOT NULL DEFAULT 'normal',
  common            TINYINT(1) NOT NULL DEFAULT 0,
  active            TINYINT(1) NOT NULL DEFAULT 1,
  sort_order        INT NOT NULL DEFAULT 0,
  KEY idx_support_type_group (group_id, sort_order),
  FOREIGN KEY (group_id) REFERENCES support_request_groups(id)
) ENGINE=InnoDB;

-- Yêu cầu
CREATE TABLE IF NOT EXISTS support_requests (
  id                    BIGINT AUTO_INCREMENT PRIMARY KEY,
  type_id               VARCHAR(40) NOT NULL,
  type_name             VARCHAR(120) NOT NULL,
  group_id              VARCHAR(32) NOT NULL,
  title                 VARCHAR(200) NOT NULL,
  content               TEXT NOT NULL,
  priority              ENUM('normal', 'high', 'urgent') NOT NULL DEFAULT 'normal',
  status                ENUM('pending', 'received', 'in_progress', 'waiting_approval', 'need_info', 'completed', 'rejected', 'cancelled')
                          NOT NULL DEFAULT 'pending',
  handler_role          VARCHAR(32) NOT NULL,
  approver_role         VARCHAR(32) NULL,
  approval_before       TINYINT(1) NOT NULL DEFAULT 0,
  requester             VARCHAR(32) NOT NULL,
  requester_department  VARCHAR(64) NULL,
  created_by            VARCHAR(32) NOT NULL,
  assignee              VARCHAR(32) NULL,
  conv_id               VARCHAR(100) NULL,
  legacy_escalation_id  BIGINT NULL,
  last_event_id         BIGINT NULL,
  created_at            DATETIME(3) NOT NULL,
  updated_at            DATETIME(3) NOT NULL,
  closed_at             DATETIME(3) NULL,
  UNIQUE KEY uq_support_request_legacy (legacy_escalation_id),
  KEY idx_support_request_requester (requester),
  KEY idx_support_request_handler (handler_role, status),
  KEY idx_support_request_assignee (assignee),
  KEY idx_support_request_updated (updated_at)
) ENGINE=InnoDB;

-- Lịch sử xử lý
CREATE TABLE IF NOT EXISTS support_request_events (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id  BIGINT NOT NULL,
  actor       VARCHAR(32) NULL,
  kind        VARCHAR(24) NOT NULL,
  status      VARCHAR(20) NULL,
  text        TEXT NULL,
  data        TEXT NULL,
  created_at  DATETIME(3) NOT NULL,
  KEY idx_support_event_request (request_id, id),
  KEY idx_support_event_actor (actor),
  FOREIGN KEY (request_id) REFERENCES support_requests(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Tệp đính kèm
CREATE TABLE IF NOT EXISTS support_request_files (
  id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id    BIGINT NOT NULL,
  uploader      VARCHAR(32) NOT NULL,
  kind          VARCHAR(8) NOT NULL,
  name          VARCHAR(255) NOT NULL,
  mime_type     VARCHAR(100) NOT NULL,
  size          INT UNSIGNED NOT NULL,
  storage_path  VARCHAR(100) NOT NULL,
  created_at    DATETIME(3) NOT NULL,
  KEY idx_support_file_request (request_id),
  FOREIGN KEY (request_id) REFERENCES support_requests(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Danh mục cài sẵn
INSERT IGNORE INTO support_request_groups (id, name, sort_order) VALUES
  ('account', 'Tài khoản và hệ thống', 1),
  ('academic', 'Đào tạo', 2),
  ('personal', 'Thông tin cá nhân và nghỉ phép', 3),
  ('call', 'Cuộc gọi và kết nối', 4),
  ('approval', 'Phê duyệt', 5),
  ('other', 'Khác', 6);

INSERT IGNORE INTO support_request_types
  (id, group_id, name, description, template, handler_role, approver_role, default_priority, common, sort_order) VALUES
  ('account_new', 'account', 'Cấp tài khoản', 'Xin cấp tài khoản sử dụng hệ thống',
    'Người sử dụng (họ tên, khoa / phòng): \nChức vụ: \nMục đích sử dụng: ', 'it', NULL, 'high', 1, 1),
  ('account_recovery', 'account', 'Khôi phục tài khoản', 'Hỗ trợ lấy lại quyền truy cập: quên mật khẩu, tài khoản bị khóa',
    'Tên đăng nhập: \nTình trạng (quên mật khẩu, bị khóa, không đăng nhập được...): \nThời điểm bắt đầu gặp lỗi: ', 'it', NULL, 'high', 1, 2),
  ('access_grant', 'account', 'Cấp quyền truy cập', 'Xin quyền sử dụng chức năng trên hệ thống',
    'Chức năng cần cấp quyền: \nLý do: \nThời hạn sử dụng (nếu có): ', 'it', NULL, 'normal', 0, 3),
  ('software_bug', 'account', 'Báo lỗi phần mềm', 'Báo lỗi trang web hoặc chức năng của hệ thống',
    'Chức năng bị lỗi: \nCác bước dẫn đến lỗi: \nThông báo lỗi (nếu có, đính kèm ảnh chụp màn hình): ', 'it', NULL, 'high', 1, 4),
  ('device_support', 'account', 'Hỗ trợ thiết bị', 'Micro, loa, tai nghe, camera không dùng được khi gọi hoặc họp trực tuyến',
    'Thiết bị: \nĐang dùng chức năng (gọi điện, họp trực tuyến...): \nTình trạng lỗi: ', 'it', NULL, 'high', 1, 5),
  ('schedule_change', 'academic', 'Đổi lịch giảng dạy', 'Đề nghị thay đổi lịch dạy trên thời khóa biểu',
    'Môn học / lớp: \nLịch hiện tại: \nLịch đề xuất: \nLý do: ', 'academic', NULL, 'high', 1, 1),
  ('room_change', 'academic', 'Đổi phòng học', 'Đề nghị thay đổi phòng học, địa điểm dạy',
    'Môn học / lớp: \nPhòng hiện tại: \nPhòng đề xuất: \nThời gian áp dụng: \nLý do: ', 'academic', NULL, 'high', 1, 2),
  ('timetable_fix', 'academic', 'Điều chỉnh thời khóa biểu', 'Báo sai hoặc yêu cầu điều chỉnh lịch',
    'Lịch bị sai / cần điều chỉnh (ngày, buổi, môn): \nĐề xuất điều chỉnh: ', 'academic', NULL, 'normal', 0, 3),
  ('teaching_assignment', 'academic', 'Hỗ trợ phân công giảng dạy', 'Đề nghị phân công hoặc điều chỉnh môn dạy',
    'Môn học: \nLớp: \nNội dung đề nghị: ', 'academic', NULL, 'normal', 0, 4),
  ('teaching_hours', 'academic', 'Xác nhận giờ giảng', 'Yêu cầu xác nhận số giờ giảng dạy',
    'Học kỳ / năm học: \nCác môn học, lớp: \nSố giờ giảng đề nghị xác nhận: ', 'academic', NULL, 'normal', 1, 5),
  ('profile_update', 'personal', 'Điều chỉnh thông tin cá nhân', 'Sửa thông tin hồ sơ trong danh bạ nhân sự',
    'Thông tin cần điều chỉnh (họ tên, chức vụ, khoa / phòng, số điện thoại...): \nThông tin đúng: ', 'support', NULL, 'normal', 1, 1),
  ('leave_request', 'personal', 'Đăng ký nghỉ phép', 'Gửi yêu cầu nghỉ phép, Trưởng khoa duyệt trước',
    'Nghỉ từ ngày: \nĐến ngày: \nLý do: \nNgười dạy thay / bàn giao công việc (nếu có): ', 'support', 'manager', 'normal', 1, 2),
  ('call_connect', 'call', 'Hỗ trợ kết nối cuộc gọi', 'Nhờ tổng đài kết nối tới đơn vị hoặc người cần gọi',
    'Đơn vị / người cần liên hệ: \nThời gian mong muốn: \nNội dung cần trao đổi: ', 'operator', NULL, 'normal', 0, 1),
  ('call_issue', 'call', 'Báo lỗi cuộc gọi, máy nhánh', 'Không gọi được, máy nhánh không đổ chuông, chất lượng cuộc gọi kém',
    'Máy nhánh: \nTình trạng lỗi: \nThời điểm xảy ra: ', 'operator', NULL, 'normal', 0, 2),
  ('approval_faculty', 'approval', 'Xin phê duyệt cấp khoa', 'Gửi nội dung cần Trưởng khoa phê duyệt, xin xử lý ngoại lệ',
    'Nội dung cần phê duyệt: \nLý do: \nThời hạn mong muốn: ', 'manager', NULL, 'normal', 1, 1),
  ('approval_school', 'approval', 'Xin phê duyệt cấp trường', 'Gửi nội dung vượt thẩm quyền cấp khoa lên Ban giám hiệu',
    'Nội dung cần phê duyệt: \nLý do: \nThời hạn mong muốn: ', 'board', NULL, 'normal', 0, 2),
  ('other', 'other', 'Yêu cầu khác', 'Việc chưa có trong danh mục: nhân viên hỗ trợ tiếp nhận và chuyển tới đúng bộ phận',
    '', 'support', NULL, 'normal', 0, 1);

-- Chuyển các yêu cầu "chuyển quản trị" cũ sang yêu cầu hỗ trợ
INSERT INTO support_requests
  (type_id, type_name, group_id, title, content, priority, status, handler_role, requester, requester_department,
   created_by, assignee, conv_id, legacy_escalation_id, created_at, updated_at, closed_at)
SELECT t.id, t.name, t.group_id,
  CASE e.category WHEN 'work_approval' THEN 'Duyệt yêu cầu công việc' WHEN 'account' THEN 'Vấn đề tài khoản'
    WHEN 'password' THEN 'Mật khẩu' WHEN 'bug' THEN 'Báo lỗi phần mềm' ELSE 'Việc khác' END,
  e.details, 'normal',
  CASE e.status WHEN 'pending' THEN 'pending' WHEN 'rejected' THEN 'rejected' ELSE 'completed' END,
  'admin', e.created_by,
  (SELECT s.department FROM accounts a JOIN staff s ON s.id = a.staff_id WHERE a.username = e.created_by LIMIT 1),
  e.created_by, e.handled_by, e.conv_id, e.id, e.created_at, COALESCE(e.handled_at, e.created_at),
  CASE WHEN e.status = 'pending' THEN NULL ELSE e.handled_at END
FROM support_escalations e
JOIN support_request_types t ON t.id = CASE e.category
  WHEN 'account' THEN 'account_recovery' WHEN 'password' THEN 'account_recovery' WHEN 'bug' THEN 'software_bug' ELSE 'other' END
WHERE NOT EXISTS (SELECT 1 FROM support_requests r WHERE r.legacy_escalation_id = e.id);
INSERT INTO support_request_events (request_id, actor, kind, status, text, data, created_at)
SELECT r.id, r.created_by, 'created', 'pending', NULL, NULL, r.created_at FROM support_requests r
WHERE r.legacy_escalation_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM support_request_events x WHERE x.request_id = r.id);
INSERT INTO support_request_events (request_id, actor, kind, status, text, data, created_at)
SELECT r.id, e.handled_by, 'status', r.status,
  NULLIF(CONCAT_WS(' - ', CASE WHEN e.status = 'approved' THEN 'Đã duyệt' END, e.admin_note), ''), NULL, e.handled_at
FROM support_requests r JOIN support_escalations e ON e.id = r.legacy_escalation_id
WHERE e.status <> 'pending' AND e.handled_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM support_request_events x WHERE x.request_id = r.id AND x.kind = 'status');
UPDATE support_requests r
  SET r.last_event_id = (SELECT MAX(x.id) FROM support_request_events x WHERE x.request_id = r.id)
  WHERE r.legacy_escalation_id IS NOT NULL AND r.last_event_id IS NULL;

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS photo_layout VARCHAR(16) NOT NULL DEFAULT 'grid';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS cover_photo INT NOT NULL DEFAULT 0;
INSERT IGNORE INTO notification_photos (notification_id, position, caption, mime_type, data)
SELECT notification_id, 0, '', mime_type, data FROM notification_images;

-- Nâng cấp: vai trò nhân viên
SET @new_employee_role = (SELECT COUNT(*) FROM roles WHERE id = 'employee') = 0;
INSERT IGNORE INTO roles (id, sort_order) VALUES ('employee', 8);
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT 'employee', permission_id FROM role_permissions WHERE role_id = 'lecturer' AND @new_employee_role;

-- Nâng cấp: đổi tên phòng ban Quản trị hệ thống thành Quản lý và vận hành hệ thống
UPDATE departments SET name = 'Quản lý và vận hành hệ thống' WHERE id = 'admin' AND name = 'Quản trị hệ thống';

-- Nâng cấp: mô tả vai trò do quản trị viên viết
ALTER TABLE roles ADD COLUMN IF NOT EXISTS description VARCHAR(500) NULL;

-- Nâng cấp: mã định danh cố định của tài khoản
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS uid VARCHAR(32) NULL AFTER username;
UPDATE accounts SET uid = username WHERE uid IS NULL;
UPDATE accounts SET uid = CONCAT('~', id) WHERE uid LIKE '~t%';
ALTER TABLE accounts ADD UNIQUE KEY IF NOT EXISTS uq_accounts_uid (uid);

-- Nâng cấp: mỗi tài khoản chỉ một phiên đăng nhập
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS session_id VARCHAR(32) NULL;

-- Nâng cấp: đổi tên phòng ban Tổng đài viên thành Tổng đài
UPDATE departments SET name = 'Tổng đài' WHERE id = 'reception' AND name = 'Tổng đài viên';
