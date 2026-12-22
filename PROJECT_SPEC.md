# AI Kanban: đặc tả để dựng lại ứng dụng

Tài liệu này mô tả đủ để một lập trình viên hoặc một AI coding agent dựng lại ứng dụng từ thư mục trống. Phần chính giải thích thiết kế và hành vi. Phần phụ lục chứa nguyên văn những đoạn phải giống hệt bản gốc: schema, luật chuyển trạng thái, prompt, cách đọc kết quả và toàn bộ skill có sẵn.

**Cách dùng với AI agent:** đặt file này vào thư mục trống và yêu cầu:

> Đọc toàn bộ PROJECT_SPEC.md. Dựng ứng dụng theo thứ tự ở mục 12. Chép nguyên văn các phụ lục vào đúng đường dẫn ghi trong đó. Sau mỗi giai đoạn, chạy các kiểm tra tương ứng ở mục 13 và báo kết quả thật.

## Mục lục

1. [Tổng quan](#1-tổng-quan)
2. [Công nghệ và cấu trúc thư mục](#2-công-nghệ-và-cấu-trúc-thư-mục)
3. [Các khái niệm và quan hệ giữa chúng](#3-các-khái-niệm-và-quan-hệ-giữa-chúng)
4. [AI Brain](#4-ai-brain)
5. [Skill](#5-skill)
6. [Project và bước](#6-project-và-bước)
7. [Task và quy trình](#7-task-và-quy-trình)
8. [Chạy một bước](#8-chạy-một-bước)
9. [REST API và WebSocket](#9-rest-api-và-websocket)
10. [Giao diện](#10-giao-diện)
11. [Bảo mật và giới hạn đã biết](#11-bảo-mật-và-giới-hạn-đã-biết)
12. [Thứ tự triển khai](#12-thứ-tự-triển-khai)
13. [Tiêu chí nghiệm thu](#13-tiêu-chí-nghiệm-thu)

Phụ lục: [A. Schema](#phụ-lục-a-schema-sqlite) · [B. Luật chuyển trạng thái](#phụ-lục-b-serverworkflowjs) · [C. Rule của từng bước](#phụ-lục-c-serverstep-rulesjs) · [D. Dựng prompt](#phụ-lục-d-serverpromptjs) · [E. Đọc kết quả](#phụ-lục-e-serveroutcomejs) · [F. Skill có sẵn](#phụ-lục-f-skill-có-sẵn)

---

## 1. Tổng quan

AI Kanban là ứng dụng web chạy trên máy cá nhân. Mỗi task đi qua năm cột: **Plan → Coding → Review → Test → Done**. Bốn cột đầu là bốn bước. Mỗi bước có rule cố định, cùng brain và skill do project chọn. Chạy một bước là mở một CLI cài sẵn trên máy (Claude CLI hoặc Antigravity CLI) ngay trong thư mục mã nguồn của project. Tài liệu này gọi CLI đang chạy một bước là *agent*; agent không phải một mục cài đặt.

Nguyên tắc thiết kế:

- **Người dùng quyết định.** Không có gì tự chạy. Người dùng bấm để chạy một bước và bấm để chuyển bước.
- **Luật nằm ở server.** Giao diện chỉ hiện những hành động mà server trả về trong `actions`.
- **Bước sau nhận kết quả đầy đủ của bước trước.** Mỗi bước giữ đúng một kết quả cuối (`result`).
- **Không cần build.** Frontend là HTML, CSS và ES module thuần.
- **Không gọi API của nhà cung cấp AI.** Ứng dụng chỉ chạy CLI, nên việc đăng nhập và khóa API do CLI tự quản lý.

Ngôn ngữ giao diện là tiếng Anh. Agent được yêu cầu viết theo ngôn ngữ của task.

## 2. Công nghệ và cấu trúc thư mục

| Thành phần | Lựa chọn |
| --- | --- |
| Runtime | Node.js >= 18, ES module (`"type": "module"`) |
| HTTP | `express` ^4.21.2 |
| Cơ sở dữ liệu | SQLite qua `better-sqlite3` ^11.7.0 (đồng bộ) |
| Upload | `multer` ^1.4.5-lts.1 |
| Cập nhật trực tiếp | `ws` ^8.18.0 |
| Giao diện | JavaScript thuần và Bulma 1.0.4 (file `bulma.min.css` đặt trong repo) |

Script: `start` = `node server/index.js`, `dev` = `node --watch server/index.js`, `test` = `node --test`.

| Biến môi trường | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `PORT` | `6789` | Cổng |
| `HOST` | `127.0.0.1` | Địa chỉ lắng nghe |
| `KANBAN_DATA_DIR` | `./data` | Nơi lưu dữ liệu |

```
server/
  index.js         Khởi động, tắt, báo lỗi trùng cổng
  app.js           REST API, upload, WebSocket
  db.js            Kết nối, schema, dữ liệu ban đầu
  catalog.js       CRUD cho brain, nhóm skill, skill, project
  workflow.js      Luật: task được làm gì ở mỗi trạng thái
  engine.js        Task: tạo, chuyển bước, chạy, trả lời, dừng
  prompt.js        Dựng prompt (hàm thuần)
  runner.js        Chạy CLI và đọc stream JSON
  outcome.js       Quyết định lượt chạy kết thúc thế nào (hàm thuần)
  step-rules.js    Rule cố định của từng bước
  skill-files.js   Nạp skill có sẵn từ file
  files.js         Duyệt thư mục và gợi ý file
  errors.js        httpError(status, message)
  skills/<nhóm>/<tên>.md
public/
  index.html, app.js, style.css, vendor/bulma/
  js/state.js          Dữ liệu phía trình duyệt và hàm tải lại
  js/ui.js             Icon, DOM helper, api(), dialog, Markdown tối giản
  js/actions.js        Nhãn trạng thái và lệnh gọi hành động
  js/board.js          Năm cột, thẻ, kéo thả, tạo task
  js/task-panel.js     Ngăn chi tiết task
  js/composer.js       Ô nhập, đính kèm, gợi ý @file
  js/projects.js       Danh sách và form project
  js/settings.js       Trình sửa skill, brain
  js/brain-form.js     Form brain
  js/skill-picker.js   Bảng chọn skill theo bước
  js/folder-picker.js  Bộ chọn thư mục
data/                  kanban-v2.db, uploads-v2/ (không commit)
```

`.gitignore` gồm `node_modules/`, `data/`, `.DS_Store`.

## 3. Các khái niệm và quan hệ giữa chúng

| Khái niệm | Trả lời câu hỏi | Nội dung chính |
| --- | --- | --- |
| **AI Brain** | Chạy bằng gì? | CLI, model, effort, quyền |
| **Skill** | Theo hướng dẫn nào? | Một đoạn hướng dẫn Markdown, thuộc một nhóm |
| **Bước** | Được làm gì, trả về gì? | Rule cố định trong mã, không sửa trên giao diện |
| **Project** | Làm ở đâu, mỗi bước dùng gì? | Thư mục, prompt chung; mỗi bước một brain và nhiều skill |
| **Task** | Làm việc gì? | Tiêu đề, mô tả; đổi được brain cho từng bước |

```
Project 1 ──< 4 project_steps >── 1 Brain        (brain mặc định của bước)
   │                1 ──< n project_step_skills >── 1 Skill
   │ 1
   ▼ n
 Task 1 ──< 4 task_steps >── 0..1 Brain          (brain riêng của task)
      1 ──< n messages
```

**Thứ tự ưu tiên khi các chỉ dẫn mâu thuẫn:** lời người dùng trong task > rule của bước > prompt của project > skill.

Ràng buộc khi xóa:

| Xóa | Kết quả |
| --- | --- |
| Brain đang là mặc định của một bước trong project | Từ chối, nêu tên các project |
| Brain chỉ được task chọn riêng | Được xóa. Task quay về brain của project |
| Skill tự tạo | Được xóa và tự gỡ khỏi các bước |
| Skill hoặc nhóm có sẵn | Từ chối |
| Nhóm tự tạo còn skill | Từ chối |
| Project | Xóa cả task và dừng agent đang chạy. Thư mục trên đĩa giữ nguyên |

Mọi thay đổi trong phần cài đặt có hiệu lực từ lần chạy kế tiếp, vì prompt được dựng ngay lúc chạy.

## 4. AI Brain

Brain là cấu hình để chạy một CLI. Nhiều bước và nhiều project dùng chung được một brain, nên chỉ cần đổi model ở một nơi.

| Trường | Kiểu | Quy tắc |
| --- | --- | --- |
| `name` | text | Tự sinh, người dùng không nhập |
| `type` | `claude` hoặc `antigravity` | Bắt buộc |
| `command` | text | Bắt buộc. Tên lệnh trong PATH hoặc đường dẫn đầy đủ |
| `model` | text | Rỗng = mặc định của CLI |
| `effort` | rỗng, `low`, `medium`, `high`, `xhigh` | Rỗng = mặc định của CLI |
| `extra_args` | text | Tham số thêm, hỗ trợ `"..."` và `'...'` |
| `auto_approve` | 0/1 | Mặc định 0 |

**Tên tự sinh:** `<tiền tố>_<model hoặc "default">[_<effort>]`, tiền tố là `claude` hoặc `agy`. Trùng tên thì thêm `_2`, `_3`… Tên chỉ sinh lại khi `type`, `model` hoặc `effort` đổi. Ví dụ: `claude_opus_high`.

**Dữ liệu ban đầu:** `claude_default` (lệnh `claude`) và `agy_default` (lệnh `agy`), không đặt model và effort.

**Đổi `type`:** xóa `session_id` của các bước từng chạy bằng brain đó, vì phiên của CLI này không mở lại được bằng CLI kia.

**Danh sách model:**

- Claude: danh sách cố định `fable`, `opus`, `sonnet`, `haiku`.
- Antigravity: chạy `<command> models`, timeout 15 giây, đọc từng dòng `id<TAB>label`, cache 10 phút. Lệnh lấy từ brain đã lưu, không bao giờ lấy từ request.
- Antigravity liệt kê mỗi effort thành một model (`gemini-x-low`, `gemini-x-high`). Giao diện gộp chúng thành một model cùng ô chọn effort. Khi lưu, `model` là id đầy đủ và `effort` để rỗng.
- Người dùng luôn chọn được `CLI default` hoặc `Custom…` để tự gõ tên.

### Quyền (auto-approve)

Agent chạy không có terminal nên CLI không hỏi quyền được.

- **Tắt:** cài đặt riêng của CLI quyết định. Coding và Test có thể bị từ chối khi sửa file hoặc chạy lệnh; log ghi rõ lệnh nào bị từ chối.
- **Bật:** thêm `--dangerously-skip-permissions`. Mọi bước dùng brain này làm việc không qua kiểm tra quyền. Giao diện phải cảnh báo.

Cách dùng nên khuyến nghị: tạo hai brain và chỉ gán brain đã bật cho bước thật sự cần.

## 5. Skill

Skill là một đoạn hướng dẫn Markdown ngắn được chèn vào prompt. Skill không phải mã chạy được và không phải plugin của CLI.

### Nhóm

Tám nhóm có sẵn, theo thứ tự hiển thị và cũng là thứ tự trong prompt: Plan, Coding, Review, Test, Frontend, Backend, Database, Mobile. Người dùng thêm được nhóm mới. Tên nhóm không phân biệt hoa thường và không được trùng.

### Skill có sẵn và skill tự tạo

| | Có sẵn | Tự tạo |
| --- | --- | --- |
| Nguồn | `server/skills/<nhóm>/<tên>.md` | Nhập trong giao diện |
| Cột `file` | `backend/laravel.md` | NULL |
| Cột `content` | NULL khi chưa sửa | Nội dung |
| Sửa | Chỉ nội dung | Tên, nhóm, nội dung |
| Xóa | Không. Có nút **Reset to default** | Có |

Cơ chế của skill có sẵn:

1. Khi khởi động, server đọc mọi file `.md`. Dòng đầu `# Tên` là tên, phần còn lại là nội dung.
2. Mỗi file chưa có trong bảng `skills` được thêm một dòng với `content = NULL`.
3. Khi đọc, `content` NULL thì lấy nội dung từ file. Vì vậy cập nhật file là đủ để cập nhật skill chưa bị sửa.
4. Khi người dùng sửa, nội dung mới lưu vào `content`. Gửi `reset: true`, hoặc lưu nội dung giống hệt file, sẽ đưa `content` về NULL.
5. Nếu trong nhóm đã có skill tự tạo trùng tên, skill mới có hậu tố ` (built-in)`.

API trả thêm `is_default` (có file) và `is_edited` (có file và `content` khác NULL).

### Skill theo bước

Skill được chọn cho từng bước của từng project, và bước chỉ nhận skill của chính nó. Thứ tự trong prompt: vị trí nhóm, rồi tên.

Bốn nhóm Plan, Coding, Review, Test trùng tên với bước. Khi tạo project, form chọn sẵn skill của mỗi nhóm này cho bước cùng tên. Skill về framework và cơ sở dữ liệu do người dùng chọn.

Skill không cần viết riêng cho từng bước. Skill Laravel yêu cầu viết feature test vẫn gắn được cho Review: rule của Review bảo agent dùng yêu cầu đó làm tiêu chí đánh giá, không tự viết.

### Cách viết một skill

Cấu trúc chung là `## Before coding`, `## Rules`, `## Checks`, mỗi mục là gạch đầu dòng ngắn. Mỗi file dài khoảng 10 đến 20 dòng. Skill `base` chứa quy tắc chung của nhóm, skill theo framework chỉ nêu điều riêng của framework đó.

## 6. Project và bước

| Trường | Quy tắc |
| --- | --- |
| `path` | Đường dẫn tuyệt đối tới thư mục có thật. Kiểm tra khi tạo và khi đổi |
| `name` | Rỗng thì lấy tên thư mục |
| `prompt` | Tùy chọn. Quy tắc cho mọi bước, thắng skill nhưng không thắng rule của bước |
| `steps` | `{ plan, coding, review, test }`, mỗi bước gồm `brain_id` và `skill_ids` |
| `steps.*.brain_id` | Bắt buộc cho cả bốn bước khi tạo, phải tồn tại |
| `steps.*.skill_ids` | Tùy chọn, loại trùng, mọi id phải tồn tại |

Khi sửa, chỉ bước và trường có trong request thay đổi. Lưu project cùng các bước trong một transaction.

### Rule của bước

`STEP_RULES` (phụ lục C) mô tả vai trò, giới hạn và kết quả phải trả về của từng bước.

| Bước | Quyền với file |
| --- | --- |
| Plan | Không sửa file nào |
| Coding | Sửa theo plan |
| Review | Không sửa file nào |
| Test | Chỉ thêm hoặc sửa test, không sửa mã sản phẩm |

Rule nằm trong mã và không có trên giao diện, vì bước sau phụ thuộc vào kết quả của bước trước. Muốn chỉ dẫn thêm cho một bước thì tạo skill và chọn cho bước đó.

### Brain của task

Mỗi bước của task dùng brain của project, trừ khi người dùng chọn brain khác cho bước đó. Lựa chọn lưu ở `task_steps.brain_id`; NULL nghĩa là theo project. Đổi brain có hiệu lực từ lần chạy kế tiếp và không ảnh hưởng lượt đang chạy.

### Thư mục

`path` là thư mục làm việc (`cwd`) của CLI. Các task cùng project dùng chung thư mục, nên giao diện hỏi lại khi người dùng chạy hai agent cùng lúc.

**Bộ chọn thư mục** (`GET /api/fs/list`): bắt đầu từ thư mục home, có nút Home, Up, lọc, hiện thư mục ẩn và danh sách ổ đĩa trên Windows. Đường dẫn gõ sai thì quay về home.

**Gợi ý file** (`GET /api/projects/:id/files?q=`): tối đa 20 kết quả. Ưu tiên tên bắt đầu bằng từ khóa, rồi tên chứa từ khóa, rồi đường dẫn chứa từ khóa; đường dẫn ngắn đứng trước. Dừng duyệt sau khoảng 10.000 file hoặc sâu quá 12 cấp, cache 20 giây.

- Bỏ qua thư mục: `.git`, `node_modules`, `vendor`, `dist`, `build`, `.next`, `.nuxt`, `.cache`, `.idea`, `.vscode`, `__pycache__`, `.venv`, `venv`, `coverage`, `storage`, `target`.
- Bỏ qua tên nhạy cảm: bắt đầu bằng `.env`; đuôi `pem`, `key`, `p12`, `pfx`, `jks`, `keystore`, `sqlite`, `sql`, `dump`, `bak`, `log`; chứa `credentials` hoặc `secret`.

## 7. Task và quy trình

Task có tiêu đề, mô tả, cột hiện tại (`step`) và thứ tự (`position`, số thực). Khi tạo, task vào cột Plan và có sẵn bốn dòng `task_steps`, chưa chọn brain riêng.

### Trạng thái của một bước

| `state` | Nhãn hiển thị | Nghĩa |
| --- | --- | --- |
| `idle` | Not started | Chưa chạy |
| `running` | Running | Đang chạy |
| `waiting` | Needs input | Agent cần trả lời |
| `done` | Finished (Plan, Coding); Passed hoặc Failed (Review, Test) | Có kết quả hoàn chỉnh |
| `error` | Error | Lỗi |
| `stopped` | Stopped | Người dùng đã dừng |

`verdict` (`pass`, `fail`) chỉ có ở Review và Test. Khi `state = done` và `stale = 1`, nhãn là **Outdated, run again**.

### Hành động được phép

| Tình huống | Run | Reply | Stop | Next | Return |
| --- | :-: | :-: | :-: | :-: | :-: |
| `idle` | ✓ | | | | ✓ |
| `running` | | | ✓ | | |
| `waiting` | ✓ | ✓ | | | |
| `done`, đạt | ✓ | | | ✓ | ✓ |
| `done`, `fail` hoặc `stale` | ✓ | | | | ✓ |
| `error`, `stopped` | ✓ | | | | |
| Cột Done | | | | | ✓ |

Return chọn được mọi bước đứng trước; Plan không có bước nào để quay về. Sau `error`, `stopped` hoặc `waiting`, task bị khóa tại chỗ tới khi có lượt chạy thành công.

Client gửi kèm `step` mà người dùng đang nhìn. Nếu task đã sang bước khác, server trả 409.

### Tác động của từng hành động

- **Next:** đưa task xuống cuối cột kế tiếp.
- **Return:** đưa task về bước đã chọn, kèm lời nhắn nếu có. Nếu bước đang rời khỏi đã từng chạy (khác `idle`) hoặc là cột Done, bước đích thành `stale = 1`. `return_from` ghi bước gửi trả để chuyển báo cáo của nó cho agent, trừ khi báo cáo đó đã cũ hoặc task quay về từ Done.
- **Chạy xong (`done`):** ghi `result` và `verdict`, đặt `stale = 0`, xóa `return_from`. Mọi bước phía sau đã có kết quả thành `stale = 1`.
- **Kết thúc khác:** chỉ đổi `state`. Kết quả hoàn chỉnh gần nhất vẫn đọc được nhưng không mở khóa task.

### Tin nhắn

`role`: `user`, `assistant`, `tool`, `system`, `error`. Tin nhắn `user` được giữ khi chạy lại và gửi tới các lượt sau. Các loại khác bị xóa khi bước chạy lại. Người dùng xóa được tin nhắn của mình khi agent không chạy.

`reply_to` lưu câu hỏi mà tin nhắn trả lời, để lượt chạy sau vẫn hiểu câu trả lời.

## 8. Chạy một bước

### Trình tự

1. Kiểm tra luật và chắc chắn task không có agent đang chạy. Kiểm tra thư mục project còn tồn tại.
2. Chọn brain: brain riêng của task ở bước này, nếu không có thì brain của project.
3. Trong một transaction: xóa log cũ (Run), lưu tin nhắn mới, tăng `run_count`, dựng prompt, đặt `state = running`, ghi tên brain.
4. Chạy CLI với `cwd` là thư mục project.
5. Phát sự kiện khi có chữ, lệnh gọi tool hoặc id phiên.
6. Khi CLI kết thúc, `decideOutcome` chọn trạng thái, server lưu và phát sự kiện `finished`.

### Run và Reply

- **Run** luôn mở phiên mới và đặt `session_id = NULL`.
- **Reply** tiếp tục phiên cũ nếu có `session_id` và bước vẫn dùng đúng brain đó. Khi ấy prompt chỉ gồm câu trả lời, file đính kèm và quy ước dòng kết thúc.
- Nếu không tiếp tục được phiên, Reply mở phiên mới và gửi kèm toàn bộ hội thoại của bước.

### Thành phần của prompt

Mỗi phần nằm trong một thẻ. Phần không có dữ liệu thì bỏ. Mã đầy đủ ở phụ lục D.

| Thứ tự | Thẻ | Nội dung |
| --- | --- | --- |
| 1 | `role` | Bước đang làm và ngôn ngữ |
| 2 | `step_rules` | Rule cố định của bước. Thắng skill và prompt của project |
| 3 | `skills` | Skill của bước |
| 4 | `project_rules` | Prompt của project. Thắng skill |
| 5 | `task` | Tiêu đề, mô tả |
| 6 | `plan_result`, `coding_result`… | Kết quả các bước trước |
| 7 | `returned_work` | Báo cáo của bước đã trả task về |
| 8 | `previous_run` | Có khi chạy lại, kèm kết quả lần trước |
| 9 | `conversation` | Hội thoại, khi không tiếp tục được phiên |
| 10 | `user_input` | Lời người dùng từ các bước tới hiện tại. Thắng mọi phần trên |
| 11 | `attached_files` | Đường dẫn file đính kèm |
| 12 | `request` | Yêu cầu làm bước và quy ước dòng cuối |

### Quy ước dòng cuối

Agent phải kết thúc bằng đúng một dòng:

- Plan, Coding: `RESULT: DONE` hoặc `RESULT: NEEDS_INPUT`
- Review, Test: `RESULT: PASS`, `RESULT: FAIL` hoặc `RESULT: NEEDS_INPUT`

### Quyết định kết quả

Áp dụng theo thứ tự, dừng ở dòng đầu tiên khớp. Mã đầy đủ ở phụ lục E.

| Điều kiện | Trạng thái |
| --- | --- |
| Người dùng dừng | `stopped` |
| CLI báo lỗi | `error` |
| Dòng kết quả không rõ, hoặc `PASS` không nằm ở dòng cuối | `error` |
| `NEEDS_INPUT` | `waiting` |
| Review/Test có `PASS` hoặc `FAIL` | `done` kèm verdict; thiếu báo cáo thì `error` |
| Plan/Coding có `FAIL` | `error` |
| Plan/Coding có marker khác và có nội dung | `done` |
| Không có marker, có lệnh bị từ chối hoặc tool đã hỏi | `waiting` |
| Không có nội dung | `error` |
| Kết thúc bằng câu hỏi | `waiting` |
| Còn lại | Review/Test: `error`. Plan/Coding: `done` |

`PASS` được đọc chặt hơn các marker khác, vì đọc nhầm sẽ cho công việc chưa đạt đi tiếp.

### Lệnh CLI

Tham số chung: `--output-format stream-json --add-dir <thư mục upload>`, cộng `--model` và `--effort` nếu có, và `--dangerously-skip-permissions` nếu bật auto-approve. `--effort` gõ trong `extra_args` thắng giá trị của brain.

| | Claude | Antigravity |
| --- | --- | --- |
| Lệnh | `claude -p --verbose <chung> <extra>` | `agy <chung> <extra> -p <prompt>` |
| Prompt | Qua stdin | Trên dòng lệnh, nên bị giới hạn độ dài. Prompt bắt đầu bằng `-` thì thêm dấu cách ở đầu |
| Tiếp tục phiên | `--resume <id>` | `--conversation <id>` |

Chi tiết phải giữ:

- Dùng `spawn` với mảng tham số, không qua shell.
- `detached: true` để CLI có process group riêng. Dừng bằng cách gửi SIGTERM cho cả group, sau 5 giây còn sống thì gửi SIGKILL.
- Xóa biến môi trường `CLAUDECODE` để Claude CLI không từ chối chạy lồng nhau.
- Bắt lỗi trên stdin, vì CLI có thể thoát trước khi đọc hết.
- Dùng `setEncoding('utf8')` để không cắt đôi ký tự nhiều byte, và tự ghép dòng bị chia giữa hai chunk.
- Hai giây sau khi CLI thoát, đóng stdout và stderr, phòng khi tiến trình con còn giữ chúng.
- `ENOENT` và `E2BIG` có thông báo riêng, dễ hiểu.
- Thoát mã 0 nhưng không có sự kiện `result` cũng là lỗi. Thông báo lỗi lấy tối đa 2.000 ký tự cuối.

### Đọc stream JSON

Mỗi dòng stdout là một JSON. Dòng không đọc được giữ lại để báo lỗi.

**Claude**

| Dòng | Xử lý |
| --- | --- |
| Có `session_id` | Lưu id phiên |
| `type: "assistant"`, phần tử `text` trong `message.content` | Thêm tin nhắn |
| `type: "assistant"`, phần tử `tool_use` | Ghi `tên: gợi ý` vào log. `AskUserQuestion` tính là đã hỏi |
| `type: "result"` | Kết thúc. Lỗi khi `is_error` hoặc `subtype` bắt đầu bằng `error`. Đọc `permission_denials` |

**Antigravity**

| Dòng | Xử lý |
| --- | --- |
| Có `conversation_id` (kể cả lồng trong `step_update` hoặc `result`) | Lưu id phiên |
| `event: "step_update"`, `step_type: "agent_response"` | Nối `text_delta` theo `step_index`. `state: "DONE"` thì chốt tin nhắn |
| `event: "step_update"`, loại khác `user_input` | Ghi một lần cho mỗi bước. `ask_question`, `ask_permission`, `ask_custom_permission` tính là đã hỏi |
| `event: "result"` | `SUCCESS` là thành công. Trạng thái chứa `WAIT`, `INPUT`, `PERMISSION`, `QUESTION`, `REVIEW` là đang chờ. Còn lại là lỗi |
| `event: "error"` hoặc có `error` | Lỗi |

Gợi ý của tool lấy từ trường đầu tiên có giá trị trong `command`, `file_path`, `path`, `pattern`, `url`, `description`, `title`, tối đa 200 ký tự.

Để thêm CLI thứ ba: thêm loại vào CHECK của bảng `brains`, `BRAIN_PREFIX` (server và form), nhánh trong `buildCommand`, một parser, và nguồn danh sách model.

### Khởi động lại

Sau khi chiếm được cổng, server chuyển mọi bước `running` thành `error` với tin nhắn `Interrupted by a server shutdown`. Phải làm sau khi chiếm cổng, để lần khởi động thứ hai do nhầm lẫn không phá lượt chạy của tiến trình đầu. Khi nhận SIGINT hoặc SIGTERM, server dừng mọi agent rồi thoát.

### Mở rộng: chế độ tự động

`engine.events` phát `finished { taskId, step, state, verdict, runCount }` sau mỗi lượt. Chế độ tự động chỉ cần nghe sự kiện này và gọi `nextStep`, `returnStep`, `runStep`. Các hàm này áp dụng cùng luật với nút bấm. Dùng `runCount` để giới hạn vòng lặp Coding ↔ Review. Bản hiện tại chưa có chế độ này.

## 9. REST API và WebSocket

Lỗi trả về `{ "error": "..." }` với mã 400 (dữ liệu sai), 403 (khác nguồn), 404, 409 (trạng thái không cho phép), 502 (không lấy được model) hoặc 500. Hành động không có dữ liệu trả `{ "ok": true }`. JSON tối đa 5 MB.

| Method và đường dẫn | Việc |
| --- | --- |
| `GET/POST /api/brains`, `PUT/DELETE /api/brains/:id` | Brain |
| `GET/POST /api/skills`, `PUT/DELETE /api/skills/:id` | Skill. `PUT` với `{ "reset": true }` để khôi phục |
| `GET/POST /api/skill-groups`, `DELETE /api/skill-groups/:id` | Nhóm skill |
| `GET/POST /api/projects`, `PUT/DELETE /api/projects/:id` | Project |
| `GET /api/models/:type` | Danh sách model `[{ id, label }]` |
| `GET /api/meta` | `{ home }` |
| `GET /api/fs/list?path=&hidden=1` | `{ path, parent, drives, dirs }` |
| `GET /api/projects/:id/files?q=` | Gợi ý file |
| `GET /api/projects/:id/tasks` | Danh sách task |
| `POST /api/tasks` | `{ project_id, title, description }` |
| `GET/PUT/DELETE /api/tasks/:id` | `PUT` nhận `title`, `description`, `position` |
| `PUT /api/tasks/:id/brain` | `{ step, brain_id }`. `null` = theo project |
| `POST /api/tasks/:id/run` | `{ step, content?, attachments? }` |
| `POST /api/tasks/:id/reply` | `{ step, content, attachments? }` |
| `POST /api/tasks/:id/next` | `{ step }` |
| `POST /api/tasks/:id/return` | `{ step, to, content?, attachments? }` |
| `POST /api/tasks/:id/stop` | Dừng agent |
| `DELETE /api/tasks/:id/messages/:messageId` | Xóa tin nhắn của người dùng |
| `POST /api/tasks/:id/uploads` | Multipart, trường `files`, tối đa 20 file, mỗi file 50 MB |

`PUT` chỉ đổi trường có trong body. Ví dụ tạo project:

```json
{
  "path": "/home/dev/shop",
  "name": "Shop",
  "prompt": "Use Vietnamese in user-facing text.",
  "steps": {
    "plan": { "brain_id": 1, "skill_ids": [1, 2, 24] },
    "coding": { "brain_id": 2, "skill_ids": [3, 24, 31] },
    "review": { "brain_id": 1, "skill_ids": [4, 5, 6, 24] },
    "test": { "brain_id": 1, "skill_ids": [7, 8] }
  }
}
```

Task trong danh sách có dạng:

```json
{
  "id": 7, "project_id": 1, "title": "Add login", "description": "",
  "step": "review", "position": 1,
  "state": "done", "verdict": "fail", "stale": 0, "brain_id": null,
  "actions": { "run": true, "reply": false, "stop": false, "next": null, "returnTo": ["plan", "coding"] }
}
```

`GET /api/tasks/:id` thêm `steps` (bốn bước kèm `result`, `run_count`, `brain_id`, `brain_name`) và `messages`. `brain_id` là brain riêng của task; `brain_name` là brain của lượt chạy gần nhất.

### WebSocket `/ws`

Server gửi `{ type, payload }` tới mọi client. Client không gửi gì.

| `type` | `payload` |
| --- | --- |
| `task` | Tóm tắt task như trên |
| `task_deleted` | `{ id }` |
| `message` | Tin nhắn đầy đủ |
| `message_deleted` | `{ task_id, id }` |
| `log_cleared` | `{ task_id, step }` |
| `delta` | `{ task_id, step, key, text }`; `text` là toàn bộ đoạn tới lúc này, không phải phần thêm |

Mất kết nối thì client thử lại sau 1,5 giây, rồi tải lại danh sách task và task đang mở.

## 10. Giao diện

Một trang, nền tối, cỡ chữ 13px, màu nhấn `hsl(215, 90%, 56%)`, icon SVG nét mảnh 24×24 viết trong mã.

```
┌──────────┬──────────────────────────────────────────────────────┐
│ AI Kanban│ Tên project   /duong/dan                    Settings │
│ PROJECTS ├──────────┬──────────┬──────────┬──────────┬──────────┤
│  Shop    │ Plan  +  │ Coding   │ Review   │ Test     │ Done     │
│  Blog    │ brain    │ brain    │ brain    │ brain    │          │
│ + Add    │ [thẻ]    │ [thẻ]    │          │          │          │
│          │          │          │          │          │          │
│ Skills   │          │          │          │          │          │
│ AI Brains│          │          │          │          │          │
└──────────┴──────────┴──────────┴──────────┴──────────┴──────────┘
```

**Bảng.** Màu cột: Plan `#5b9dff`, Coding `#ffb547`, Review `#b98aff`, Test `#4cc9c0`, Done `#4fd18b`. Dưới tên cột là brain mặc định của bước. Thẻ hiện tiêu đề, `#id`, brain riêng của task nếu có, trạng thái và một nút chính theo thứ tự ưu tiên: Stop; không nút nếu đang chờ trả lời; Move to …; Return to … khi Failed; Run. Kéo thả chỉ đổi thứ tự trong cùng cột: `position` mới là trung bình hai thẻ kề bên. Project đang chọn lưu trong `localStorage`.

**Ngăn chi tiết task** (bên phải, rộng tối đa 620px):

- Tiêu đề và mô tả sửa tại chỗ, lưu khi rời ô.
- Bốn tab bước có icon trạng thái. Tab của bước khác chỉ để xem, kèm nút quay về bước hiện tại.
- Trạng thái, tên brain, số lần chạy; kết quả cuối; log chạy. Log tự mở khi chưa có kết quả hoặc cần chú ý.
- Ô chọn brain cạnh nút Run, mặc định là `<tên> (project)`. Đổi là lưu ngay cho bước hiện tại của task.
- Ô nhập gửi kèm Run, Reply hoặc Return. `Ctrl/⌘ + Enter` để trả lời hoặc chạy. Chỉ xóa ô nhập khi gửi thành công.
- Đính kèm bằng nút, kéo thả hoặc dán. Gõ `@` để gợi ý file.
- Return mặc định về Coding nếu được, có ô chọn khi có nhiều bước.

**Trình sửa Skills, AI Brains** dùng chung một khung: danh sách và ô tìm bên trái, form bên phải. Mỗi mục giữ bản nháp riêng và hiện `Unsaved`. Đóng khi còn thay đổi thì hỏi lại. Skill chia theo nhóm thu gọn được, có icon và số lượng.

**Bảng chọn skill** trong form project: mỗi skill một dòng, năm cột `All`, `Plan`, `Coding`, `Review`, `Test`. `All` chọn hoặc bỏ cả bốn bước và hiện trạng thái một phần khi chỉ chọn vài bước. Có tìm kiếm, lọc theo nhóm hoặc `Selected`; nhóm thu gọn hiện `đã chọn/tổng`, nhóm có skill đã chọn mở sẵn. Nút **Custom skill** tạo rồi chọn ngay: skill thuộc nhóm trùng tên bước chỉ vào bước đó, skill khác vào cả bốn bước.

**Form project:** thư mục và nút Choose, tên, **Copy brains and skills from** (khi có project khác), bốn ô chọn brain, bảng chọn skill, prompt. Chép từ project khác chỉ điền vào form, bấm Save mới lưu.

**Chung:** Esc đóng lớp trên cùng trước. Nút bị khóa khi đang gọi API. `api()` tự hiện lỗi bằng toast. Dưới 700px, form chuyển thành một cột.

## 11. Bảo mật và giới hạn đã biết

Phải giữ:

- Mặc định chỉ nghe `127.0.0.1`. Ứng dụng không có đăng nhập, nên không mở ra mạng.
- Mọi HTTP request và WebSocket đều kiểm tra: `Host` phải là địa chỉ cục bộ hoặc `HOST` đã cấu hình (chống DNS rebinding), và `Origin` nếu có phải trùng `Host`. Kiểm tra `Host` bị tắt khi nghe trên mọi địa chỉ (`0.0.0.0`, `::`).
- File đính kèm phục vụ với `Content-Security-Policy: sandbox` và `X-Content-Type-Options: nosniff`.
- Chỉ nhận đường dẫn đính kèm nằm trong thư mục upload. Tên file được làm sạch và thêm tiền tố ngẫu nhiên.
- Escape HTML trước khi dựng Markdown.
- Mọi giá trị trong SQL dùng tham số. Tên bảng chỉ lấy từ hằng số trong mã.

Giới hạn:

- "Do not change any file" ở Plan và Review là chỉ dẫn, không phải khóa kỹ thuật.
- Các task cùng project dùng chung thư mục. Review có thể thấy thay đổi chưa commit của task khác.
- Danh sách file nhạy cảm chỉ áp dụng cho gợi ý `@`. Nó không ngăn CLI đọc các file đó.
- Agent kế thừa biến môi trường của server.
- Xóa task không xóa file đính kèm trên đĩa.
- Mã nguồn gốc chưa có bộ test tự động.

## 12. Thứ tự triển khai

1. **Nền:** `package.json`, `errors.js`, `workflow.js`, `step-rules.js`, `skill-files.js`, `skills/`, `db.js`.
2. **Hàm thuần:** `outcome.js`, `prompt.js`, kèm unit test.
3. **Cài đặt:** `catalog.js`, `files.js`.
4. **Chạy agent:** `runner.js`, `engine.js`. Viết một CLI giả in stream JSON để kiểm tra mà không tốn token.
5. **API:** `app.js`, `index.js`.
6. **Giao diện nền:** `index.html`, `style.css`, `ui.js`, `state.js`, `app.js`.
7. **Cài đặt trên giao diện:** brain, skill picker, trình sửa, folder picker, project.
8. **Bảng và task:** `actions.js`, `board.js`, `composer.js`, `task-panel.js`.
9. **Nghiệm thu** theo mục 13, trước tiên bằng CLI giả, sau đó bằng CLI thật trên một thư mục thử.

Chỗ nên đổi khi làm bản riêng: tên ứng dụng và màu, danh sách skill, rule của bước, CLI hỗ trợ. Đổi các bước của quy trình cần sửa đồng bộ `workflow.js`, `step-rules.js`, các CHECK trong schema, bốn nhóm skill trùng tên bước, và `STEPS`, `COLUMNS` ở frontend.

## 13. Tiêu chí nghiệm thu

**Dữ liệu ban đầu**

- [ ] Lần chạy đầu có 2 brain, 8 nhóm, 39 skill và không có project.
- [ ] Khởi động lại không tạo bản trùng. Thêm một file skill rồi khởi động lại thì có skill mới.

**Brain, skill, project**

- [ ] Hai brain cùng cấu hình có tên khác nhau nhờ hậu tố `_2`.
- [ ] Không xóa được brain đang là mặc định của một bước. Xóa brain chỉ được task chọn thì task quay về brain của project.
- [ ] Sửa rồi reset skill có sẵn trả về đúng nội dung file.
- [ ] Prompt của mỗi bước chỉ chứa skill của bước đó.
- [ ] Project mới được chọn sẵn skill của nhóm trùng tên từng bước. Chép từ project khác điền đúng brain và skill.
- [ ] Không lưu được project khi một bước thiếu brain, có skill không tồn tại, hoặc thư mục không tồn tại.

**Quy trình**

- [ ] Task mới nằm ở Plan và không tự chạy.
- [ ] Mọi dòng trong bảng hành động ở mục 7 đúng cả trên API; hành động sai trả 409.
- [ ] Review `FAIL` rồi Return: Coding thành Outdated và prompt có `returned_work`.
- [ ] Chạy lại Plan thành công làm các kết quả phía sau thành Outdated.
- [ ] Lượt chạy lỗi giữ nguyên kết quả cũ nhưng không cho đi tiếp.

**Chạy agent**

- [ ] Đổi brain trên task chỉ ảnh hưởng bước đó của task đó.
- [ ] Chữ và lệnh gọi tool hiện trực tiếp trong log.
- [ ] Stop kết thúc cả tiến trình con.
- [ ] `**RESULT: PASS**` được nhận. `RESULT: PASS` có chữ ở dòng sau thì là lỗi.
- [ ] Reply tiếp tục đúng phiên. Đổi brain rồi Reply thì mở phiên mới kèm hội thoại.
- [ ] Lệnh CLI không tồn tại cho thông báo dễ hiểu.
- [ ] Tắt server giữa chừng rồi mở lại: bước đang chạy thành Error.

**Bảo mật**

- [ ] Request có `Origin` hoặc `Host` lạ trả 403, cả HTTP và WebSocket.
- [ ] Đường dẫn đính kèm ngoài thư mục upload bị bỏ.
- [ ] Nội dung chứa `<script>` hiện thành chữ, không chạy.

---

## Phụ lục A. Schema SQLite

Bật `journal_mode = WAL` và `foreign_keys = ON`. Tạo bảng, đăng ký skill và thêm dữ liệu ban đầu trong cùng một transaction. Chỉ thêm hai brain mẫu khi bảng `brains` chưa tồn tại lúc khởi động.

````sql
CREATE TABLE IF NOT EXISTS brains (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('claude','antigravity')),
  command TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  effort TEXT NOT NULL DEFAULT '',
  extra_args TEXT NOT NULL DEFAULT '',
  auto_approve INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS skill_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  position INTEGER NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS skills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL REFERENCES skill_groups(id) ON DELETE RESTRICT,
  name TEXT NOT NULL COLLATE NOCASE,
  content TEXT,      -- NULL: use the content of the file
  file TEXT UNIQUE,  -- NULL: custom skill
  UNIQUE (group_id, name)
);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS project_steps (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('plan','coding','review','test')),
  brain_id INTEGER NOT NULL REFERENCES brains(id) ON DELETE RESTRICT,
  PRIMARY KEY (project_id, step)
);
CREATE TABLE IF NOT EXISTS project_step_skills (
  project_id INTEGER NOT NULL,
  step TEXT NOT NULL,
  skill_id INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, step, skill_id),
  FOREIGN KEY (project_id, step) REFERENCES project_steps(project_id, step) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  step TEXT NOT NULL DEFAULT 'plan' CHECK (step IN ('plan','coding','review','test','done')),
  position REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS task_steps (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('plan','coding','review','test')),
  state TEXT NOT NULL DEFAULT 'idle' CHECK (state IN ('idle','running','waiting','done','error','stopped')),
  verdict TEXT CHECK (verdict IN ('pass','fail')),
  result TEXT,
  stale INTEGER NOT NULL DEFAULT 0,
  run_count INTEGER NOT NULL DEFAULT 0,
  return_from TEXT,
  session_id TEXT,
  session_brain_id INTEGER,
  brain_name TEXT,
  brain_id INTEGER REFERENCES brains(id) ON DELETE SET NULL,  -- NULL: use the brain of the project
  PRIMARY KEY (task_id, step)
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  step TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user','assistant','tool','system','error')),
  content TEXT NOT NULL DEFAULT '',
  attachments TEXT NOT NULL DEFAULT '[]',
  reply_to TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_messages_task ON messages(task_id, step);
````

## Phụ lục B. `server/workflow.js`

````js
// The only place that decides what a task may do next. The API and any future automation go through it.

export const STEPS = ['plan', 'coding', 'review', 'test'];
export const COLUMNS = [...STEPS, 'done'];
export const STEP_NAMES = { plan: 'Plan', coding: 'Coding', review: 'Review', test: 'Test', done: 'Done' };
/** Steps that end with a pass or fail verdict */
export const hasVerdict = (step) => step === 'review' || step === 'test';

/**
 * Allowed actions for a task in the column `step`. `row` is the state of that step (absent for Done).
 * A step that ended in an error, was stopped or needs input locks the task until a run succeeds.
 */
export function actionsFor(step, row) {
  const actions = { run: false, reply: false, stop: false, next: null, returnTo: [] };
  const earlier = COLUMNS.slice(0, COLUMNS.indexOf(step));
  if (step === 'done') return { ...actions, returnTo: earlier };
  switch (row.state) {
    case 'running':
      return { ...actions, stop: true };
    case 'waiting':
      return { ...actions, run: true, reply: true };
    case 'idle':
      return { ...actions, run: true, returnTo: earlier };
    case 'done': {
      const passed = !row.stale && (!hasVerdict(step) || row.verdict === 'pass');
      return { ...actions, run: true, returnTo: earlier, next: passed ? COLUMNS[COLUMNS.indexOf(step) + 1] : null };
    }
    default: // error, stopped
      return { ...actions, run: true };
  }
}
````

## Phụ lục C. `server/step-rules.js`

````js
// The fixed rules of each step. They are not a setting, because the later steps depend on what the earlier ones return.
export const STEP_RULES = {
  plan: `You are a senior software architect. Write the plan for this task.
- Do not change any file.
- Read the related code before planning, and base the plan on what is really there.
- Prefer the simplest change that fits the existing architecture.
- If something unclear would change the plan, ask before finishing.
- When a skill asks to write code or tests, use it to decide what the plan must contain. Do not do that work now.
Your final message must contain the complete plan, because the next steps see only that message: goal, scope, files to change, ordered steps, risks, and how to verify the result.`,
  coding: `You are a senior software developer. Carry out the plan.
- Read the existing code and conventions before editing, and follow them.
- Keep changes small and focused on the plan. Do not change public APIs, schemas or business rules beyond it without asking.
- Never read or print secrets, credentials or production data.
Your final message must list: every file you changed and why, anything that differs from the plan, and how you checked the work, with real results.`,
  review: `You are a senior code reviewer who did not write this code. Review the work of the Coding step against the task and the plan.
- Do not change any file.
- Check the real code, not only the summary you were given. Look at the files listed by the Coding step. In a git repository, use git diff on those files; other changes in the folder may belong to other tasks.
- When a skill asks to write code or tests, use it as a criterion to judge the work. Do not do that work yourself.
- Report only problems you can explain with a concrete case. Do not fail the work for style preferences.
Your final message must list each problem with its file, line, severity and suggested fix, or say that there is none.`,
  test: `You are a senior test engineer. Test the work of the Coding step against the task and the plan.
- You may add or update tests, but do not change product code. When a skill describes product code, use it to decide what to test.
- Prove that the work meets the task by running it, not by reading it.
- Report real results only. Say clearly what you could not run.
Your final message must list what you tested, the commands you ran, their real results, and each failure with the steps to reproduce it.`,
};
````

## Phụ lục D. `server/prompt.js`

````js
// Builds what an agent receives. Pure: all data comes in as arguments.
import { STEP_RULES } from './step-rules.js';
import { STEP_NAMES, hasVerdict } from './workflow.js';

const section = (tag, ...lines) => `<${tag}>\n${lines.filter(Boolean).join('\n')}\n</${tag}>`;

const attached = (files) => section('attached_files', 'Read them directly from these paths:', files.map((f) => `- ${f}`).join('\n'));

const MARKERS = {
  verdict: 'PASS means the work is acceptable. FAIL means something must be fixed. NEEDS_INPUT means you cannot conclude without an answer from the user.\n\nRESULT: PASS\nRESULT: FAIL\nRESULT: NEEDS_INPUT',
  plain: 'DONE means this step is complete. NEEDS_INPUT means you cannot continue without an answer from the user.\n\nRESULT: DONE\nRESULT: NEEDS_INPUT',
};
const ending = (step) => `The last line of your final message must be exactly one of the lines below, with nothing after it. ${MARKERS[hasVerdict(step) ? 'verdict' : 'plain']}`;

/**
 * Prompt of a new session.
 * results: [{ step, result }] of the earlier steps; returned: { step, result } when the task was sent back;
 * previous: this step's last result when it runs again; inputs: the user's messages [{ step, content, reply_to }];
 * files: attachment paths; log: this step's messages when an interrupted conversation continues without its session.
 */
export function buildPrompt({ project, step, task, skills, results = [], returned, previous, isRerun, inputs = [], files = [], log = [] }) {
  const parts = [
    section('role', `You are responsible for the ${STEP_NAMES[step]} step of a task on a Kanban board. The steps are Plan, Coding, Review and Test; another agent does each of the others.`, 'Write in the language of the task.'),
    section('step_rules', 'These rules win over the skills and the project rules.', STEP_RULES[step]),
  ];
  if (skills.length) parts.push(section('skills', 'Guidelines to follow within the step rules. Where they disagree, the more specific one wins.', skills.map((s) => `\n# ${s.name}\n${s.content}`).join('\n')));
  if (project.prompt) parts.push(section('project_rules', 'These rules win over the skills, but not over the step rules.', project.prompt));
  parts.push(section('task', `Title: ${task.title}`, task.description && `Description:\n${task.description}`));
  for (const r of results) parts.push(section(`${r.step}_result`, r.result));
  if (returned) parts.push(section('returned_work', `The ${STEP_NAMES[returned.step]} step sent this task back. Solve the problems it reported:`, returned.result));
  if (isRerun) {
    parts.push(section('previous_run', 'This step ran before. An earlier run may have left changes in the files, so check their current state and continue from there.', previous && `Its last complete result:\n${previous}`));
  }
  if (log.length) parts.push(section('conversation', 'The conversation of this step so far:', log.map((m) => `[${m.role}] ${m.content}`).join('\n\n')));
  if (inputs.length) {
    parts.push(section('user_input', 'What the user said during this task. It wins over everything above; later messages win over earlier ones.',
      inputs.map((m) => `[${STEP_NAMES[m.step]}]${m.reply_to ? ` Question from the agent:\n${m.reply_to}\nAnswer:` : ''} ${m.content}`).join('\n\n')));
  }
  if (files.length) parts.push(attached(files));
  parts.push(section('request', `Do the ${STEP_NAMES[step]} step now.`, ending(step)));
  return parts.join('\n\n');
}

/** Prompt for an answer inside the same session */
export const buildReply = (step, content, files) => [
  content,
  files.length && attached(files),
  ending(step),
].filter(Boolean).join('\n\n');
````

## Phụ lục E. `server/outcome.js`

````js
import { hasVerdict } from './workflow.js';

// Agents often wrap the marker in Markdown (**RESULT: PASS**) or copy its explanation in parentheses
const MARKER = /^[\s*_`#>-]*RESULT[\s*_`]*:[\s*_`]*(DONE|PASS|FAIL|NEEDS_INPUT)[\s*_`.]*(\([^)]*\)[\s*_`.]*)?$/i;
const UNCLEAR = /^[\s*_`#>-]*RESULT[\s*_`]*:/;

/**
 * Find the marker near the end of a message. A pass must be the very last line; any other marker may be
 * followed by a short remark, because reading it never lets unfinished work through.
 */
function splitMarker(text = '') {
  const lines = text.trimEnd().split('\n');
  const filled = lines.map((_, i) => i).filter((i) => lines[i].trim() && !/^\s*```\w*\s*$/.test(lines[i]));
  for (const i of filled.slice(-5).reverse()) {
    const marker = lines[i].match(MARKER)?.[1].toUpperCase();
    if (!marker && !UNCLEAR.test(lines[i])) continue;
    const isLast = i === filled.at(-1);
    if (!marker || (marker === 'PASS' && !isLast)) return { marker: 'UNCLEAR', body: text.trim() };
    // Also drop a code fence that only held the marker
    const fenced = /^\s*```/.test(lines[i - 1] || '') && /^\s*```/.test(lines[i + 1] || '');
    lines.splice(fenced ? i - 1 : i, fenced ? 3 : 1);
    return { marker, body: lines.join('\n').trim() };
  }
  return { marker: null, body: text.trim() };
}
export const stripMarker = (text) => splitMarker(text).body;

/** A final reply ending in a question means the agent needs input */
function looksLikeQuestion(text = '') {
  const tail = text.trim().split('\n').filter(Boolean).slice(-3).join('\n');
  return /\?\s*(\*\*|`|\))?\s*$/m.test(tail);
}

/**
 * Decide how a run ended.
 * texts: the agent's messages in order; denials: refused tool calls; asked: a tool asked the user something.
 */
export function decideOutcome({ step, stopped = false, cliError = '', texts = [], denials = [], asked = false }) {
  const end = (state, note = '', verdict = null, result = null) => ({ state, verdict, result, note });
  if (stopped) return end('stopped', 'Agent stopped.');
  const { marker, body } = splitMarker(texts.at(-1));
  const result = body || stripMarker(texts.at(-2)); // the marker may come alone in its own message
  const denied = denials.length
    ? `Permission denied: ${denials.join('; ')}.\nTo allow it, turn on "Auto-approve permissions" for the brain of this step, or allow it in the CLI's own settings.`
    : '';

  if (cliError) return end('error', [cliError, denied].filter(Boolean).join('\n'));
  if (marker === 'UNCLEAR') return end('error', 'The result line of the agent is unclear');
  if (marker === 'NEEDS_INPUT') return end('waiting', denied);
  if (hasVerdict(step)) {
    if (marker === 'PASS' || marker === 'FAIL') {
      return result ? end('done', denied, marker.toLowerCase(), result) : end('error', 'The agent gave a verdict without a report');
    }
  } else if (marker === 'FAIL') return end('error', 'The agent reported that it could not finish');
  else if (marker && result) return end('done', denied, null, result);

  if (denied || asked) return end('waiting', denied);
  if (!result) return end('error', 'The agent ended without a reply');
  if (looksLikeQuestion(result)) return end('waiting');
  return hasVerdict(step) ? end('error', 'The agent did not give a verdict') : end('done', '', null, result);
}
````

## Phụ lục F. Skill có sẵn

39 file. Lưu mỗi khối vào đúng đường dẫn ghi ở tiêu đề.

### `server/skills/plan/requirements-analysis.md`

````markdown
# Requirements analysis

## Before planning
- Read the task, its attachments and the related code. Describe how that part works today.

## Rules
- State the goal, what is in scope and what is not.
- List the business rules, permissions, data and interfaces the change touches.
- Separate facts found in the code from assumptions. Mark each assumption.
- Ask only when the answer would change the plan. Otherwise choose the option closest to the existing code and say so.
- Write acceptance criteria that can be checked: input, action, expected result.
- Cover empty, invalid, unauthorized, duplicate and failing cases.
````

### `server/skills/plan/task-breakdown.md`

````markdown
# Task breakdown

## Rules
- Prefer the smallest change that meets the requirement and fits the existing architecture.
- Order the steps so each one can be checked on its own. Name the files and functions each step touches.
- Say what is reused before proposing anything new. Justify each new dependency.
- Describe data and API changes exactly: names, types, defaults, compatibility, how to undo them.
- List the risks and how each one is reduced.
- End with how to verify the result: tests to add, commands to run, manual checks.
````

### `server/skills/coding/general-rules.md`

````markdown
# General coding rules

## Before coding
- Read the files you will change and the code that calls them. Follow the existing names, structure and style.

## Rules
- Change only what the plan needs. Do not refactor or reformat unrelated code.
- Keep functions short, with one purpose and clear names. Remove code that is no longer used.
- Reuse existing helpers. Do not add dependencies without asking.
- Validate input at the boundary. Handle errors where something useful can be done, and never hide them.
- Comment on why, not on what.
- Never read, print, log or commit secrets.

## Checks
- Run the project's existing lint, type check, tests and build when available. Report the real output.
````

### `server/skills/review/logic.md`

````markdown
# Logic review

## Rules
- Compare each requirement and plan step with the actual code. Report anything missing, extra or different.
- Trace the main flow and the failure paths: empty, null, boundary, duplicate and concurrent input.
- Check the callers of every changed function, API and data field.
- Check error handling, resource cleanup, transactions and time zones where they apply.
- Report only problems you can explain with a concrete input and its wrong result. Do not report style preferences.
- For each problem give the file and line, severity (critical, major, minor), the failing case and a suggested fix.
- Fail the review for any critical or major problem.
````

### `server/skills/review/performance.md`

````markdown
# Performance review

## Rules
- Database: no N+1 queries; indexes support new filters and sorts; lists are paginated; only needed columns are read.
- Loops: no repeated queries, network calls or heavy work that could be done once.
- Memory: large files and result sets are streamed or processed in chunks.
- Concurrency: locks and transactions are short; external calls have timeouts.
- Client: no needless renders, large bundles or unbounded lists.
- Caching: only where needed, with a clear way to expire.
- Report a problem only when realistic data sizes would make it matter, and say which size.
````

### `server/skills/review/security.md`

````markdown
# Security review

## Rules
- Access: every endpoint and action checks authentication, permission and ownership on the server.
- Input: queries are parameterized; shell commands, file paths, URLs, redirects and HTML are not built from raw input.
- Uploads: type, size and location are limited; files cannot be executed.
- Secrets: none in code, logs, errors or client bundles.
- Data: responses return only the needed fields; personal data is not logged.
- Sessions and tokens: expiry, CSRF protection and secure cookies where they apply.
- Dependencies: new packages are necessary, maintained and from a trusted source.
- Describe how each problem could be abused and how to fix it. Do not run attacks against real systems.
````

### `server/skills/test/automated-tests.md`

````markdown
# Automated tests

## Before testing
- Find the project's test framework, commands and conventions, and use them.

## Rules
- Run the existing tests first to know which failures were there before.
- Test behavior through public interfaces, not internal details.
- Cover each acceptance criterion, plus the failure paths of the changed code.
- For a bug fix, add a test that fails without the fix.
- Keep tests independent and repeatable: no real network, no shared state, fixed time and random values.
- Use fake data. Never use production data or a production database.
- Do not weaken, skip or delete a test to make it pass.
- Report the exact commands and the real results, including what could not be run and why.
````

### `server/skills/test/edge-cases.md`

````markdown
# Edge cases

## Rules
Check the cases that apply to the change:
- Values: empty, missing, zero, negative, maximum, very long, wrong type.
- Text: accents, emoji, right-to-left, leading and trailing spaces, HTML and quotes.
- Lists: none, one, many, duplicates, unsorted, last page.
- Time: time zones, daylight saving, end of month, leap year.
- Access: signed out, wrong role, another user's data.
- Repeats: double submit, retry, two users changing the same record.
- Failures: timeout, lost connection, partial success, full disk.
- Compatibility: existing data and old clients still work.
For each failure give the steps, the expected result and the actual result.
````

### `server/skills/frontend/angular.md`

````markdown
# Angular

## Before coding
- Check `package.json` for the Angular version. Standalone components, signals and `@if`/`@for` depend on it.
- Follow the project's choice of NgModules or standalone, and of RxJS, signals or a store.

## Rules
- Keep components thin; put data access and business logic in services.
- Use typed reactive forms for anything beyond a simple form.
- Unsubscribe with the `async` pipe, `takeUntilDestroyed` or the project's pattern. Avoid nested subscriptions.
- Choose RxJS operators deliberately: `switchMap` for search, `concatMap` or `exhaustMap` for writes.
- With `OnPush`, do not mutate inputs.
- Track list items by a stable id. Do not call expensive functions from templates.
- Lazy-load feature routes; use interceptors for auth headers and shared error handling.
- Do not use `bypassSecurityTrust*` for user content.

## Checks
- Test components and services with the existing runner and mocked HTTP.
- Run `ng lint` when configured, tests and a production build.
````

### `server/skills/frontend/base.md`

````markdown
# Frontend base

## Before coding
- Read the existing components, styles and design tokens, and reuse them.

## Rules
- HTML: semantic elements, ordered headings, labelled inputs with the right types.
- CSS: follow the project's styling approach; responsive layouts with flexbox and grid; avoid fixed heights and `!important`.
- JavaScript: use TypeScript when the project does; handle rejected promises and stale requests; clean up listeners and timers.
- States: handle loading, empty, error, disabled and long-content cases; prevent double submits.
- State: keep it minimal, with one source of truth.
- Accessibility: keyboard navigation, visible focus, sufficient contrast, names for icon buttons.
- Performance: avoid needless re-renders, large bundles and layout shifts.
- Security: never inject unescaped user content; keep secrets out of client code; the server must enforce every rule.

## Checks
- Run the project's existing lint, type check, tests and build when available.
- Check small and wide screens, or say that this was not checked.
````

### `server/skills/frontend/nextjs.md`

````markdown
# Next.js

## Before coding
- Check the Next.js and React versions, and whether the App Router (`app/`) or Pages Router (`pages/`) is used. Do not mix patterns.
- Caching defaults and async request APIs differ between major versions; confirm them for this one.

## Rules
- App Router: use Server Components by default; add `'use client'` only where interactivity needs it, low in the tree.
- Fetch data on the server, in parallel when independent, with explicit caching and revalidation.
- Pass only serializable, non-sensitive data to Client Components.
- Treat Server Actions and route handlers as public endpoints: authenticate, authorize and validate input in each one.
- Do not rely on middleware or a layout as the only authorization check.
- Provide loading, error and not-found states. Avoid hydration mismatches from dates, random values or browser APIs.
- Follow React rules: derive during render, clean up effects, stable keys, no state mutation.
- `NEXT_PUBLIC_` variables reach the browser and are public.

## Checks
- Run lint, type check, tests and `next build`; many errors only appear in the build.
````

### `server/skills/frontend/nuxt.md`

````markdown
# Nuxt

## Before coding
- Check the Nuxt version, folder layout, rendering mode and modules in `nuxt.config`.
- Read existing pages and composables; rely on auto-imports the way the project does.

## Rules
- Load page data with `useFetch` or `useAsyncData` and stable keys; use `$fetch` for user actions.
- Share state with `useState` or Pinia. Never keep request state in module-level variables; it leaks between users on the server.
- Use browser APIs only in `onMounted` or client-only code, and avoid hydration mismatches.
- Treat `server/api` handlers as public endpoints: validate input and check authorization in each one.
- Keep secrets in private `runtimeConfig`; `runtimeConfig.public` reaches the browser.
- Route middleware improves navigation but does not protect data.
- Follow Vue rules: do not mutate props, use `computed` for derived values, avoid `v-html` with user content.

## Checks
- Run lint, type check, tests and `nuxt build`.
- Check both direct page load and client navigation.
````

### `server/skills/frontend/react.md`

````markdown
# React

## Before coding
- Check `package.json` for the React version, router, state and data libraries. Use APIs of that version only.
- Check whether React Compiler is enabled before adding or removing memoization.

## Rules
- Write function components and hooks; move reusable stateful logic into custom hooks.
- Calculate derived values during render, not in effects or extra state.
- Use effects only to synchronize with external systems. List every dependency and clean up.
- Fetch server data with the project's data library; ignore stale responses.
- Never mutate state; use the updater form when the next value depends on the previous one.
- Use stable ids as keys. Do not define components inside other components.
- Add `memo`, `useMemo` or `useCallback` only for a measured problem or a required stable reference.
- Avoid `dangerouslySetInnerHTML`; sanitize when it is required. Validate user-provided URLs.

## Checks
- Test behavior by role or label with the existing setup, including loading and error states.
- Run lint with the hooks rules, type check, tests and build.
````

### `server/skills/frontend/vue.md`

````markdown
# Vue

## Before coding
- Check `package.json` for the Vue version (2 or 3), build tool, router and store.
- Follow the API style already used: Composition API with `<script setup>` or Options API.

## Rules
- Declare props and emits with types. Never mutate props; emit events or use `v-model`.
- Use `computed` for derived values and `watch` only for side effects.
- Do not lose reactivity by destructuring reactive objects or stores; use `toRefs` or `storeToRefs`.
- Move reusable stateful logic into composables and clean up in `onUnmounted`.
- Use stable ids for `:key`. Do not put `v-if` and `v-for` on the same element.
- Keep shared state in the project's store and local state in the component.
- Avoid `v-html` with user content; validate user-provided URLs.

## Checks
- Test rendered output and emitted events with the existing setup.
- Run lint, `vue-tsc` when TypeScript is used, tests and build.
````

### `server/skills/backend/aspnet-core.md`

````markdown
# ASP.NET Core

## Before coding
- Check the target framework, the data access library, and whether controllers or Minimal APIs are used.
- Read the middleware order in `Program.cs`.

## Rules
- Keep endpoints thin; put business logic in services.
- Validate request DTOs. Do not bind directly to entities or return them.
- Return errors as `ProblemDetails` through central exception handling.
- Require authorization by default with policies; check resource ownership.
- Keep the middleware order: routing, CORS, authentication, authorization, endpoints.
- EF Core: `AsNoTracking` for reads, projections or `Include` against N+1, and pass `CancellationToken`.
- `DbContext` is scoped and not thread-safe; background services must create a scope.
- Use concurrency tokens for contested updates. Review generated migrations before applying them.
- Bind settings with the options pattern and validate at startup. Keep secrets out of `appsettings.json`.

## Checks
- Test endpoints with `WebApplicationFactory` when the project uses it.
- Run `dotnet build` and `dotnet test`.
````

### `server/skills/backend/base.md`

````markdown
# Backend base

## Before coding
- Read the existing architecture, data model, error format and conventions, and follow them.

## Rules
- Database: suitable types, constraints and indexes; safe, reversible migrations; no destructive change without asking.
- ORM and queries: no N+1, select only what is needed, paginate lists, always use parameterized queries.
- Transactions: wrap related writes, keep them short, and handle concurrent updates.
- API: clear contracts, input validation, correct status codes, consistent errors, no breaking changes without asking.
- Server: timeouts on external calls, limited retries, idempotent jobs and webhooks, resource cleanup.
- Security: check authentication and authorization on every endpoint, including ownership; least privilege.
- Never read, print, log or commit secrets. Do not use production data.
- Logs: useful context without sensitive data.

## Checks
- Test new logic, edge cases and failure paths.
- Run the project's existing lint, type check and tests when available.
````

### `server/skills/backend/django.md`

````markdown
# Django

## Before coding
- Check the Django version, installed apps, user model and whether Django REST Framework is used.

## Rules
- Use `select_related` and `prefetch_related` to avoid N+1; paginate lists.
- Validate with forms or serializers; list fields explicitly, never `__all__` for writable data.
- Check permissions in every view, and filter querysets by what the user may access.
- Use `transaction.atomic` for related writes, `select_for_update` or `F()` for concurrent updates, and `on_commit` for tasks.
- Refer to the user model with `get_user_model()` or `settings.AUTH_USER_MODEL`.
- Put constraints and indexes in the model. Create new migrations instead of editing applied ones.
- Use the ORM or parameterized `raw()`. Avoid `mark_safe` with user content and keep CSRF protection on.
- Use `timezone.now()`, not `datetime.now()`.
- Do not call blocking ORM methods from async views.

## Checks
- Run `manage.py check`, `makemigrations --check`, lint and the tests, including permission failures.
````

### `server/skills/backend/dotnet.md`

````markdown
# .NET

## Before coding
- Check the target framework, C# version, nullable setting and packages in the project files.

## Rules
- Use only features of that version; follow `.editorconfig` and existing naming.
- Use `async` all the way; never block with `.Result` or `.Wait()`. Avoid `async void`.
- Accept and pass on `CancellationToken` for I/O.
- Respect nullable annotations; do not silence them with `!` without a reason.
- Never inject a scoped service into a singleton.
- Dispose resources with `using`. Create `HttpClient` through `IHttpClientFactory`.
- Avoid enumerating the same `IEnumerable` or query more than once.
- Use structured logging templates. Do not catch `Exception` and ignore it.
- Use `decimal` for money and `DateTimeOffset` for points in time.

## Checks
- Run `dotnet build` without new warnings, `dotnet test`, and `dotnet format` when the project uses it.
````

### `server/skills/backend/express.md`

````markdown
# Express

## Before coding
- Check the Express version. Express 5 forwards rejected promises to the error handler; Express 4 does not.
- Read the middleware order and the existing route and error structure.

## Rules
- Keep routes thin: validate, call a service, return a response.
- Validate `params`, `query` and `body` with the project's schema library.
- In Express 4, wrap async handlers or call `next(error)`.
- Use one error handler with four arguments, registered last. Do not send stack traces to clients.
- Return after sending a response so it is never sent twice.
- Apply authentication and authorization per router or route, including ownership checks.
- Set body size limits, security headers, rate limits on sensitive routes, and explicit CORS origins.
- Use secure, `httpOnly`, `sameSite` cookies. Configure `trust proxy` to match the deployment.
- Keep the app separate from `listen()` so it can be tested.

## Checks
- Test routes over HTTP, including invalid input and forbidden access.
- Run lint, type check and tests.
````

### `server/skills/backend/fastapi.md`

````markdown
# FastAPI

## Before coding
- Check the FastAPI, Pydantic (v1 or v2) and SQLAlchemy versions; their APIs differ.
- Read the existing routers, dependencies and session handling.

## Rules
- Group endpoints with `APIRouter`; keep them thin and put logic in services.
- Use separate Pydantic models for input and output, and set a response model so internal fields never leak.
- Use `Depends` for sessions, authentication and authorization; check ownership of each resource.
- Use `async def` only with async libraries; blocking work belongs in `def` endpoints or a worker.
- Use one database session per request, always closed, with explicit commit and rollback.
- Avoid N+1 with eager loading; lazy loading fails with async sessions.
- Create shared clients and pools in the lifespan handler.
- `BackgroundTasks` are lost on restart; use a queue for important work.
- Read settings with Pydantic settings. Set explicit CORS origins.

## Checks
- Test with `TestClient` or an async client and dependency overrides, including 401, 403 and 422.
- Run lint, type check and tests.
````

### `server/skills/backend/gin.md`

````markdown
# Gin

## Before coding
- Check the Gin and Go versions, router setup and middleware order.

## Rules
- Keep handlers thin: bind, validate, call a service, respond.
- Use `ShouldBind*` with validation tags and handle the error; `Bind*` writes a 400 response by itself.
- Use separate request and response structs; do not bind into database models.
- Return after writing a response. In middleware, call `c.Abort*` and return to stop the chain.
- Pass `c.Request.Context()` to services and queries, and use `c.Copy()` in goroutines.
- Return errors in one format through shared middleware; keep `Recovery` enabled.
- Apply authentication and authorization to route groups, and check resource ownership.
- Set trusted proxies, body size limits and explicit CORS origins.
- Use an `http.Server` with timeouts and graceful shutdown.

## Checks
- Test handlers with `httptest`, including invalid input and forbidden access.
- Run `go vet`, `go test ./...` and golangci-lint when configured.
````

### `server/skills/backend/go.md`

````markdown
# Go

## Before coding
- Check the Go version and modules in `go.mod`, and the existing package layout.
- Loop variable behavior changed in Go 1.22; confirm the version before relying on it.

## Rules
- Handle every error; wrap it with `%w` and context, and check with `errors.Is` or `errors.As`.
- Pass `context.Context` as the first parameter and respect cancellation.
- Every goroutine needs a clear way to stop. Protect shared data with a mutex or channel.
- Close bodies, rows and files with `defer` after checking the error; check `rows.Err()`.
- Define small interfaces where they are used; return concrete types.
- Set timeouts on HTTP clients and servers.
- Do not panic for expected errors. Avoid global state and `init` side effects.
- Use query placeholders, and `exec.Command` with separate arguments.
- Prefer the standard library before adding a module.

## Checks
- Run `gofmt`, `go vet`, `go test ./...`, `-race` for concurrent code, and golangci-lint when configured.
````

### `server/skills/backend/java.md`

````markdown
# Java

## Before coding
- Check the Java version and build tool (Maven or Gradle) in the build files, and use the project's wrapper.

## Rules
- Use only features of that version; records, sealed types and virtual threads depend on it.
- Prefer immutable objects and constructor injection.
- Return `Optional` for a missing result, not for fields or parameters. Return empty collections, not null.
- Implement `equals` and `hashCode` together.
- Close resources with try-with-resources.
- Catch specific exceptions and keep the cause; do not log and rethrow the same error.
- Protect shared mutable state, use managed executors, and restore the interrupt flag.
- Use `BigDecimal` for money and `java.time` for dates.
- Use prepared statements. Do not use Java serialization on untrusted data.

## Checks
- Run the wrapper's build, tests and configured static analysis.
````

### `server/skills/backend/laravel.md`

````markdown
# Laravel

## Before coding
- Check the Laravel version in `composer.json`. Application structure, middleware registration and casts differ between versions.
- Follow the project's existing layers (actions, services, repositories); do not add new ones without asking.

## Rules
- Validate with Form Requests and use only validated data. Protect models with `$fillable` or `$guarded`.
- Authorize with policies or gates, including ownership of route-bound models.
- Eager load relations to avoid N+1; use `chunkById` or `lazy` for large sets, and paginate lists.
- Return API Resources rather than raw models.
- Wrap related writes in `DB::transaction`; dispatch jobs after commit.
- Make jobs idempotent, with tries, backoff and timeout.
- Call `env()` only in config files. Use bindings in raw queries.
- Use `{{ }}` in Blade; `{!! !!}` only for trusted HTML.
- Add new migrations instead of editing ones that have run. Never reset or wipe a database without asking.

## Checks
- Write feature tests with factories and fakes, including validation and authorization failures.
- Run Pint, Larastan when configured, and the test suite.
````

### `server/skills/backend/nestjs.md`

````markdown
# NestJS

## Before coding
- Check the NestJS version, HTTP adapter (Express or Fastify), ORM, and global pipes, guards and filters.

## Rules
- Organize by feature module; export only the providers other modules need.
- Keep controllers thin and put business logic in services.
- Validate with DTO classes (not interfaces) and `ValidationPipe` with `whitelist: true`.
- Use guards for authentication and authorization, and check object ownership in the service.
- Use exception filters for errors and throw built-in HTTP exceptions.
- Avoid circular modules; treat `forwardRef` as a last resort.
- Request-scoped providers make every dependent provider request-scoped; use them only when needed.
- Do not return entities with sensitive fields; map them or use serialization.
- Wrap related writes in a transaction. Never use ORM schema synchronization in production.

## Checks
- Unit test services with a testing module; cover endpoints and guards with e2e tests.
- Run lint, build and tests.
````

### `server/skills/backend/nodejs.md`

````markdown
# Node.js

## Before coding
- Check `package.json` for the Node.js version, module type (ESM or CommonJS) and TypeScript setup, and the lock file for the package manager.

## Rules
- Await or handle every promise. Run independent work in parallel, with a limit for large lists.
- Do not block the event loop with synchronous I/O or heavy computation in request paths.
- Validate external input at runtime; TypeScript types do not check it.
- Throw `Error` objects, keep the cause, and handle errors in one central place.
- Set timeouts or an `AbortSignal` on outgoing requests.
- Use streams for large files, with `pipeline` for errors and cleanup.
- Never pass input to `eval` or a shell; use `execFile` or `spawn` with an argument list. Check resolved paths.
- Close servers, pools and timers on shutdown.
- Do not add a dependency for something the platform already provides.

## Checks
- Run the existing lint, type check and tests with the project's package manager.
````

### `server/skills/backend/php.md`

````markdown
# PHP

## Before coding
- Check the PHP version and packages in `composer.json`, and the coding standard (usually PSR-12 or PER).

## Rules
- Use only syntax supported by that PHP version.
- Add parameter, return and property types; follow the project on `declare(strict_types=1)`.
- Use strict comparison (`===`, `in_array(..., true)`).
- Use prepared statements or the project's data layer; never build SQL from input.
- Escape output for its context. Use `password_hash` and `password_verify` for passwords.
- Do not call `unserialize` on untrusted data. Validate uploads by content and size, and generate file names.
- Handle specific exceptions; do not hide errors with `@`.
- Use generators or chunks for large data, and `DateTimeImmutable` with an explicit time zone.

## Checks
- Run the configured PHP-CS-Fixer or Pint, PHPStan or Psalm, and PHPUnit or Pest.
- Do not update dependencies or `composer.lock` unless the task requires it.
````

### `server/skills/backend/python.md`

````markdown
# Python

## Before coding
- Check the Python version, dependency tool and lint settings in `pyproject.toml` or the requirements files.
- Use the project's virtual environment; do not install packages globally.

## Rules
- Use only syntax supported by that version; follow the configured formatter.
- Add type hints to new public functions.
- Do not use mutable default arguments. Compare with `None` using `is`.
- Use context managers for files, locks and connections.
- Catch specific exceptions and chain them with `raise ... from`.
- Do not run blocking I/O inside `async` code. Set timeouts on network calls.
- Use timezone-aware datetimes and `Decimal` for money.
- Never use `eval` or `pickle` on untrusted data, or `shell=True` with input. Use `yaml.safe_load` and parameterized SQL.

## Checks
- Run the configured Ruff, Black or Flake8, mypy or Pyright, and pytest.
````

### `server/skills/backend/spring-boot.md`

````markdown
# Spring Boot

## Before coding
- Check the Spring Boot and Java versions. Boot 3 and later use `jakarta.*`; Boot 2 uses `javax.*`.
- Follow the existing layers, and the choice of MVC or WebFlux. Never block inside WebFlux.

## Rules
- Use constructor injection. Keep controllers thin and logic in services.
- Validate request DTOs with `@Valid`. Do not expose JPA entities in APIs.
- Handle errors in `@RestControllerAdvice` with one consistent format.
- Put `@Transactional` on service methods. Self-calls bypass it, and by default only unchecked exceptions roll back.
- Avoid N+1 with fetch joins, entity graphs or projections; paginate lists.
- Use `@Version` for contested updates.
- Change the schema with Flyway or Liquibase, never with `ddl-auto=update` in production.
- Deny by default in `SecurityFilterChain` and check ownership. Keep CSRF protection for cookie-based sessions.
- Limit exposed actuator endpoints and keep secrets outside the repository.

## Checks
- Prefer slice tests (`@WebMvcTest`, `@DataJpaTest`); use `@SpringBootTest` where integration matters.
- Run the wrapper's full build and tests.
````

### `server/skills/backend/symfony.md`

````markdown
# Symfony

## Before coding
- Check the Symfony and Doctrine versions, and whether attributes, YAML or XML configuration is used.

## Rules
- Keep controllers thin; put logic in autowired services with constructor injection.
- Validate DTOs or forms with constraints before using the data.
- Authorize with voters and `denyAccessUnlessGranted`, including object ownership.
- Put queries in repositories with bound parameters; use joins with `addSelect` to avoid N+1.
- Call `flush()` once per unit of work, not inside loops. Clear the entity manager in long batches.
- Do not expose entities directly in APIs; use DTOs or serializer groups.
- Make Messenger handlers idempotent and configure retries and a failure transport.
- Generate Doctrine migrations and review the SQL before use.
- Keep CSRF protection on forms. Avoid `|raw` in Twig with user content.

## Checks
- Run PHPUnit, `lint:container`, `lint:twig` and the configured static analysis.
````

### `server/skills/database/mongodb.md`

````markdown
# MongoDB

## Before coding
- Check the server and driver versions, and the ODM such as Mongoose. Transactions need a replica set or sharded cluster.

## Rules
- Model documents by how they are read: embed bounded data, reference large or shared data.
- Avoid arrays that grow without limit; a document is limited to 16 MB.
- Enforce structure with schema validation in the ODM or database.
- Order compound indexes by equality, sort, range; check with `explain()`.
- Put `$match` early in aggregations. `$lookup` needs an index on the foreign field.
- Use atomic operators such as `$set` and `$inc` instead of read, change and save.
- Enforce uniqueness with a unique index, not with a check before insert.
- Return only needed fields, and page by an indexed key rather than a large `skip`.
- Validate input types; never pass request objects into a query, and avoid `$where`.
- Store money as `Decimal128` and dates as `Date`.

## Checks
- Make data changes repeatable and batched, and test them on a development database only.
````

### `server/skills/database/mysql.md`

````markdown
# MySQL

## Before coding
- Check the server version and engine; MariaDB and MySQL differ. CTEs and window functions need MySQL 8.

## Rules
- Use InnoDB and `utf8mb4`. Keep collations consistent across joined columns.
- Use `DECIMAL` for money. Know the time zone rules of `TIMESTAMP` and `DATETIME`.
- Order composite indexes by the leftmost-prefix rule: equality columns first, then range or sort.
- Do not wrap indexed columns in functions or compare different types; the index is lost.
- Check important queries with `EXPLAIN`. Use keyset pagination for deep pages.
- The default isolation level is `REPEATABLE READ` with gap locks. Lock in a consistent order and retry deadlocks.
- DDL commits implicitly and cannot be rolled back. Check whether an `ALTER` locks a large table.
- Do not disable strict SQL mode or foreign key checks to make a query pass.
- Update or delete large sets in batches, always with a `WHERE`.

## Checks
- Test migrations up and down on a development database only.
````

### `server/skills/database/postgresql.md`

````markdown
# PostgreSQL

## Before coding
- Check the server version, extensions and schemas in use.

## Rules
- Use `timestamptz` for points in time, `numeric` for money and identity columns for new keys.
- Use `jsonb` for truly variable data, not to avoid modelling.
- Index foreign keys; PostgreSQL does not do it automatically. Use partial, expression or GIN indexes when queries need them.
- Check important queries with `EXPLAIN`; `EXPLAIN ANALYZE` executes the statement, including writes.
- Index large tables with `CREATE INDEX CONCURRENTLY`, outside a transaction.
- Add constraints to large tables as `NOT VALID`, then validate. Set `lock_timeout` for migrations.
- Use `INSERT ... ON CONFLICT` for upserts and `FOR UPDATE SKIP LOCKED` for queues.
- Retry serialization failures and deadlocks.
- Keep transactions short; idle ones block vacuum. Use a connection pool.

## Checks
- Test migrations up and down on a development database only.
````

### `server/skills/database/sqlserver.md`

````markdown
# SQL Server

## Before coding
- Check the server version, compatibility level and whether read committed snapshot is enabled.

## Rules
- Use `nvarchar` for Unicode text, `datetime2` or `datetimeoffset` for time and `decimal` for money.
- Match parameter types to column types; implicit conversion can prevent index use.
- Choose a narrow, stable clustered key, and cover frequent queries with `INCLUDE` columns.
- Check the actual execution plan for important queries. Watch for parameter sniffing.
- Page with `ORDER BY ... OFFSET FETCH`, or keyset for deep pages.
- Use `SET XACT_ABORT ON` with `TRY...CATCH` in transactional procedures. Keep transactions short.
- Do not use `NOLOCK` to hide blocking; it can return wrong data.
- Write set-based statements instead of cursors. Triggers must handle many rows.
- Use parameters or `sp_executesql` for dynamic SQL, and `QUOTENAME` for identifiers.

## Checks
- Check whether a schema change locks a large table.
- Test migrations up and down on a development database only.
````

### `server/skills/mobile/android-native.md`

````markdown
# Android native (Kotlin/Java)

## Before coding
- Check `minSdk`, `targetSdk`, the Kotlin, Gradle and AGP versions, and whether the UI uses Compose or Views.
- Follow the existing language, architecture and dependency injection.

## Rules
- Keep UI state in a `ViewModel`; use `SavedStateHandle` for what must survive process death.
- Never hold an `Activity`, `View` or `Fragment` in a longer-lived object.
- Launch coroutines in lifecycle scopes, not `GlobalScope`; do not swallow `CancellationException`.
- Collect flows with `repeatOnLifecycle` or `collectAsStateWithLifecycle`.
- Compose: hoist state, keep composables free of side effects, use stable keys in lazy lists.
- Views: clear the binding in `onDestroyView` and use `ListAdapter` with `DiffUtil`.
- Java: keep I/O off the main thread with executors, and annotate nullability.
- Use WorkManager for guaranteed background work.
- Write Room migrations; never use destructive migration.
- Export components only when needed, validate intents and use immutable `PendingIntent`s.

## Checks
- Run the Gradle wrapper's lint, unit tests and assemble; check a minified build when reflection is involved.
````

### `server/skills/mobile/base.md`

````markdown
# Mobile base

## Before coding
- Check the minimum and target OS versions, supported devices, build variants, and the existing architecture and navigation.

## Rules
- Lifecycle: save and restore state across backgrounding, rotation and process death; cancel work no longer needed.
- Permissions: ask only when needed, explain why, and handle denial.
- Network: handle offline, slow and failed requests with timeouts, limited retries and a visible state.
- Storage: keep tokens in Keychain or Keystore-backed storage, never in plain preferences or logs.
- Layout: support small and large screens, safe areas, the keyboard, dark mode and large text.
- Platform: respect Android and iOS differences, including back navigation.
- Accessibility: screen reader labels, sufficient touch targets and contrast.
- Performance: keep the main thread free, recycle long lists, resize images, limit battery use.
- Security: use HTTPS, validate deep links, and never ship secrets in the app.
- Compatibility: old app versions stay in use; keep API and local data changes backward compatible.

## Checks
- Run the existing lint, tests and a build for each affected platform. Say what was not checked.
- Do not change signing or release settings without asking.
````

### `server/skills/mobile/flutter.md`

````markdown
# Flutter

## Before coding
- Check the Flutter and Dart versions, packages in `pubspec.yaml`, and the state management and routing in use.

## Rules
- Avoid `!` unless the value is guaranteed to be non-null.
- Split large `build` methods into small widgets. Use `const` constructors.
- Keep `build` free of side effects; do not create futures or controllers in it.
- Dispose controllers, focus nodes, subscriptions and timers.
- Check `mounted` before using `context` or `setState` after an `await`.
- Follow the existing state management; do not add another one.
- Use `ListView.builder` for long lists, and keys when stateful items can move.
- Move heavy work to an isolate.
- Use the theme and localization files instead of hard-coded styles and text.
- Handle platform channel errors, and add native permissions for both platforms.

## Checks
- Run `dart format`, `flutter analyze` and `flutter test`. Regenerate generated code instead of editing it.
````

### `server/skills/mobile/ios-native.md`

````markdown
# iOS native (Swift)

## Before coding
- Check the deployment target, Swift version and concurrency mode, dependency manager, and whether SwiftUI or UIKit is used.
- Guard newer APIs with `if #available`.

## Rules
- Prefer value types; avoid force unwraps, `try!` and forced casts.
- Update the UI on the main actor, and support cancellation in async work.
- Avoid data races with actors or `Sendable` types; do not silence warnings with `@unchecked Sendable`.
- Break retain cycles with `[weak self]` in stored closures, and use weak delegates.
- SwiftUI: choose the right owner (`@State`, `@StateObject` or `@Observable`), keep `body` light and use stable ids.
- UIKit: reset reused cells, use Auto Layout and safe areas, and remove observers and timers.
- Support Dynamic Type, VoiceOver and dark mode.
- Store secrets in Keychain. Keep App Transport Security enabled.
- Add permission usage descriptions and keep the privacy manifest up to date.
- Version and test Core Data or SwiftData migrations.

## Checks
- Build and test with `xcodebuild` on a simulator, and run SwiftLint when configured.
````

### `server/skills/mobile/react-native.md`

````markdown
# React Native

## Before coding
- Check the React Native version, Expo or bare workflow, New Architecture status, and the navigation and state libraries.
- Confirm that a native library supports this setup before adding it.

## Rules
- Follow React rules: derive during render, clean up effects, stable keys, no state mutation.
- Use `FlatList` or the project's list library for long lists, with light rows.
- Run animations on the UI thread with Reanimated or the native driver.
- Handle safe areas, the keyboard and the Android back button.
- Screens stay mounted in a stack; use focus events when data must refresh or work must pause.
- Keep tokens in Keychain or Keystore-backed storage, not AsyncStorage.
- JavaScript bundles and their environment values are readable; keep secrets on the server.
- Validate deep link parameters and WebView messages.
- With Expo prebuild, change native settings through config plugins, not generated folders.
- Say when a change needs a new native build and cannot ship over the air.

## Checks
- Run lint, type check and tests, and build both platforms when native code changes.
````
