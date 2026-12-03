# School Softswitch PBX

[English](#english) | [Tiếng Việt](#tiếng-việt)

User guide / Hướng dẫn sử dụng: [English](#7-user-guide) | [Tiếng Việt](#17-hướng-dẫn-sử-dụng-web)

## English

An internal phone system for a school, made of a browser-based website, an API server and a FreePBX phone server. Staff sign in to the website to call with a WebRTC softphone, read call history and voicemail, chat, join video meetings, check timetables and assignments, send support requests and read the news board. Administrators manage accounts, roles, departments and system settings.

This is a student project, not a system in production use.

How to use each feature of the website is in [7. User guide](#7-user-guide). The full installation guide for the API server, FreePBX and Jitsi, and the API reference, are in the Vietnamese section (sections 8–13).

---

### 1. Features

| Page | Path | Description |
|---|---|---|
| Sign in | `/` | Accounts stored in the database, passwords hashed with bcrypt. One session per account. Repeated wrong passwords are blocked per IP + account and per IP |
| Change password | `/change-password` | Change your own password; required after an administrator resets it with "must change" |
| Home | `/home` | Clock, unread news and messages, upcoming meetings, shortcuts |
| News board | `/news` | Posts with photos, likes and read counts; the "Manage" tab sends posts to everyone or to chosen departments (`notifications.send`) |
| Timetable | `/schedule` | Timeline split into three 8-hour parts of the day, with your own or everyone's assignments |
| Assignments | `/assignments` | Assignments by date and time for one or more staff, week by week |
| Dialer | `/dialer` | Keypad, contacts, recent calls; calls to extensions or outside numbers (only switchboard operators call outside) |
| Call history | `/calls` | Call detail records (CDR) read from FreePBX by the API, plus failed calls; CSV export in three blocks: details (report, school name from the footer settings, export time, exported by, date range and active filters), summary (total calls and counts by result) and the call table |
| Voicemail | `/voicemail` | Messages callers left on FreePBX and call recordings made in the browser |
| Call statistics | `/call-stats` | Charts by day, hour and call result (`calls.view_all`) |
| Messages | `/chat` | One-to-one and group chat, images, files, voice messages, reactions, pins, forwarding, recall |
| Support | `/support` | Support requests by type, routed to the handling role, with approval, history and attachments; shared support inbox (`/support/inbox`) and catalog settings (`/support/settings`) |
| Meetings | `/conference` | Video meetings on Jitsi: instant or scheduled rooms, private rooms, guest links |
| Staff directory | `/staff` | Staff by department and position |
| Departments | `/departments` | Departments and faculties with a 3-digit code |
| Accounts and roles | `/accounts` | Create, lock and delete accounts, reset passwords, role permission matrix, role descriptions |
| Settings | `/settings` | Personal info, theme and language, call volume and softphone status, notifications, site logo, sign-in page images and text, footer (system administrators) |
| Guest join | `/guest/:key` | Join a meeting with a guest link, no account needed |

---

### 2. Architecture

```
                         Browser (React)
                  https://<project>.pages.dev
                  |             |                |
   Data, sign-in, realtime      | Calls (WSS)    | Meetings
                  v             v                v
   +-----------------------+  +-----------------+  +------------------+
   | API server (Ubuntu)   |  | FreePBX         |  | Jitsi Meet       |
   | schoolapi.lan:4444    |  | Asterisk, CDR   |  | JWT from the API |
   | Express + MariaDB     |  | :8089/ws        |  |                  |
   +-----------------------+  +-----------------+  +------------------+
              |  GraphQL API: extensions, call history  ^
              +-----------------------------------------+
```

- Frontend: static build on Cloudflare Pages, rebuilt on every push to `main`.
- API server: Ubuntu virtual machine running the Express API, the WebSocket channel and MariaDB.
- FreePBX: calls (SIP/WebRTC), queue, voicemail, CDR. The API creates and deletes extensions and reads CDR through the FreePBX GraphQL API.
- Jitsi: video meetings; the API signs a JWT for each person allowed into a room.
- Remote access: team machines use Tailscale; the API can be published with Tailscale Funnel.

---

### 3. Technology

| Component | Technology |
|---|---|
| User interface | React 19, React Router 7, Vite 8, lucide-react, Recharts |
| Calling | SIP.js 0.21 (WebRTC), FreePBX 17 / Asterisk |
| API | Node.js 20, Express 4, ws, jsonwebtoken, bcryptjs, mysql2 |
| Database | MariaDB (database `schoolpbx`) |
| Meetings | Jitsi Meet with token authentication |
| Deployment | Cloudflare Pages, systemd, Tailscale / Tailscale Funnel |
| Code quality | oxlint, Prettier (`.prettierrc.json`) |

---

### 4. Project structure

```
school-softswitch-pbx/
  frontend/            React application (Vite): api, components, context, hooks, i18n, pages, routes, services, styles, utils
  server/
    src/               Express API: config, middleware, routes, services, scripts, utils
    sql/schema.sql     Database, tables and upgrade blocks
    freepbx/           Scripts and systemd units installed on the FreePBX machine
    .env.example       API configuration template
  certs/               Self-signed certificates for freepbx.local and schoolapi.lan
  .prettierrc.json     Code formatting rules
```

Code conventions: formatted with Prettier (`.prettierrc.json`); each function has one short comment line naming it, with no descriptive comments inside function bodies; CSS keeps only section headers `/* ===== Name ===== */`.

---

### 5. Running the frontend

```bash
npm run setup     # install frontend packages
npm run dev       # development server at http://localhost:5173
npm run lint      # lint the code
npm run build     # build into frontend/dist
```

Build-time variables: `VITE_API_URL` (default `https://schoolapi.lan:4444/api`), `VITE_FREEPBX_HOST` (default `freepbx.local`), `VITE_JITSI_DOMAIN`.

---

### 6. Default account

`npm run seed` on a new API server creates only `admin`, with the `ADMIN_PASSWORD` value from `.env`. Other accounts are created on the Accounts page.

---

### 7. User guide

The left menu only shows the pages your account is allowed to use, so you may not see every item below.

#### 7.1. Signing in and general use

- Sign in with the username and password an administrator gave you. Tick "Remember me for 7 days" to stay signed in on your own computer. If you forget your password, ask an administrator to reset it.
- If you are using a temporary password, the website opens the Set a new password page. The new password needs at least 8 characters, an uppercase letter and a special character, and must not contain the username. To change it later: Settings > Account > Password.
- An account can only be signed in on one computer at a time. To switch computers, log out on the old one first.
- The top bar has:
  - **Search features** (`Ctrl K`): type a page name or keyword (for example "call", "timetable", "password") and press Enter to open it.
  - The Tiếng Việt / English switch and the light / dark switch.
  - **Notifications** (bell): new posts, new assignments, meeting invitations, being added to a chat group, support requests waiting for you. Click a notification to open it, click "Mark all as read" to clear the unread count.
  - Your avatar: Personal details or Log out.
- The button at the top of the menu collapses it to icons only.

#### 7.2. Home and News board

- **Home**: clock, your extension, up to 3 recent posts (pinned posts always keep a place), upcoming meetings and shortcuts. Click "See the whole news board" to open the News board.
- **News board**: newest posts first. Filter by category, keyword and From – To date. Click a photo to enlarge it, click the heart to like a post.
- Posting (needs the send notifications permission), **Post news** tab:
  1. Enter a title and text, pick a category (General, Academic, Events, Urgent).
  2. Add up to 10 photos, each with its own caption; choose a photo layout (Grid, Large on the left, Large on top, Carousel) and the photo shown on Home.
  3. Choose who receives it: the whole school, one department, one staff member, or a group of people you pick.
  4. Turn on Pin to feature the post on Home, check the Preview, then click **Post** (or `Ctrl + Enter`).
- **Manage** tab: your posts with read and like counts; pin / unpin, delete, filter by sender.

#### 7.3. Timetable and Assignments

- **Timetable**: a weekly timeline, each day split into three parts (Morning 5:00–13:00, Afternoon 13:00–21:00, Night 21:00–5:00). Use Previous week / Today / Next week to move between weeks, pick the part of the day to show, and choose "Mine" or "Everyone" to see your own or everyone's assignments ("Everyone" is shown to managers only). Users who manage the timetable click a time cell to write a subject or note, then Save.
- **Assignments**: assignments week by week, search by task, person or place; turn on "Hide empty days" for a shorter list.
- Adding an assignment (timetable managers): click **Add assignment**, pick the type (Teaching, Meeting, Other), enter the task, date, start and end time, place, choose one or more people, then Save. The website warns when it overlaps another assignment of the same person. The people assigned get a notification on the bell. Faculty heads can only assign staff in their own faculty.

#### 7.4. Calling

The softphone runs inside the browser. When the browser asks to use the microphone, choose Allow. The connection status is in Settings > Calls.

- **Dialer**: type the number on the keyboard or the on-screen keypad, then click **Call**. While you type, the website suggests contacts and recent numbers. The **Recent** tab lists outgoing, incoming and missed calls (click to call back); the **Contacts** tab lets you find a person and call.
- Calling outside numbers is for switchboard operators only; turn on "Add the 9 prefix for outside numbers" if the PBX needs 9 to dial out. Other staff ask an operator to call outside for them.
- You can also click the call button next to a name on the Staff directory or Call history page.
- During a call: mute / unmute, **Hold**, **Transfer call** (pick a block, a department, then a person who is online), **Record call** (click again to stop and save to Voicemail), **Minimize** the call screen to keep using other pages, **End call**.
- Incoming call: a bar appears on every page, click **Answer** or **Decline**. If you do not answer, the caller goes to your voicemail.
- When a call fails, the website shows the reason (busy, not online, microphone not allowed...).

#### 7.5. Call history, Call statistics, Voicemail

- **Call history**: your calls (users allowed to see the whole school see every call). Filter by From – To date, result (Answered, Missed, Failed), department and keyword; click "Clear filters" to reset. Click **Export CSV** to download exactly the calls shown, as a file Excel can open.
- **Call statistics**: pick a date range to see total calls, answer rate, talk time, internal / outgoing / incoming calls; charts by day and by hour (switch between Bars, Line, Pie), and "Show as a table" for exact numbers.
- **Voicemail**: the **Incoming voicemail** tab holds messages people left when you did not answer (filter Not heard / Heard); the **My recordings** tab holds the calls you recorded. Each item has Play, Download and Delete. Only you can listen to them.

#### 7.6. Messages

- Pick a person or group in the left list; filter Unread / Groups / Direct or search by name.
- Type and press Enter to send. The buttons next to the input send emoji, photos, files (up to 20 MB, drag and drop also works) and voice messages; the 👍 button sends a quick like.
- Hover a message to react, or open "More" to **Forward**, **Pin message** (up to 3 messages), **Unsend** (your own messages) or **Remove for me**.
- The conversation menu: Mark as read, Mute, Delete chat (only on your side), and the photos / files / audio sent in it.
- **New group**: give it a name and pick members. Users with the permission also have **New department group** (adds every staff member of the department).
- Group leaders open **Manage group** to rename, change the group photo, add / remove members, make someone else leader, block one person from sending, turn on "Only leaders can send" or delete the group. Other members can Leave group.

#### 7.7. Support

- **Sending a request**: open Support, click **New request** (or pick a common task), choose the request type, fill in the content using the suggested lines, set the priority, attach files if needed (up to 5 files at a time, 20 MB each), then **Send request**. The "How it is handled" panel shows who approves the request and which unit handles it.
- Follow it in the **My requests** tab. Open a request to see its status, history and talk with the handler. When the status is "Needs more info", reply inside the request. A request that is not finished yet can be cancelled with Cancel request.
- **Live support**: click the "Message support" button (on every page) for a quick question; support staff reply in that chat window.
- **Handlers** (the assigned unit, approvers): the **To handle** tab lists requests waiting for you. Inside a request, the **Actions** panel has Take request, Start work, Ask for more info, Send for approval, Move to another team, assign a handler, change priority, Complete or Reject; approvers have Approve / Decline.
- **Support staff**: the **Support chats** tab to answer live support chats, mark them Complete / Reopen, and "Create request" on behalf of the person chatting to send it to the right unit.
- **Administrators**: the **Settings** tab to add groups and add / edit request types (handling unit, approver, default priority, suggested content, common, hide types no longer used).

#### 7.8. Meetings

- **New meeting > Start an instant meeting** opens a room right away; or type a room code / link in the box next to it to join.
- **Schedule**: enter the title, date, start time, duration, description, pick participants and who may enter (Anyone with an account and the link, or Private meeting: only invited people and the departments you choose). Invited people get a notification on the bell.
- Meetings are listed by day and week. Each one has Open room, Copy meeting link and Delete meeting (host).
- Before entering, a screen lets you check the microphone and camera; click **Join now**. Inside the room use the usual Jitsi controls; **Add people** invites other staff, **Leave the meeting** exits.
- **Guest links**: create a link for people outside the school (no account needed), with a lifetime of 5 minutes to 5 hours and a note. The link is shown only once, so copy it and send it straight away; you can Revoke it at any time. Guests open the link, enter their name and join.

#### 7.9. Staff directory and Departments

- **Staff directory**: search and filter by department, position and status; click the call button to call that person's extension.
- Users who manage staff: **Add staff** (full name, position, department, extension, phone number), edit, delete. Faculty heads only manage staff in their own faculty. A staff member who has an account must have the account deleted before the record can be deleted.
- **Departments**: list by block, staff count and code. **Add department** needs a name, a block and a 3-digit code (a code cannot be changed once set). A department can only be deleted when it has no staff; the Switchboard department cannot be deleted.

#### 7.10. Accounts and roles (administrators)

- **Accounts** tab: counts of active and locked accounts and staff without an account; filter by role and status.
- **Create account**: pick a staff member without an account (or click a name under "Staff without an account"), set the username, password (or "Generate a random password"), role, and permissions by role or custom for this account. The extension number is assigned automatically.
- Each account has: Edit role & permissions, **Reset password** (tick "Require a password change at next sign-in" and send the temporary password through a safe channel), Lock / Unlock account, Delete account. You cannot lock, delete or change the permissions of the account you are signed in with.
- **Roles & permissions** tab: edit each role's description; in the **Permission matrix** tick permissions for each role, then **Save changes** (or Undo, Restore defaults). Administrators always have every permission.

#### 7.11. Settings

- **Account**: change your avatar (drag and zoom to frame it, then Save picture), edit your phone number and birth date, change your password. Full name and position are updated by whoever manages staff.
- **Appearance & language**: light / dark, Tiếng Việt / English.
- **Calls**: call volume, ring volume, softphone connection status (Connected / Not connected).
- **Notifications**: turn the sound and pop-up for new notifications on or off.
- **System settings** (administrators): site logo; background image, side image, headline and intro lines of the sign-in page; footer (school name, parent organization, campuses, social networks, phone, email, website).

---

## Tiếng Việt

Hệ thống tổng đài nội bộ cho trường học, gồm trang web chạy trên trình duyệt, máy chủ API và tổng đài FreePBX. Nhân viên đăng nhập web để gọi điện bằng softphone WebRTC, xem lịch sử cuộc gọi và hộp thư thoại, nhắn tin, họp trực tuyến, xem thời khóa biểu và bảng phân công, gửi yêu cầu hỗ trợ và đọc bảng tin. Quản trị viên quản lý tài khoản, vai trò, khoa / phòng ban và cấu hình hệ thống.

Đây là sản phẩm đồ án, không phải hệ thống vận hành thực tế.

Cách dùng từng chức năng trên web xem ở [17. Hướng dẫn sử dụng web](#17-hướng-dẫn-sử-dụng-web).

---

### 1. Chức năng

| Trang | Đường dẫn | Mô tả |
|---|---|---|
| Đăng nhập | `/` | Tài khoản lưu trong database, mật khẩu băm bcrypt. Mỗi tài khoản một phiên đăng nhập. Nhập sai nhiều lần thì bị chặn tạm thời theo IP + tài khoản và theo IP |
| Đổi mật khẩu | `/change-password` | Đổi mật khẩu của mình; bắt buộc khi quản trị viên đặt lại mật khẩu kèm yêu cầu đổi |
| Trang chủ | `/home` | Đồng hồ, bảng tin và tin nhắn chưa đọc, cuộc họp sắp tới, lối tắt |
| Bảng tin | `/news` | Bài đăng kèm nhiều ảnh, lượt thích, lượt đọc; tab "Quản lý" để đăng bài cho mọi người hoặc cho khoa / phòng ban được chọn (`notifications.send`) |
| Thời khóa biểu | `/schedule` | Dòng thời gian chia ba buổi 8 giờ (Sáng 5:00–13:00, Trưa 13:00–21:00, Tối 21:00–5:00), hiện cả phân công của mình hoặc của mọi người |
| Bảng phân công | `/assignments` | Phân công theo ngày giờ cho một hoặc nhiều nhân viên, xem theo tuần; người được giao nhận thông báo trên chuông |
| Tổng đài | `/dialer` | Bàn phím quay số, danh bạ, cuộc gọi gần đây; gọi máy nhánh hoặc số ngoài (chỉ Tổng đài viên gọi ra ngoài) |
| Danh sách cuộc gọi | `/calls` | Lịch sử cuộc gọi (CDR) do API lấy từ FreePBX, kèm cuộc gọi thất bại; xuất CSV chia ba phần: Thông tin (báo cáo, đơn vị lấy từ tên trường ở phần chân trang trong Cài đặt, thời điểm xuất, người xuất, khoảng ngày và bộ lọc đang chọn), Tổng hợp (tổng số cuộc gọi và số cuộc theo từng kết quả) và Chi tiết cuộc gọi |
| Hộp thư thoại | `/voicemail` | Lời nhắn người gọi để lại trên FreePBX và bản ghi âm cuộc gọi tự ghi trên web |
| Thống kê cuộc gọi | `/call-stats` | Biểu đồ theo ngày, theo giờ, theo kết quả cuộc gọi (`calls.view_all`) |
| Nhắn tin | `/chat` | Chat 1-1 và nhóm, gửi ảnh, tệp, tin nhắn thoại, thả cảm xúc, ghim, chuyển tiếp, thu hồi; nhóm theo phòng ban |
| Hỗ trợ | `/support` | Yêu cầu hỗ trợ theo loại, tự chuyển tới vai trò tiếp nhận, có phê duyệt, lịch sử xử lý và tệp đính kèm; hộp thư hỗ trợ trực tuyến (`/support/inbox`) và cấu hình danh mục (`/support/settings`) |
| Hội nghị | `/conference` | Phòng họp Jitsi: họp ngay hoặc lên lịch, phòng kín, link khách |
| Danh sách nhân sự | `/staff` | Danh bạ nhân viên theo khoa / phòng ban và chức vụ |
| Khoa / Phòng ban | `/departments` | Danh sách khoa, phòng ban kèm mã 3 chữ số |
| Tài khoản và phân quyền | `/accounts` | Tạo, khóa, xóa tài khoản, đặt lại mật khẩu, ma trận phân quyền theo vai trò, mô tả vai trò |
| Cài đặt | `/settings` | Thông tin cá nhân, giao diện và ngôn ngữ, âm lượng và trạng thái softphone, thông báo, logo, ảnh và khẩu hiệu trang đăng nhập, chân trang (quản trị hệ thống) |
| Khách vào họp | `/guest/:key` | Vào phòng họp bằng link khách, không cần tài khoản |

Gọi điện:

- Softphone WebRTC chạy trên trình duyệt (SIP.js), đăng ký máy nhánh với FreePBX qua WSS. Số máy nhánh và SIP secret do máy chủ cấp khi tạo tài khoản, web tự đọc.
- Gọi nội bộ, gọi ra ngoài qua trunk của FreePBX, giữ máy, chuyển cuộc gọi, ghi âm cuộc gọi.
- Kiểm tra máy nhận đang bận trước khi gọi, báo khi máy nhận không trực tuyến, chuyển vào hộp thư thoại.
- Báo lý do khi cuộc gọi thất bại theo mã SIP.

---

### 2. Kiến trúc

```
                        Trình duyệt (React)
                  https://<du-an>.pages.dev
                  |             |                |
  Dữ liệu, đăng nhập, realtime  | Gọi điện (WSS) | Họp video
                  v             v                v
   +-----------------------+  +-----------------+  +------------------+
   | Máy chủ API (Ubuntu)  |  | FreePBX         |  | Jitsi Meet       |
   | schoolapi.lan:4444    |  | Asterisk, CDR   |  | JWT do API ký    |
   | Express + MariaDB     |  | :8089/ws        |  |                  |
   +-----------------------+  +-----------------+  +------------------+
              |  GraphQL API: máy nhánh, lịch sử cuộc gọi ^
              +-------------------------------------------+
```

- Frontend: build tĩnh trên Cloudflare Pages, tự build lại mỗi khi đẩy code lên nhánh `main`.
- Máy chủ API: máy ảo Ubuntu chạy API Express, kênh WebSocket và MariaDB.
- FreePBX: gọi điện (SIP/WebRTC), hàng đợi tổng đài viên, hộp thư thoại, CDR. API tạo / xóa máy nhánh và đọc CDR qua GraphQL API của FreePBX, lọc theo quyền `calls.view_all` / `calls.view_own`.
- Jitsi: họp video; API ký token cho người được vào phòng.
- Truy cập từ xa: các máy trong nhóm dùng Tailscale; API có thể mở ra Internet bằng Tailscale Funnel.

---

### 3. Công nghệ

| Thành phần | Công nghệ |
|---|---|
| Giao diện | React 19, React Router 7, Vite 8, lucide-react, Recharts |
| Gọi điện | SIP.js 0.21 (WebRTC), FreePBX 17 / Asterisk |
| API | Node.js 20, Express 4, ws, jsonwebtoken, bcryptjs, mysql2 |
| Cơ sở dữ liệu | MariaDB (database `schoolpbx`) |
| Họp video | Jitsi Meet, xác thực bằng token |
| Triển khai | Cloudflare Pages, systemd, Tailscale / Tailscale Funnel |
| Chất lượng mã | oxlint, Prettier (`.prettierrc.json`) |

---

### 4. Cấu trúc thư mục

```
school-softswitch-pbx/
  frontend/                   Ứng dụng React (Vite)
    public/                   favicon, theme-init.js (đặt giao diện sáng / tối trước khi tải trang)
    src/
      api/                    client.js gọi API kèm token; realtime.js là kênh WebSocket
      assets/                 Logo, ảnh trang đăng nhập
      components/common/      Thành phần dùng chung: avatar, chỉnh ảnh, nút gọi, toast...
      components/layout/      Khung trang: menu, thanh trên cùng, màn hình cuộc gọi, chuông thông báo, chat hỗ trợ
      context/                Ngữ cảnh dùng chung: giao diện / ngôn ngữ, softphone, cuộc họp đang mở
      data/                   Dữ liệu mặc định: vai trò, quyền, phòng ban
      hooks/                  React hook: softphone, ảnh, số chưa đọc, trạng thái trực tuyến...
      i18n/                   Từ điển tiếng Việt / tiếng Anh
      pages/                  Mỗi trang một thư mục, file <Tên>Page.jsx và CSS đi kèm
      routes/                 Khai báo đường dẫn các trang
      services/               Lớp dữ liệu: tài khoản, cuộc gọi, chat, hỗ trợ, thông báo...
      styles/                 CSS dùng chung; mobile.css cho màn hình tới 768px
      utils/                  Hàm tiện ích
    vite.config.js            Cấu hình build, header bảo mật cho Cloudflare Pages
    jsconfig.json             Alias import: @/ trỏ tới frontend/src
  server/                     API Express chạy trên máy chủ Ubuntu
    src/
      index.js                Khởi động API và kênh WebSocket
      config/                 Kết nối database, vai trò, quyền, chức vụ mặc định
      middleware/             Kiểm tra đăng nhập, giới hạn tốc độ
      routes/                 Các API
      services/               Nghiệp vụ: FreePBX, Jitsi, tệp chat, hỗ trợ, phiên, realtime, mã hóa secret...
      scripts/                Script chạy tay: seed, kiểm tra / dọn / đồng bộ FreePBX
      utils/                  Hàm tiện ích
    sql/schema.sql            Tạo database, các bảng và các khối nâng cấp
    freepbx/                  Script và unit systemd cài trên máy FreePBX
    .env.example              Mẫu cấu hình API
  certs/                      Chứng chỉ tự ký của freepbx.local và schoolapi.lan
  .prettierrc.json            Quy ước định dạng mã
  package.json                Lệnh chạy nhanh cho frontend (setup, dev, lint, build)
```

Quy ước mã nguồn: định dạng bằng Prettier theo `.prettierrc.json` (nháy đơn, 120 ký tự mỗi dòng); mỗi hàm có một dòng ghi chú tên hàm ngay phía trên, không ghi chú mô tả trong thân hàm; CSS chỉ giữ tiêu đề mục `/* ===== Tên mục ===== */`.

---

### 5. Dữ liệu

Toàn bộ dữ liệu lưu trong database `schoolpbx`, mọi máy dùng chung:

| Bảng | Nội dung |
|---|---|
| `roles`, `permissions`, `role_permissions` | Vai trò (kèm mô tả do quản trị viên viết), danh sách quyền, quyền mặc định của vai trò |
| `accounts`, `account_permissions` | Tài khoản, mật khẩu băm, trạng thái khóa, số SIP, mã định danh `uid`, mã phiên `session_id`; quyền riêng của tài khoản |
| `staff`, `departments` | Danh bạ nhân sự; khoa / phòng ban và mã 3 chữ số |
| `chat_messages`, `chat_reads`, `chat_hidden`, `chat_mutes`, `chat_files` | Tin nhắn, tin đã đọc, tin đã xóa ở phía mình, đoạn chat tắt thông báo, tệp gửi trong chat |
| `chat_groups`, `chat_group_members` | Nhóm chat tự tạo hoặc theo phòng ban, thành viên và trưởng nhóm |
| `notifications`, `notification_reads`, `notification_likes`, `notification_photos`, `notification_images` | Bảng tin, lượt đọc, lượt thích, ảnh của bài (`notification_images` là bảng ảnh bìa trước đây, giữ để chuyển dữ liệu) |
| `conference_rooms`, `conference_guest_links` | Phòng họp, link khách (chỉ lưu SHA-256 của khóa) |
| `schedule_events`, `assignments` | Thời khóa biểu và bảng phân công |
| `failed_calls` | Cuộc gọi thất bại trước khi vào FreePBX |
| `voicemails` | Lời nhắn thoại từ FreePBX và bản ghi âm cuộc gọi của từng tài khoản |
| `support_threads` | Trạng thái các đoạn chat hỗ trợ trực tuyến |
| `support_request_groups`, `support_request_types` | Danh mục yêu cầu hỗ trợ: nhóm, loại, vai trò tiếp nhận, người phê duyệt, mức ưu tiên, gợi ý nội dung |
| `support_requests`, `support_request_events`, `support_request_files` | Yêu cầu hỗ trợ, lịch sử xử lý, tệp đính kèm |
| `support_escalations` | Yêu cầu "chuyển quản trị" trước đây (đã chuyển sang yêu cầu hỗ trợ) |
| `user_prefs` | Cài đặt riêng: thông báo, bàn phím, SIP (secret mã hóa AES-256-GCM), số vừa gọi, giao diện, ngôn ngữ, mốc đã xem |
| `profile_photos`, `site_assets`, `site_info`, `site_visits` | Ảnh đại diện, logo và ảnh trang đăng nhập, khẩu hiệu / chân trang / thông số hộp thư, lượt truy cập |
| `audit_log` | Nhật ký kiểm tra (đăng nhập, tài khoản, phân quyền, xóa dữ liệu...), tự xóa sau 180 ngày |

- Mã định danh tài khoản (`accounts.uid`): tin nhắn, nhóm, phòng họp, thông báo, hỗ trợ, ảnh đại diện gắn theo mã này. Tài khoản tạo từ 02/12/2026 có mã `~` + mã số tài khoản; tài khoản có trước giữ tên đăng nhập lúc nâng cấp. Tài khoản mới trùng tên với tài khoản đã xóa không thấy dữ liệu của người cũ.
- Mỗi tài khoản một phiên: đăng nhập ở máy khác trong lúc phiên hiện tại còn hoạt động (còn kết nối realtime hoặc báo trực tuyến trong 90 giây) thì bị từ chối `409 already_signed_in`. Đăng xuất hoặc admin đặt lại mật khẩu giải phóng phiên ngay. Token của phiên đã bị thay thế trả `401 session_replaced`.
- Tin nhắn và các thay đổi được đẩy tức thì qua WebSocket (`wss://schoolapi.lan:4444/api/ws`); mất kết nối thì web tự tải lại định kỳ. Trình duyệt chỉ giữ token, trạng thái thu gọn menu và bộ nhớ đệm.
- Dữ liệu lấy từ FreePBX: lịch sử cuộc gọi (CDR), lời nhắn thoại (script trên FreePBX đẩy sang API).

---

### 6. Phân quyền

Vai trò: `admin` (Quản trị viên), `board` (Ban giám hiệu), `manager` (Trưởng khoa), `support` (Nhân viên hỗ trợ), `it` (Nhân viên IT), `academic` (Nhân viên phòng đào tạo), `operator` (Tổng đài viên), `lecturer` (Giảng viên), `employee` (Nhân viên: kế toán, thủ thư, y tá, nhân viên chung).

| Quyền | Nhóm | Mô tả |
|---|---|---|
| `calls.view_own` | Cuộc gọi | Xem lịch sử cuộc gọi của mình |
| `calls.view_all` | Cuộc gọi | Xem lịch sử và thống kê cuộc gọi toàn trường |
| `calls.click_to_call` | Cuộc gọi | Dùng trang Tổng đài để gọi |
| `chat.use` | Liên lạc | Nhắn tin |
| `chat.department_group` | Liên lạc | Tạo nhóm chat theo phòng ban (admin: mọi phòng ban, người khác: phòng ban của mình) |
| `conference.join` | Liên lạc | Tham gia hội nghị, họp ngay |
| `conference.create` | Liên lạc | Lên lịch hội nghị |
| `support.reply` | Liên lạc | Trả lời hỗ trợ trực tuyến; gắn với vai trò, chỉ `admin` và `support` có |
| `staff.view` | Nhân sự | Xem danh sách nhân sự, khoa / phòng ban |
| `staff.manage` | Nhân sự | Quản lý nhân sự, khoa / phòng ban, đổi ảnh đại diện người khác |
| `schedule.manage` | Nhân sự | Quản lý thời khóa biểu và bảng phân công |
| `notifications.send` | Thông báo | Đăng bài lên bảng tin |
| `accounts.manage` | Hệ thống | Quản lý tài khoản |
| `system.settings` | Hệ thống | Logo, ảnh và khẩu hiệu trang đăng nhập, chân trang |

- Vai trò `admin` luôn có mọi quyền; sửa ma trận phân quyền và mô tả vai trò chỉ admin làm được.
- Mỗi tài khoản dùng quyền của vai trò, hoặc được cấp quyền riêng.
- Trưởng khoa chỉ dùng `staff.manage` và `schedule.manage` trong khoa của mình: thêm, sửa, xóa nhân viên của khoa, chỉ phân công cho nhân viên trong khoa. Trưởng khoa không thêm, sửa, xóa khoa và không sửa ô thời khóa biểu dùng chung.
- Vai trò của tài khoản phải hợp với phòng ban của nhân viên; mỗi khoa chỉ một Trưởng khoa.
- Menu ẩn các trang không có quyền; máy chủ API kiểm tra quyền ở mọi yêu cầu, khóa tài khoản hoặc đổi quyền có hiệu lực ngay.

---

### 7. Chạy frontend và triển khai web

```bash
npm run setup     # cài thư viện frontend (chạy lại mỗi khi package.json thay đổi)
npm run dev       # chạy thử tại http://localhost:5173
npm run lint      # kiểm tra mã
npm run build     # build ra frontend/dist
```

Biến môi trường khi build (đặt trong `frontend/.env.local` khi chạy trên máy, hoặc trong Settings > Variables and Secrets của Cloudflare Pages):

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `VITE_API_URL` | `https://schoolapi.lan:4444/api` | Địa chỉ API, ví dụ địa chỉ Tailscale Funnel `https://<may-chu>.<tailnet>.ts.net/api` |
| `VITE_FREEPBX_HOST` | `freepbx.local` | Tên máy FreePBX (không có `wss://` và cổng) |
| `VITE_JITSI_DOMAIN` | `server-jitsi.duckdns.org` | Tên miền máy Jitsi |

- Cloudflare Pages tự build lại khi đẩy code lên nhánh `main`; nhánh khác tạo trang thử nghiệm tại `https://<ten-nhanh>.<du-an>.pages.dev`.
- Địa chỉ trang web phải có trong biến `CORS_ORIGIN` của máy chủ API.
- Web cập nhật khi đẩy lên GitHub, còn API **không** tự cập nhật: phải chép code lên máy chủ (mục 8.4).

---

### 8. Máy chủ API

#### 8.1. Cài đặt trên Ubuntu 22.04

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs mariadb-server
sudo mkdir -p /opt/school-pbx-api && sudo chown $USER:$USER /opt/school-pbx-api
```

Chép code từ Windows (PowerShell, trong thư mục dự án):

```powershell
scp -r server/src server/sql server/package.json server/package-lock.json server/.env.example <user>@<ip-may-ao>:/opt/school-pbx-api/
```

```bash
cd /opt/school-pbx-api
npm install --omit=dev

sudo mysql < sql/schema.sql
sudo mysql -e "CREATE USER 'schoolpbx'@'localhost' IDENTIFIED BY '<mat-khau-db>'; GRANT ALL PRIVILEGES ON schoolpbx.* TO 'schoolpbx'@'localhost'; FLUSH PRIVILEGES;"

sudo mkdir -p /etc/school-api
sudo openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
  -subj "/CN=schoolapi.lan" -addext "subjectAltName=DNS:schoolapi.lan" \
  -keyout /etc/school-api/schoolapi.key -out /etc/school-api/schoolapi.crt
sudo chown $USER:$USER /etc/school-api/schoolapi.key && chmod 600 /etc/school-api/schoolapi.key

cp .env.example .env && nano .env
npm run seed
npm start
```

- Nếu bật ufw: `sudo ufw allow 22/tcp && sudo ufw allow 4444/tcp`.
- Kiểm tra: `curl -k https://localhost:4444/api/health` trả `{"ok":true}`; log khởi động có dòng `Kênh WebSocket chạy tại wss://0.0.0.0:4444/api/ws`.

#### 8.2. Cấu hình `.env`

| Biến | Ý nghĩa |
|---|---|
| `PORT` | Cổng API (mặc định 4444) |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Kết nối MariaDB |
| `JWT_SECRET` | Khóa ký token đăng nhập, tạo bằng `openssl rand -hex 32` (ít nhất 32 ký tự) |
| `JWT_EXPIRES_IN`, `JWT_REMEMBER_EXPIRES_IN` | Thời hạn phiên thường và khi chọn "Ghi nhớ tôi" (không nên quá 7 ngày) |
| `SIP_SECRET_KEY` | Khóa AES-256-GCM mã hóa SIP secret trong database, `openssl rand -hex 32`. Bắt buộc. Lần khởi động đầu API tự mã hóa secret đang lưu dạng rõ. Giữ khóa cố định; lỡ đổi / mất khóa thì chạy `npm run sync-freepbx-secrets` |
| `CORS_ORIGIN` | Các trang web được gọi API, cách nhau bằng dấu phẩy |
| `SSL_CERT`, `SSL_KEY` | Chứng chỉ HTTPS của `schoolapi.lan`; bỏ trống thì chạy http |
| `ADMIN_PASSWORD` | Mật khẩu tài khoản `admin` khi chạy `npm run seed` lần đầu (ít nhất 8 ký tự) |
| `CHAT_FILES_DIR`, `CHAT_FILE_MAX_MB` | Thư mục lưu tệp gửi trong Nhắn tin (mặc định `uploads/chat` cạnh `src`) và dung lượng tối đa mỗi tệp (mặc định 20 MB) |
| `ENABLE_LEGACY_IMPORT` | Đặt `1` chỉ khi cần nhập dữ liệu cũ qua `/api/legacy` |
| `FREEPBX_API_URL`, `FREEPBX_CLIENT_ID`, `FREEPBX_CLIENT_SECRET` | GraphQL API của FreePBX, bắt buộc `https`; bỏ trống thì API chỉ cấp số, không đụng tới FreePBX |
| `PBX_VOICEMAIL_TOKEN` | Chuỗi bí mật để FreePBX đẩy lời nhắn thoại sang API; bỏ trống thì không nhận |
| `VOICEMAIL_TIMEZONE` | Múi giờ đặt tên file lời nhắn (mặc định `Asia/Ho_Chi_Minh`) |
| `JITSI_APP_ID`, `JITSI_APP_SECRET`, `JITSI_DOMAIN` | Ký token Jitsi; bỏ trống thì không ký (Jitsi phải để mở) |

#### 8.3. Tự chạy bằng systemd

```bash
sudo tee /etc/systemd/system/school-pbx-api.service > /dev/null <<EOF
[Unit]
Description=School PBX API
After=network.target mariadb.service

[Service]
User=$USER
WorkingDirectory=/opt/school-pbx-api
ExecStart=/usr/bin/node src/index.js
Restart=always

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload && sudo systemctl enable --now school-pbx-api
```

Xem log: `journalctl -u school-pbx-api -n 50 --no-pager`. Danh sách kết nối WebSocket nằm trong bộ nhớ, nên API chỉ chạy một tiến trình.

#### 8.4. Cập nhật code máy chủ

1. Trên máy chủ API: `rm -rf ~/school-pbx-src` (thư mục cũ còn thì `scp` chép lồng vào `~/school-pbx-src/src` và code cũ vẫn chạy).
2. Trên Windows, trong thư mục dự án: `scp -r server\src <user>@schoolapi.lan:~/school-pbx-src`
   Khi `package.json` hoặc `sql/schema.sql` đổi thì chép thêm: `scp server\package.json server\package-lock.json <user>@schoolapi.lan:/opt/school-pbx-api/` và `scp -r server\sql <user>@schoolapi.lan:/opt/school-pbx-api/`
3. Trên máy chủ API:

```bash
sudo cp -r ~/school-pbx-src/. /opt/school-pbx-api/src/
cd /opt/school-pbx-api
npm install --omit=dev                 # khi package.json đổi
sudo mysql < sql/schema.sql            # khi schema.sql đổi: chỉ thêm bảng / cột, không mất dữ liệu
sudo systemctl restart school-pbx-api
grep -c "<chuỗi mới trong code>" /opt/school-pbx-api/src/<file>   # kiểm tra code mới đã nằm trong /opt
rm -rf ~/school-pbx-src
```

- Khi khởi động, API tự thêm vai trò còn thiếu, cột `uid`, `session_id`, mô tả vai trò và đổi tên phòng ban mặc định cũ, nên không bắt buộc chạy lại `schema.sql` cho các thay đổi đó.
- `npm run seed` chỉ nạp dữ liệu khi bảng trống, chạy lại không khôi phục tài khoản hay danh bạ đã xóa.
- API đứng sau Tailscale Funnel / reverse proxy trên cùng máy: IP thật lấy từ `X-Forwarded-For` (chỉ tin khi request đến từ localhost).
- Sao lưu: `mysqldump` không chứa tệp chat, nhớ sao lưu thêm thư mục `uploads`.

#### 8.5. Script chạy tay

| Lệnh | Việc làm |
|---|---|
| `npm run seed` | Nạp vai trò, quyền, tài khoản `admin` khi database còn trống |
| `npm run check-freepbx` | Chỉ đọc: liệt kê máy nhánh, so các trường GraphQL app dùng, kiểm tra đọc được SIP secret |
| `npm run sync-freepbx-secrets` | Đọc lại SIP secret từ FreePBX cho mọi tài khoản / khoa có máy nhánh, ghi vào database |
| `npm run prune-freepbx` | Liệt kê máy nhánh sẽ xóa; thêm `-- --yes` mới xóa. Xóa mọi máy nhánh trừ `100`, `299`, `969`, chỉ dùng khi làm lại từ đầu |

---

### 9. Tích hợp FreePBX

#### 9.1. Máy nhánh do app quản lý

- Mỗi khoa / phòng ban có mã 3 chữ số, chỉ để định danh; API không tạo máy nhánh 3 số trên FreePBX.
- Tạo tài khoản: API cấp số trống đầu tiên từ `<mã khoa>001` tới `<mã khoa>999` (khoa `001` cấp `001001`, `001002`...), tạo máy nhánh PJSIP trên FreePBX, lưu secret do FreePBX sinh vào cài đặt SIP của tài khoản rồi Apply Config.
- Khóa tài khoản: API đổi SIP secret máy nhánh riêng (thử `updateExtension`, không được thì xóa và tạo lại đúng số) để softphone đã chép secret cũ không đăng ký lại được.
- Xóa tài khoản: API xóa hẳn máy nhánh riêng (4 số trở lên, không ai khác dùng) rồi mới xóa tài khoản; FreePBX lỗi thì trả `502 freepbx_error` và chưa xóa gì.
- Máy nhánh có sẵn (`100`, `299`, `969`) không bao giờ bị sửa hay xóa. Phòng ban Tổng đài (`reception`, mã `100`) không xóa được.
- Tạo ứng dụng API trên FreePBX: Connectivity > API > Applications > Add Application > Machine-to-Machine, scope `gql`, chép Client ID / Secret vào `.env`. Tên miền trong `FREEPBX_API_URL` phải khớp chứng chỉ HTTPS của FreePBX (Admin > Certificate Management).

#### 9.2. Bật WebRTC cho máy nhánh

GraphQL API không bật được WebRTC. Cài trên máy FreePBX:

```bash
sudo install -m 755 enable-webrtc.sh /usr/local/sbin/school-pbx-webrtc
sudo install -m 755 queue-members.sh /usr/local/sbin/school-pbx-queue
sudo install -m 644 school-pbx-webrtc.path school-pbx-webrtc.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now school-pbx-webrtc.path
```

Mỗi khi FreePBX ghi lại `pjsip.endpoint.conf`, script thêm `webrtc=yes` và `send_connected_line=yes` cho mọi máy nhánh (trừ `100`, `299`, `969`) vào khối `;; BEGIN/END school-pbx webrtc` của `/etc/asterisk/pjsip.endpoint_custom_post.conf`, reload PJSIP và kiểm tra lại tới khi mọi máy có `media_encryption` là `dtls` (tối đa 5 lần). Mục `[x](+)` thêm tay mà máy `x` không còn sẽ được chuyển thành chú thích. Nhật ký: `journalctl -t school-pbx-webrtc`.

#### 9.3. Hàng đợi tổng đài viên và gọi ra ngoài

Cuộc gọi từ ngoài vào chia cho các tổng đài viên (máy `100XXX`) đang online qua Queue; chỉ tổng đài viên được gọi ra ngoài. Làm tay trên FreePBX:

1. Admin > System Recordings: bản ghi "Tất cả tổng đài viên đang bận, vui lòng gọi lại sau"; Applications > Announcements: phát bản ghi đó rồi Hangup.
2. Applications > Queues > Add Queue, ví dụ số `400`: Static Agents để trống (script `school-pbx-queue` tự đưa mọi máy `100XXX` vào hàng đợi qua `/etc/asterisk/queues_post_custom.conf`), Ring Strategy `leastrecent` hoặc `rrmemory`, Skip Busy Agents `Yes + (ringinuse=no)`, Join Empty `Ultra Strict`, Leave When Empty `Strict`, Music on Hold `Ring Only`, Agent Timeout 15 giây, Retry 2, Wrap-Up-Time 5 giây, Max Wait Time 30 giây, Fail Over Destination là Announcement ở bước 1.
3. Connectivity > Inbound Routes: route số của trường đi tới Queues > 400.
4. Connectivity > Outbound Routes: mỗi Dial Pattern điền CallerID `100XXX`; giữ một route riêng không lọc CallerID cho số khẩn cấp (`113`, `114`, `115`).
5. Submit, Apply Config. Nhật ký hàng đợi: `journalctl -t school-pbx-queue`.

Web chỉ cho vai trò Tổng đài viên gọi số ngoài (8 chữ số trở lên hoặc bắt đầu bằng `+`); chặn thật nằm ở bước 4. Lịch sử cuộc gọi qua hàng đợi ghi người nhận là máy tổng đài viên đã nghe (theo `dstchannel` của CDR).

---

### 10. Hộp thư thoại

Gọi máy nhánh mà không ai nghe (hết giờ đổ chuông, máy không trực tuyến, máy bận): Asterisk phát lời chào, im lặng 3 giây, bíp rồi ghi lời nhắn tối đa 60 giây. Script trên FreePBX đẩy lời nhắn sang `POST /api/pbx/voicemails`, API lưu vào hộp thư của tài khoản có số máy đó và báo realtime; đẩy xong lời nhắn bị xóa khỏi FreePBX.

1. API: đặt `PBX_VOICEMAIL_TOKEN` và `VOICEMAIL_TIMEZONE` trong `.env`, khởi động lại.
2. FreePBX: Admin > System Recordings thu bản `loi-nhan-thoai`; Settings > Voicemail Admin: `maxmessage` = 60, `maxsilence` = 0, `format` có `wav`, `externnotify` = `/usr/local/sbin/school-pbx-voicemail-push`; tắt câu hướng dẫn mặc định của voicemail; Ring Time đặt ở từng máy nhánh hoặc `RINGTIMER`.
3. Cài script (cần `curl` ≥ 7.87 và `sox`):

```bash
sudo install -m 755 voicemail-push.sh /usr/local/sbin/school-pbx-voicemail-push
sudo install -m 755 voicemail-greeting.sh /usr/local/sbin/school-pbx-voicemail-greeting
sudo install -d -m 750 -g asterisk /etc/school-pbx
sudo install -m 640 -g asterisk voicemail.env.example /etc/school-pbx/voicemail.env
sudo nano /etc/school-pbx/voicemail.env
sudo install -m 644 school-pbx-voicemail.service school-pbx-voicemail.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now school-pbx-voicemail.timer
```

4. Tín hiệu hộp thư nhấc máy cho web:

```bash
sudo install -m 644 -o asterisk -g asterisk school-pbx-voicemail-signal.conf /etc/asterisk/
echo '#include school-pbx-voicemail-signal.conf' | sudo tee -a /etc/asterisk/extensions_custom.conf
sudo fwconsole reload
sudo asterisk -rx "dialplan show s-NOANSWER@macro-vm"
```

| Biến trong `voicemail.env` | Ý nghĩa |
|---|---|
| `API_URL` | Địa chỉ API mà máy FreePBX tới được, không có `/` ở cuối |
| `PBX_VOICEMAIL_TOKEN` | Giống hệt biến cùng tên trong `.env` của API |
| `GREETING_RECORDING` | Tên bản thu lời chào chung trong System Recordings |
| `OFFLINE_RECORDING` | Lời chào riêng khi máy không trực tuyến (chép vào lời chào `busy`); để trống thì dùng lời chào chung |
| `GREETING_SILENCE` | Số giây im lặng sau lời chào, trước tiếng bíp |

- Mỗi phút timer đặt lời chào cho mọi hộp thư (giữ nguyên hộp thư người dùng tự thu bằng `*97`), báo thông số hộp thư sang `PUT /api/pbx/voicemails/settings`, rồi đẩy lời nhắn.
- Dialplan `school-pbx-voicemail-signal.conf` đổi Connected Line thành tên `Voicemail` ngay trước khi hộp thư nhấc máy, web thấy tên này thì chuyển sang màn hình "đang ghi lời nhắn".
- Nhật ký: `journalctl -t school-pbx-voicemail -n 50`.

---

### 11. Phòng họp Jitsi

- Token (`POST /api/conferences/:id/jitsi-token`, hạn 4 giờ): phòng thường cho chủ phòng, admin, người được mời và người có link / mã phòng; phòng kín chỉ cho chủ phòng, admin, người được mời và nhân viên các khoa được chọn.
- Link khách: chủ phòng / admin tạo ở trang phòng họp, hạn 5 phút – 5 giờ, thu hồi được; link dạng `<web>/guest/<khóa>`, chỉ hiện một lần. Khách vào qua `GET /api/guest/:key`, `POST /api/guest/join` (30 lần / 10 phút mỗi IP).
- Máy Jitsi: cài `jitsi-meet-tokens` với cùng app ID / secret, trong `/etc/prosody/conf.avail/<ten-mien>.cfg.lua` đặt `authentication = "token"`, `app_id`, `app_secret`, `allow_empty_token = false`, rồi khởi động lại `prosody`, `jicofo`, `jitsi-videobridge2`. Cập nhật API và web trước, bật token trên Jitsi sau.

---

### 12. Nhắn tin tức thì và tệp đính kèm

- WebSocket `wss://schoolapi.lan:4444/api/ws`, cùng cổng và chứng chỉ với API, chỉ nhận kết nối từ các trang trong `CORS_ORIGIN`. Tin đầu tiên là `{"type":"auth","token":"..."}`, server trả `{"type":"ready"}`; token sai hoặc quá 10 giây không xác thực thì đóng với mã `4401`. Server kiểm tra lại token và quyền mỗi 30 giây; trình duyệt gửi `ping` mỗi 25 giây và tự nối lại (1 giây, gấp đôi mỗi lần, tối đa 30 giây).
- Sự kiện chính: `chat:message`, `chat:groups`, `chat:read`, `chat:mute`, `support:message`, `departments:changed`, `staff:changed`, `assignments:changed`, `schedule:changed`, `session:replaced`.
- Tệp chat: `POST /api/chat/files?convId=&name=&kind=image|audio|file`, thân là nội dung tệp. Server tự nhận dạng loại thật (ảnh PNG / JPEG / WEBP / GIF, âm thanh webm / ogg / mp4 / mp3 / wav), từ chối tệp chạy được và trang web (`415`). Tải về qua `GET /api/chat/files/:id`, chỉ người xem được tin chứa tệp. Mỗi 6 giờ server dọn tệp không còn tin nào trỏ tới.

---

### 13. Danh sách API

Mọi đường dẫn bắt đầu bằng `/api`. "Đăng nhập" là chỉ cần token hợp lệ.

| Method | Đường dẫn | Quyền |
|---|---|---|
| GET | `/health` | Công khai |
| POST | `/auth/login` | Công khai; sai 10 lần trên cùng IP + tài khoản trong 30 phút, hoặc 30 lần từ một IP trong 15 phút, thì trả `429` kèm `retryAfter` |
| GET | `/auth/me` | Đăng nhập |
| POST | `/auth/logout`, `/auth/change-password` | Đăng nhập |
| GET, POST | `/accounts` | `accounts.manage` |
| GET | `/accounts/sip-preview` | `accounts.manage` (số SIP sẽ cấp) |
| PATCH, DELETE | `/accounts/:id` | `accounts.manage` |
| POST | `/accounts/:id/reset-password` | `accounts.manage` (gỡ luôn chặn đăng nhập) |
| GET | `/roles/permissions`, `/roles/descriptions` | `accounts.manage` |
| PUT | `/roles/permissions`, `/roles/:id/description` | admin |
| POST | `/roles/permissions/reset` | admin |
| GET | `/staff` | `staff.view`; SĐT, ngày sinh, số SIP chỉ trả cho chính chủ hoặc người quản lý |
| POST | `/staff`, `/staff/import` | `staff.manage` (Trưởng khoa: chỉ khoa mình) |
| PATCH | `/staff/:id` | `staff.manage`, hoặc chính chủ |
| DELETE | `/staff/:id` | `staff.manage` |
| GET | `/departments` | Đăng nhập |
| POST, PATCH, DELETE | `/departments[/:id]` | `staff.manage`, không phải Trưởng khoa |
| GET, POST | `/chat/messages` | `chat.use` |
| POST | `/chat/messages/:id/recall`, `/pin`, `/react`, `/hide`, `/forward` | `chat.use` |
| POST | `/chat/conversations/hide` | `chat.use` |
| POST | `/chat/files` | `chat.use` |
| GET | `/chat/files/:id`, `/chat/changes` | `chat.use` |
| GET, PUT | `/chat/reads` | `chat.use` |
| PUT | `/chat/mutes` | `chat.use` |
| GET, POST | `/chat/groups` | `chat.use` (nhóm theo phòng ban cần `chat.department_group`) |
| PATCH, DELETE | `/chat/groups/:id` | Trưởng nhóm |
| POST | `/chat/groups/:id/members` | Trưởng nhóm |
| PATCH, DELETE | `/chat/groups/:id/members/:username` | Trưởng nhóm, hoặc chính mình để rời nhóm |
| GET | `/support/status` | `chat.use` |
| GET | `/support/threads`, `/support/messages` | `support.reply` |
| PUT | `/support/threads/status` | `support.reply` |
| POST | `/support/messages` | `support.reply` |
| GET | `/support-requests/catalog` | Đăng nhập |
| POST, PUT | `/support-requests/catalog/groups[/:groupId]`, `/support-requests/catalog/types[/:typeId]` | admin |
| GET, POST | `/support-requests` | Đăng nhập (chỉ thấy yêu cầu mình được xem) |
| GET | `/support-requests/:id`, `/support-requests/files/:fileId` | Người xem được yêu cầu |
| POST | `/support-requests/:id/comments`, `/actions`, `/files` | Người xem được yêu cầu, thao tác theo vai trò |
| GET | `/notifications` | Đăng nhập (bài gửi tới mình) |
| GET | `/notifications/sent` | `notifications.send` |
| POST | `/notifications` | `notifications.send` |
| GET | `/notifications/:id/image`, `/notifications/:id/photos/:position` | Người nhận bài |
| PATCH, DELETE | `/notifications/:id` | `notifications.send` (người gửi hoặc admin) |
| PUT | `/notifications/:id/like` | Đăng nhập |
| POST | `/notifications/read` | Đăng nhập |
| GET | `/conferences` | Đăng nhập |
| GET | `/conferences/code/:code` | `conference.join` |
| POST | `/conferences` | `conference.create` (họp ngay: `conference.join`) |
| POST | `/conferences/:id/participants`, `/end`, `/reopen` | Người được vào phòng |
| POST | `/conferences/:id/jitsi-token` | `conference.join` |
| GET, POST, DELETE | `/conferences/:id/guest-links[/:linkId]` | Chủ phòng hoặc admin |
| DELETE | `/conferences/:id` | Chủ phòng hoặc admin |
| GET | `/guest/:key` | Công khai (giới hạn theo IP) |
| POST | `/guest/join` | Công khai (giới hạn theo IP) |
| GET | `/schedule`, `/assignments` | Đăng nhập |
| PUT | `/schedule/:slot` | `schedule.manage`, không phải Trưởng khoa |
| POST, PATCH, DELETE | `/assignments[/:id]` | `schedule.manage` (Trưởng khoa: chỉ người trong khoa mình) |
| GET | `/calls/cdr?from=&to=&search=&type=&department=&limit=` | `calls.view_own` / `calls.view_all` |
| GET, POST | `/calls/failed` | Đăng nhập |
| GET | `/prefs` | Đăng nhập |
| PUT | `/prefs/:key` | Đăng nhập |
| POST | `/prefs/conferenceSeen/add` | Đăng nhập |
| GET | `/presence` | Đăng nhập |
| GET | `/photos`, `/photos/:extension` | Đăng nhập |
| PUT, DELETE | `/photos/:extension` | Chính chủ hoặc `staff.manage` |
| GET | `/site/logo`, `/site/login`, `/site/login/:slot/image`, `/site/login-text`, `/site/footer` | Công khai |
| PUT, DELETE | `/site/logo`, `/site/login/:slot` | `system.settings` |
| PUT | `/site/login-text`, `/site/footer` | `system.settings` |
| GET | `/site/stats` | Đăng nhập |
| POST | `/site/visits` | Đăng nhập |
| GET | `/voicemails?kind=message\|recording`, `/voicemails/unread`, `/voicemails/settings` | Đăng nhập (hộp thư của mình) |
| GET | `/voicemails/:id/audio` | Chủ bản ghi |
| POST | `/voicemails` | Đăng nhập (tải lên bản ghi âm cuộc gọi) |
| DELETE | `/voicemails/:id` | Chủ bản ghi |
| PUT | `/pbx/voicemails/settings` | Máy FreePBX (`Authorization: Bearer <PBX_VOICEMAIL_TOKEN>`) |
| POST | `/pbx/voicemails` | Máy FreePBX (`Authorization: Bearer <PBX_VOICEMAIL_TOKEN>`) |
| GET | `/audit?before=&limit=&action=` | admin |
| POST | `/legacy/import` | `system.settings`, chỉ khi `ENABLE_LEGACY_IMPORT=1` |

---

### 14. Tài khoản mặc định

Sau khi chạy `npm run seed` trên máy chủ API mới cài, database có tài khoản `admin` (vai trò admin), mật khẩu là giá trị `ADMIN_PASSWORD` trong `.env`. Các tài khoản khác tạo ở trang Tài khoản và phân quyền; khi đã cấu hình FreePBX, tài khoản mới được cấp sẵn số máy nhánh và SIP secret.

---

### 15. Cấu hình máy dùng web trong nhóm

1. Cài Tailscale và tham gia mạng của nhóm.
2. Thêm vào `C:\Windows\System32\drivers\etc\hosts`:
   ```
   <IP FreePBX>        freepbx.local
   <IP máy chủ API>    schoolapi.lan
   ```
3. Tin cậy hai chứng chỉ (PowerShell quyền Administrator, trong thư mục dự án):
   ```powershell
   Import-Certificate -FilePath .\certs\cert.crt -CertStoreLocation Cert:\LocalMachine\Root
   Import-Certificate -FilePath .\certs\schoolapi.crt -CertStoreLocation Cert:\LocalMachine\Root
   ```
4. Tắt hẳn trình duyệt rồi mở lại; khi trình duyệt hỏi quyền truy cập mạng cục bộ, chọn Cho phép.
5. Đăng nhập web: softphone tự đăng ký máy nhánh, trạng thái xem ở Cài đặt > Cuộc gọi.

Người ngoài nhóm mở được web khi API bật Tailscale Funnel, dùng được các chức năng dữ liệu nhưng không gọi điện được (softphone cần tới được FreePBX).

---

### 16. Xử lý sự cố thường gặp

| Hiện tượng | Nguyên nhân thường gặp |
|---|---|
| "Không kết nối được máy chủ" khi đăng nhập | API tắt, file hosts thiếu `schoolapi.lan`, chưa tin cậy `schoolapi.crt`, hoặc `VITE_API_URL` trên Cloudflare chưa đúng |
| Đăng nhập báo tài khoản đang dùng trên máy khác | Phiên cũ còn hoạt động; đăng xuất ở máy kia, chờ khoảng 90 giây, hoặc admin đặt lại mật khẩu |
| Softphone báo lỗi 1006 | `freepbx.local` trỏ sai IP hoặc chưa tin cậy `cert.crt` |
| Đăng ký máy nhánh lỗi 401/403 | Sai SIP secret (chạy `npm run sync-freepbx-secrets`) hoặc máy nhánh chưa bật WebRTC |
| Gọi đi lỗi 488 Not Acceptable Here | Máy nhánh chưa nhận WebRTC: xem `journalctl -t school-pbx-webrtc` |
| Gọi ra ngoài lỗi 404 | Outbound Route không khớp số đã quay hoặc CallerID không phải tổng đài viên |
| Gọi ra ngoài lỗi 503/480 | Trunk của FreePBX không hoạt động |
| Sửa code server mà web không đổi | API chưa được chép lên máy chủ: làm lại mục 8.4 và kiểm tra bằng `grep` |
| API ghi "Access denied for user 'schoolpbx'" | `DB_PASSWORD` trong `.env` không khớp mật khẩu user MySQL |
| API dừng với "SIP_SECRET_KEY không khớp" | Đổi hoặc mất khóa: đặt lại khóa đúng, hoặc xóa secret đã mã hóa rồi chạy `npm run sync-freepbx-secrets` |

---

### 17. Hướng dẫn sử dụng web

Menu bên trái chỉ hiện những trang tài khoản của bạn có quyền dùng, nên có thể bạn không thấy đủ các mục dưới đây.

#### 17.1. Đăng nhập và thao tác chung

- Đăng nhập bằng tên đăng nhập và mật khẩu quản trị viên cấp. Chọn "Ghi nhớ tôi trong 7 ngày" để không phải đăng nhập lại trên máy của mình. Quên mật khẩu thì nhờ quản trị viên đặt lại.
- Nếu đang dùng mật khẩu tạm, web chuyển sang trang Đặt mật khẩu mới. Mật khẩu mới cần ít nhất 8 ký tự, có chữ in hoa và ký tự đặc biệt, không chứa tên đăng nhập. Muốn đổi mật khẩu sau này: Cài đặt > Thông tin tài khoản > Mật khẩu.
- Mỗi tài khoản chỉ đăng nhập ở một máy tại một thời điểm. Muốn dùng máy khác, bấm Đăng xuất ở máy cũ trước.
- Thanh trên cùng có:
  - Ô **Tìm chức năng** (`Ctrl K`): gõ tên hoặc từ khóa (ví dụ "gọi", "tkb", "mật khẩu") rồi Enter để mở trang.
  - Nút đổi ngôn ngữ Tiếng Việt / English và nút giao diện sáng / tối.
  - **Chuông thông báo**: bài mới trên bảng tin, phân công mới, lời mời họp, được thêm vào nhóm chat, yêu cầu hỗ trợ cần xử lý. Bấm một thông báo để mở đúng chỗ, bấm "Đánh dấu đã đọc" để xóa số chưa đọc.
  - Ảnh đại diện: mở Thông tin cá nhân hoặc Đăng xuất.
- Nút ở đầu menu thu gọn menu thành cột biểu tượng.

#### 17.2. Trang chủ và Bảng tin

- **Trang chủ**: đồng hồ, máy nhánh của bạn, tối đa 3 tin mới (bài được ghim luôn có chỗ), cuộc họp sắp tới và lối tắt. Bấm "Xem toàn bộ bảng tin" để sang Bảng tin.
- **Bảng tin**: bài mới nhất ở trên. Lọc theo loại tin, từ khóa và Từ ngày – Đến ngày. Bấm ảnh để xem lớn, bấm hình trái tim để thích bài.
- Đăng bài (cần quyền gửi thông báo), tab **Đăng tin**:
  1. Nhập tiêu đề, nội dung, chọn chuyên mục (Thông báo chung, Đào tạo, Sự kiện, Khẩn).
  2. Thêm tối đa 10 ảnh, mỗi ảnh có dòng nội dung riêng; chọn cách xếp ảnh (Lưới, Ảnh lớn bên trái, Ảnh lớn phía trên, Trượt ngang) và ảnh hiện ở Trang chủ.
  3. Chọn người nhận: Toàn trường, một khoa / phòng ban, một nhân viên, hoặc nhóm người tự chọn.
  4. Bật Ghim nếu muốn bài nổi bật ở Trang chủ, xem lại ở khung Xem trước rồi bấm **Đăng** (hoặc `Ctrl + Enter`).
- Tab **Quản lý**: các bài đã đăng kèm lượt đọc, lượt thích; ghim / bỏ ghim, xóa bài, lọc theo người đăng.

#### 17.3. Thời khóa biểu và Bảng phân công

- **Thời khóa biểu**: lịch theo tuần, mỗi ngày chia ba buổi (Sáng 5:00–13:00, Trưa 13:00–21:00, Tối 21:00–5:00). Dùng Tuần trước / Hôm nay / Tuần sau để chuyển tuần, chọn buổi để xem, chọn "Của tôi" hoặc "Tất cả" để xem phân công của mình hay của mọi người (chỉ người quản lý thấy "Tất cả"). Người có quyền quản lý lịch bấm vào một ô giờ để ghi tên môn học / ghi chú, bấm Lưu.
- **Bảng phân công**: xem phân công theo tuần, tìm theo nội dung, người, địa điểm; bật "Ẩn ngày trống" để gọn hơn.
- Thêm phân công (người quản lý lịch): bấm **Thêm phân công**, chọn loại (Lịch dạy, Họp, Công việc khác), nhập nội dung, ngày, giờ từ – đến, địa điểm, chọn một hoặc nhiều người rồi Lưu. Web báo nếu trùng giờ với phân công khác của người đó. Người được giao nhận thông báo trên chuông. Trưởng khoa chỉ phân công được cho nhân viên trong khoa.

#### 17.4. Gọi điện

Softphone chạy ngay trong trình duyệt. Khi trình duyệt hỏi quyền dùng micro, chọn Cho phép. Trạng thái kết nối xem ở Cài đặt > Cài đặt cuộc gọi.

- **Tổng đài**: gõ số bằng bàn phím máy tính hoặc bấm phím trên màn hình, rồi bấm **Gọi**. Khi gõ, web gợi ý người trong danh bạ và số vừa gọi. Tab **Gần đây** có cuộc gọi đi, đến, nhỡ (bấm để gọi lại), tab **Danh bạ** để tìm người và gọi.
- Gọi số bên ngoài chỉ dành cho Tổng đài viên; bật "Tự thêm đầu số 9" nếu tổng đài cần quay 9 để ra ngoài. Người khác cần gọi ra ngoài thì nhờ Tổng đài viên.
- Cũng có thể bấm nút gọi cạnh tên người ở Danh sách nhân sự hoặc Danh sách cuộc gọi.
- Trong cuộc gọi: tắt / bật micro, **Giữ máy**, **Chuyển cuộc gọi** (chọn khối, khoa / phòng ban rồi người đang trực tuyến), **Ghi âm cuộc gọi** (bấm lần nữa để dừng và lưu vào Hộp thư thoại), **Thu nhỏ** màn hình cuộc gọi để vẫn dùng các trang khác, **Kết thúc cuộc gọi**.
- Có cuộc gọi đến: thanh báo hiện ở mọi trang, bấm **Trả lời** hoặc **Từ chối**. Không nghe máy thì người gọi được chuyển vào hộp thư thoại.
- Nếu gọi không được, web hiện lý do (máy bận, người nhận không trực tuyến, chưa cho phép micro...).

#### 17.5. Danh sách cuộc gọi, Thống kê, Hộp thư thoại

- **Danh sách cuộc gọi**: lịch sử cuộc gọi của bạn (người có quyền xem toàn trường thấy mọi cuộc gọi). Lọc theo Từ ngày – Đến ngày, loại (Đã trả lời, Nhỡ, Thất bại), khoa / phòng ban, từ khóa; bấm "Xóa lọc" để bỏ lọc. Bấm **Xuất CSV** để tải đúng các cuộc gọi đang hiện thành file mở được bằng Excel.
- **Thống kê cuộc gọi**: chọn khoảng ngày để xem tổng số cuộc gọi, tỉ lệ trả lời, thời gian đàm thoại, gọi nội bộ / ra ngoài / từ ngoài vào; biểu đồ theo ngày và theo giờ (đổi kiểu Cột, Đường, Tròn), bấm "Xem số liệu dạng bảng" để xem số cụ thể.
- **Hộp thư thoại**: tab **Hộp thư thoại đến** là lời nhắn người khác để lại khi bạn không nghe máy (lọc Chưa nghe / Đã nghe), tab **Hộp thư thoại của tôi** là các bản ghi âm cuộc gọi bạn đã ghi. Mỗi mục có nút Nghe, Tải về, Xóa. Chỉ chính bạn nghe được.

#### 17.6. Nhắn tin

- Chọn người hoặc nhóm ở danh sách bên trái; lọc Chưa đọc / Nhóm / Cá nhân hoặc tìm theo tên.
- Gõ tin rồi Enter để gửi. Nút bên cạnh ô nhập để gửi biểu tượng cảm xúc, ảnh, tệp (tối đa 20 MB, kéo thả vào khung chat cũng được) và ghi tin nhắn thoại; nút 👍 gửi nhanh.
- Di chuột vào một tin để thả cảm xúc, hoặc mở "Thêm" để **Chuyển tiếp**, **Ghim** (tối đa 3 tin), **Thu hồi** (với tin của mình) hay **Xóa ở phía tôi**.
- Menu của đoạn chat: Đánh dấu là đã đọc, Tắt thông báo, Xóa đoạn chat (chỉ xóa phía bạn), xem ảnh / tệp / âm thanh đã gửi.
- **Tạo nhóm**: đặt tên, chọn thành viên. Người có quyền có thêm **Tạo nhóm theo phòng ban** (tự thêm toàn bộ nhân viên của phòng ban).
- Trưởng nhóm vào **Quản lý nhóm** để đổi tên, đổi ảnh nhóm, thêm / xóa thành viên, chỉ định trưởng nhóm khác, chặn một người gửi tin, bật "Chỉ trưởng nhóm được nhắn" hoặc xóa nhóm. Thành viên thường có thể Rời nhóm.

#### 17.7. Hỗ trợ

- **Gửi yêu cầu**: vào Hỗ trợ, bấm **Tạo yêu cầu** (hoặc chọn một việc thường gặp), chọn loại yêu cầu, điền nội dung theo gợi ý sẵn, chọn mức ưu tiên, đính kèm tệp nếu cần (tối đa 5 tệp mỗi lần, mỗi tệp 20 MB) rồi **Gửi yêu cầu**. Khung "Quy trình xử lý" cho biết yêu cầu sẽ được ai duyệt và bộ phận nào xử lý.
- Theo dõi ở tab **Yêu cầu của tôi**. Mở một yêu cầu để xem trạng thái, lịch sử xử lý và trao đổi với người xử lý. Khi trạng thái là "Cần bổ sung thông tin", trả lời ngay trong yêu cầu đó. Yêu cầu chưa xong có thể Hủy.
- **Hỗ trợ trực tuyến**: bấm nút "Nhắn tin cho bộ phận hỗ trợ" (có ở mọi trang) để hỏi nhanh, nhân viên hỗ trợ trả lời ngay trong khung chat đó.
- **Người xử lý** (bộ phận được giao, người phê duyệt): tab **Cần xử lý** là các yêu cầu chờ bạn. Trong yêu cầu, khung **Xử lý** có Tiếp nhận, Bắt đầu xử lý, Yêu cầu bổ sung thông tin, Chuyển phê duyệt, Chuyển bộ phận, giao người xử lý, đổi mức ưu tiên, Hoàn thành hoặc Từ chối; người phê duyệt có Phê duyệt / Không phê duyệt.
- **Nhân viên hỗ trợ**: tab **Tin nhắn hỗ trợ** để trả lời tin chat hỗ trợ, đánh dấu Hoàn thành / Mở lại, và "Tạo yêu cầu" thay cho người đang nhắn để chuyển tới bộ phận xử lý.
- **Quản trị viên**: tab **Cấu hình** để thêm nhóm, thêm / sửa loại yêu cầu (bộ phận tiếp nhận, người phê duyệt trước, mức ưu tiên mặc định, gợi ý nội dung, thường dùng, ẩn loại không còn dùng).

#### 17.8. Hội nghị (họp trực tuyến)

- **Cuộc họp mới > Bắt đầu cuộc họp tức thì** để mở phòng ngay; hoặc nhập mã / đường liên kết phòng vào ô bên cạnh để tham gia.
- **Lên lịch họp**: nhập tiêu đề, ngày, giờ bắt đầu, thời lượng, nội dung, chọn người tham gia, chọn ai được vào phòng (Mọi tài khoản có link, hoặc Phòng kín: chỉ người được mời và các khoa / phòng ban được chọn). Người được mời nhận thông báo trên chuông.
- Danh sách cuộc họp xem theo ngày, theo tuần. Mỗi cuộc họp có nút Vào phòng, Sao chép liên kết, Xóa (người chủ trì).
- Trước khi vào phòng có màn hình thử micro, camera; bấm **Tham gia ngay**. Trong phòng dùng các nút của Jitsi như bình thường; nút **Mời thêm người** để mời nhân viên khác, **Rời cuộc họp** để thoát.
- **Link khách**: tạo link cho người ngoài trường (không cần tài khoản), đặt thời hạn 5 phút – 5 giờ và ghi chú. Link chỉ hiện một lần, chép gửi cho khách ngay; có thể Thu hồi link bất cứ lúc nào. Khách mở link, nhập tên rồi vào phòng.

#### 17.9. Nhân sự và Khoa / Phòng ban

- **Danh sách nhân sự**: tìm và lọc theo khoa / phòng ban, chức vụ, trạng thái; bấm nút gọi để gọi máy nhánh của người đó.
- Người có quyền quản lý nhân sự: **Thêm nhân viên** (họ tên, chức vụ, khoa / phòng ban, máy nhánh, số điện thoại), sửa, xóa. Trưởng khoa chỉ quản lý nhân viên trong khoa của mình. Nhân viên đang có tài khoản phải xóa tài khoản trước khi xóa hồ sơ.
- **Khoa / Phòng ban**: xem danh sách theo khối, số nhân viên, mã số. **Thêm khoa / phòng ban** cần tên, khối và mã 3 chữ số (mã đã đặt thì không đổi được). Chỉ xóa được khi không còn nhân viên; phòng Tổng đài không xóa được.

#### 17.10. Tài khoản và phân quyền (quản trị viên)

- Tab **Tài khoản**: xem số tài khoản đang hoạt động, đã khóa, nhân viên chưa có tài khoản; lọc theo vai trò, trạng thái.
- **Tạo tài khoản**: chọn nhân viên chưa có tài khoản (hoặc bấm tên ở mục "Nhân viên chưa có tài khoản"), đặt tên đăng nhập, mật khẩu (hoặc "Tạo mật khẩu ngẫu nhiên"), vai trò, quyền theo vai trò hoặc tùy chỉnh riêng. Số máy nhánh được cấp tự động.
- Mỗi tài khoản có các thao tác: Sửa vai trò & quyền, **Đặt lại mật khẩu** (nên chọn "Yêu cầu đổi mật khẩu ở lần đăng nhập tiếp theo" và gửi mật khẩu tạm qua kênh an toàn), Khóa / Mở khóa, Xóa. Không tự khóa, xóa hay đổi quyền tài khoản đang đăng nhập.
- Tab **Vai trò & quyền**: sửa mô tả từng vai trò; ở **Ma trận phân quyền** tick để cấp quyền cho vai trò, bấm **Lưu thay đổi** (hoặc Hoàn tác, Khôi phục mặc định). Quản trị viên luôn có toàn quyền.

#### 17.11. Cài đặt

- **Thông tin tài khoản**: đổi ảnh đại diện (kéo, phóng to để căn ảnh rồi Lưu ảnh), sửa số điện thoại và ngày sinh, đổi mật khẩu. Họ tên và chức vụ do người quản lý nhân sự cập nhật.
- **Giao diện & ngôn ngữ**: sáng / tối, Tiếng Việt / English.
- **Cài đặt cuộc gọi**: âm lượng cuộc gọi, âm lượng chuông, trạng thái kết nối softphone (Đã kết nối / Chưa kết nối).
- **Thông báo**: bật / tắt âm thanh và popup khi có thông báo mới.
- **Cài đặt hệ thống** (quản trị viên): logo trang; ảnh nền, ảnh bên cạnh, khẩu hiệu và các dòng giới thiệu của trang đăng nhập; chân trang (tên trường, đơn vị chủ quản, các cơ sở, mạng xã hội, điện thoại, email, website).
