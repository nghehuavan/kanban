# AI Kanban: đặc tả để dựng lại ứng dụng

Tài liệu này mô tả đủ để một lập trình viên hoặc một AI coding agent dựng lại ứng dụng từ thư mục trống. Phần chính giải thích thiết kế và hành vi. Phần phụ lục chứa nguyên văn những đoạn phải giống hệt bản gốc: schema, luật chuyển trạng thái, prompt và cách đọc kết quả.

**Cách dùng với AI agent:** đặt file này vào thư mục trống và yêu cầu:

> Đọc toàn bộ PROJECT_SPEC.md. Dựng ứng dụng theo thứ tự ở mục 12. Chép nguyên văn các phụ lục vào đúng đường dẫn ghi trong đó. Sau mỗi giai đoạn, chạy các kiểm tra tương ứng ở mục 13 và báo kết quả thật.

## Mục lục

1. [Tổng quan](#1-tổng-quan)
2. [Công nghệ và cấu trúc thư mục](#2-công-nghệ-và-cấu-trúc-thư-mục)
3. [Các khái niệm và quan hệ giữa chúng](#3-các-khái-niệm-và-quan-hệ-giữa-chúng)
4. [AI Agent](#4-ai-agent)
5. [Skill](#5-skill)
6. [Project và bước](#6-project-và-bước)
7. [Task và quy trình](#7-task-và-quy-trình)
8. [Chạy một bước](#8-chạy-một-bước)
9. [REST API và WebSocket](#9-rest-api-và-websocket)
10. [Giao diện](#10-giao-diện)
11. [Bảo mật và giới hạn đã biết](#11-bảo-mật-và-giới-hạn-đã-biết)
12. [Thứ tự triển khai](#12-thứ-tự-triển-khai)
13. [Tiêu chí nghiệm thu](#13-tiêu-chí-nghiệm-thu)

Phụ lục: [A. Schema](#phụ-lục-a-schema-sqlite) · [B. Quy trình](#phụ-lục-b-serverworkflowjs)

---

## 1. Tổng quan

AI Kanban là ứng dụng web chạy trên máy cá nhân. Mỗi task đi qua năm cột: **Plan → Coding → Review → Test → Done**. Bốn cột đầu là bốn bước. Mỗi bước có rule cố định, skill có sẵn, cùng agent và skill do người dùng đặt trong project. Chạy một bước là mở một CLI cài sẵn trên máy (Claude CLI hoặc Antigravity CLI) ngay trong thư mục mã nguồn của project. *AI Agent* là một cấu hình của Claude hoặc Antigravity; khi nói agent đang chạy là nói CLI được mở theo cấu hình đó.

Nguyên tắc thiết kế:

- **Người dùng quyết định.** Không có gì tự chạy. Người dùng bấm để chạy một bước và bấm để chuyển bước. Trợ lý chỉ đề xuất. Ngoại lệ duy nhất: khi một lần chạy đã duyệt từ chat kết thúc, trợ lý tự trả lời một lượt để báo kết quả.
- **Luật nằm ở server.** Giao diện chỉ hiện những hành động mà server trả về trong `actions`.
- **Mỗi bước để lại một tài liệu Markdown trong DB.** `plan.md`, `coding.md`, `review.md`, `test.md` nằm ở `task_steps.result` của task. Coding làm việc từ `plan.md`; Review và Test dùng tài liệu của các bước trước để tham khảo, mở khi cần.
- **Không cần build.** Frontend là HTML, CSS và ES module thuần.
- **Không gọi API của nhà cung cấp AI.** Ứng dụng chỉ chạy CLI, nên việc đăng nhập và khóa API do CLI tự quản lý.

Ngôn ngữ giao diện là tiếng Anh. Agent được yêu cầu viết theo ngôn ngữ của task.

## 2. Công nghệ và cấu trúc thư mục

| Thành phần | Lựa chọn |
| --- | --- |
| Runtime | Node.js >= 22, ES module (`"type": "module"`) |
| HTTP | `express` ^4.21.2 |
| Cơ sở dữ liệu | SQLite qua `better-sqlite3` ^12.11.1 (đồng bộ) |
| Upload | `multer` ^2.5.0 |
| Cập nhật trực tiếp | `ws` ^8.18.0 |
| Giao diện | JavaScript thuần và Bulma 1.0.4 (file `bulma.min.css` đặt trong repo) |

Script: `start` = `node server/index.js`, `dev` = `nodemon` (cấu hình trong `nodemon.json`: theo dõi `server/` và `public/`, đặt `KANBAN_DEV=1` để trang tự tải lại khi server khởi động lại), `test` = `node --test`.

| Biến môi trường | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `PORT` | `6789` | Cổng |
| `HOST` | `127.0.0.1` | Địa chỉ lắng nghe |
| `KANBAN_DATA_DIR` | `./data` | Nơi lưu dữ liệu |

```
server/
  index.js         REST API, WebSocket, khởi động và tắt
  db.js            Kết nối, schema, dữ liệu ban đầu, httpError(status, message)
  settings.js      AI agent, project, danh sách model
  knowledge.js     Kiến thức dự án: chạy agent đọc dự án, lưu bản nháp và bản đã áp dụng
  tasks.js         Task: tạo, chuyển bước, chạy, chat, dừng, các version tài liệu của bước
  workflow.js      Hàm thuần: hành động được phép, rule của bước, prompt, cách lượt chạy kết thúc
  skills/          Skill có sẵn, mỗi bước một file Markdown
  assistant.js     Trợ lý: cuộc chat, chạy CLI, đề xuất, nhận kết quả của lần chạy đã duyệt
  assistant-cli.js   Rule có sẵn của trợ lý, và cách giới hạn từng CLI vào công cụ của bảng
  assistant-tools.js Công cụ đọc bảng, phục vụ CLI theo giao thức MCP
  assistant-actions.js Cũng các truy vấn và thay đổi đó, dạng REST cho công cụ bên ngoài
  proposals.js     Các loại thay đổi được đề xuất: kiểm tra, trước và sau, áp dụng
  runner.js        Chạy CLI và đọc stream JSON
  files.js         Duyệt thư mục, gợi ý file, upload, ghi tài liệu của bước ra file
public/
  index.html, app.js, style.css, vendor/bulma/
  js/ui.js             Icon, DOM helper, api(), dialog, Markdown tối giản
  js/store.js          Dữ liệu phía trình duyệt, nhãn trạng thái và lệnh gọi hành động
  js/board.js          Năm cột, thẻ, kéo thả, tạo task
  js/task.js           Dialog chi tiết task: khung chat, các version tài liệu, sửa plan, ô nhập
  js/projects.js       Danh sách và form project, form của bước, bộ chọn thư mục
  js/research.js       Hộp thoại Research của project
  js/assistant.js      Khung chat của trợ lý và thẻ đề xuất
  js/settings.js       Trình sửa AI agent
test/                  Test của trợ lý (cài đặt, công cụ, chat, đề xuất, điều phối, link task) và của tài liệu các bước
test-support/          CLI giả và thư mục tạm cho test. Nằm ngoài test/, vì node --test chạy mọi file trong test/
data/                  kanban.db, uploads/, assistant/ (không commit)
```

`.gitignore` gồm `node_modules/`, `data/`, `.DS_Store`.

## 3. Các khái niệm và quan hệ giữa chúng

| Khái niệm | Trả lời câu hỏi | Nội dung chính |
| --- | --- | --- |
| **AI Agent** | Chạy bằng gì? | CLI, model, effort, quyền |
| **Skill** | Theo hướng dẫn nào? | Hướng dẫn Markdown: có sẵn cho từng bước, hoặc do người dùng viết cho một bước |
| **Bước** | Được làm gì, trả về gì? | Rule cố định trong mã; mỗi project thêm được prompt, rule và skill riêng |
| **Project** | Làm ở đâu, mỗi bước dùng gì? | Thư mục, prompt, rule và kiến thức chung; mỗi bước một agent |
| **Trợ lý** | Hỏi, sửa và giao việc bằng chat | Mỗi project một trợ lý, có agent, prompt, rule và skill riêng |
| **Task** | Làm việc gì? | Tiêu đề, mô tả; đổi được agent cho từng bước |

```
Project 1 ──< 4 project_steps >── 1 Agent        (agent mặc định của bước)
   │ 1
   ▼ n
 Task 1 ──< 4 task_steps >── 0..1 Agent          (agent riêng của task)
      1 ──< n messages
```

**Thứ tự ưu tiên khi các chỉ dẫn mâu thuẫn:** lời người dùng trong task > rule của project > prompt của project > rule cố định của bước > rule riêng của bước > prompt của bước > kiến thức dự án > skill của bước > skill có sẵn.

Ràng buộc khi xóa:

| Xóa | Kết quả |
| --- | --- |
| Agent đang là mặc định của một bước, hoặc của trợ lý, trong project | Từ chối, nêu tên các project |
| Agent chỉ được task chọn riêng | Được xóa. Task quay về agent của project |
| Project | Phải gõ đúng tên project để xác nhận. Xóa mọi task cùng kết quả, tin nhắn và file đính kèm, dừng agent đang chạy. Thư mục mã nguồn trên đĩa giữ nguyên |
| Task | Xóa cả kết quả, tin nhắn và file đính kèm |

Mọi thay đổi trong phần cài đặt có hiệu lực từ lần chạy kế tiếp, vì prompt được dựng ngay lúc chạy.

## 4. AI Agent

Agent là cấu hình để chạy một CLI. Nhiều bước và nhiều project dùng chung được một agent, nên chỉ cần đổi model ở một nơi.

| Trường | Kiểu | Quy tắc |
| --- | --- | --- |
| `name` | text | Tự sinh, người dùng không nhập |
| `type` | `claude` hoặc `antigravity` | Bắt buộc |
| `command` | text | Bắt buộc. Tên lệnh trong PATH hoặc đường dẫn đầy đủ |
| `model` | text | Rỗng = mặc định của CLI |
| `effort` | rỗng, `low`, `medium`, `high`, `xhigh` | Rỗng = mặc định của CLI |
| `extra_args` | text | Tham số thêm, hỗ trợ `"..."` và `'...'` |
| `auto_approve` | 0/1 | Mặc định 1 cho agent mới, kể cả hai agent ban đầu. Agent đã có không đổi |
| `lean` | 0/1 | Mặc định 1, kể cả agent đã có. 1 = Claude không nạp MCP server và skill cài trên máy, để tiết kiệm token. Giao diện gọi là **Save tokens** và ẩn với Antigravity |
| `works` | NULL/0/1 | Kết quả kiểm tra gần nhất. NULL = chưa kiểm tra; về NULL khi đổi CLI, lệnh, model, effort hoặc tham số |
| `is_preferred` | 0/1 | 1 = agent mặc định, do bước kiểm tra agent chọn. Không nhận từ form |

**Tên tự sinh:** `<tiền tố>_<model hoặc "default">[_<effort>]`, tiền tố là `claude` hoặc `agy`. Trùng tên thì thêm `_2`, `_3`… Tên chỉ sinh lại khi `type`, `model` hoặc `effort` đổi. Ví dụ: `claude_opus_high`.

**Dữ liệu ban đầu:** `claude_default` (lệnh `claude`) và `agy_default` (lệnh `agy`), không đặt model và effort, bật auto-approve.

**Kiểm tra agent:** khi mở trang mà chưa có agent mặc định, hoặc agent mặc định lỗi ở lần kiểm tra gần nhất, giao diện mở hội thoại kiểm tra và gọi `POST /api/agents/check` riêng cho từng loại CLI, có kết quả nào hiện ngay kết quả đó.

- Mỗi loại CLI kiểm tra một agent (`claude_default`, `agy_default`, hoặc agent cũ nhất cùng loại), chạy song song, tối đa 60 giây, luôn tắt auto-approve. Claude chạy thêm `--strict-mcp-config --tools "" --no-session-persistence` để khởi động nhanh.
- Gửi `hi`. Đạt khi CLI có trả lời và kết thúc không lỗi. Nhờ vậy biết chắc đã cài, đã đăng nhập và phản hồi trọn vẹn.
- Agent đạt thành mặc định, Claude trước Antigravity, bất kể agent nào trả lời trước. Không agent nào đạt thì giữ lựa chọn cũ.
- Project mới điền sẵn agent mặc định cho cả bốn bước. Project đã có không đổi.
- Agent lỗi thì hướng dẫn cài đặt hoặc chạy lệnh trong terminal rồi thử lại; hết quota thì báo hết quota. Có thể đóng hội thoại; lần mở sau kiểm tra lại. Nút **Check agents** trong AI Agents mở lại hội thoại.
- Trong AI Agents, đổi CLI, model hoặc effort thì tự kiểm tra ngay cấu hình trong form, chưa cần lưu. Danh sách hiện icon hoạt động hay lỗi. Lưu cấu hình đã kiểm tra thì giữ kết quả.
- Lệnh và tham số chưa từng lưu thì không chạy từ request (`{ "skipped": true }`); chúng được kiểm tra ngay sau khi lưu.
- Agent lỗi có nút **Try again**, agent chưa kiểm tra có **Test now**. Agent đã lưu và đạt chỉ thành mặc định khi chưa có mặc định.
- Kết quả tính theo cấu hình: các agent cùng cấu hình dùng chung kết quả, và một cấu hình không bị kiểm tra hai lần cùng lúc.

**Đổi `type`:** xóa `session_id` của các bước từng chạy bằng agent đó, vì phiên của CLI này không mở lại được bằng CLI kia.

**Danh sách model:**

- Claude: danh sách cố định `fable`, `opus`, `sonnet`, `haiku`.
- Antigravity: chạy `<command> models`, timeout 15 giây, đọc từng dòng `id<TAB>label`, cache 10 phút. Lệnh lấy từ agent đã lưu, không bao giờ lấy từ request.
- Antigravity liệt kê mỗi effort thành một model (`gemini-x-low`, `gemini-x-high`). Giao diện gộp chúng thành một model cùng ô chọn effort. Khi lưu, `model` là id đầy đủ và `effort` để rỗng.
- Người dùng luôn chọn được `CLI default` hoặc `Custom…` để tự gõ tên.

### Quyền (auto-approve)

Agent chạy không có terminal nên CLI không hỏi quyền được.

- **Tắt:** cài đặt riêng của CLI quyết định. Coding và Test có thể bị từ chối khi sửa file hoặc chạy lệnh; log ghi rõ lệnh nào bị từ chối.
- **Bật:** thêm `--dangerously-skip-permissions`. Mọi bước dùng agent này làm việc không qua kiểm tra quyền. Giao diện phải cảnh báo.
- **Bật, nhưng tổ chức cấm bỏ qua kiểm tra quyền:** Claude chuyển sang `acceptEdits`: sửa được file trong project, các luật cấm vẫn có hiệu lực, lệnh khác có thể bị từ chối và phải cho phép riêng bằng `--allowedTools` trong `extra_args`.

Cách dùng nên khuyến nghị: tạo hai agent và chỉ gán agent đã bật cho bước thật sự cần.

## 5. Skill

Skill là hướng dẫn Markdown được chèn vào prompt, gồm skill có sẵn và skill người dùng tự viết. Skill không phải mã chạy được và không phải plugin của CLI.

| Nơi nhập | Lưu ở | Gửi cho |
| --- | --- | --- |
| Ô **Skills** trong form của bước | `project_steps.skills` | Chỉ bước đó |
| Có sẵn, không nhập | `server/skills/<bước>.md` | Chỉ bước đó, khi `project_steps.built_in_skills` = 1 |

- Skill của bước thắng skill có sẵn. Ô rỗng thì không gửi gì.
- Skill có sẵn mô tả cách làm chung, không phụ thuộc ngôn ngữ hay framework, tối đa 60 dòng mỗi file. Mặc định bật cho mọi project, kể cả project đã có; form của bước có công tắc **Use built-in skills** và phần xem nội dung chỉ đọc.
- File skill có sẵn được đọc một lần khi server khởi động.
- Dưới mỗi ô có số token ước tính.

## 6. Project và bước

| Trường | Quy tắc |
| --- | --- |
| `path` | Đường dẫn tuyệt đối tới thư mục có thật. Kiểm tra khi tạo và khi đổi |
| `name` | Rỗng thì lấy tên thư mục |
| `rules` | Tùy chọn. Rule cho mọi bước, thắng prompt của project, mọi rule và prompt của bước, và skill; rỗng thì không gửi |
| `prompt` | Tùy chọn. Chỉ dẫn cho mọi bước, thắng mọi rule và prompt của bước, và skill, nhưng không thắng `rules` của project; rỗng thì không gửi |
| `steps` | `{ plan, coding, review, test }`, mỗi bước gồm `agent_id`, `prompt`, `rules`, `skills` và `built_in_skills` |
| `steps.*.agent_id` | Bắt buộc cho cả bốn bước khi tạo, phải tồn tại |
| `knowledge` | Tùy chọn. Danh sách `{ kind, name, content, steps }`. Chỉ tài liệu có trong request thay đổi, và có hiệu lực ngay; `content` rỗng thì xóa. Bản nháp đang chờ được giữ. `skill` chỉ sửa hoặc xóa được, không tạo mới. Khi đọc, trả về các tài liệu đã áp dụng |
| `steps.*.prompt`, `steps.*.rules`, `steps.*.skills` | Tùy chọn. Chỉ gửi cho bước đó; rỗng thì không gửi |
| `steps.*.built_in_skills` | Tùy chọn. Nhận true/false, trả về 1/0. Mặc định 1 = gửi skill có sẵn của bước |

Khi sửa, chỉ bước và trường có trong request thay đổi. Lưu project cùng các bước trong một transaction.

### Rule của bước

`STEP_RULES` (phụ lục B) mô tả vai trò, giới hạn và kết quả phải trả về của từng bước.

| Bước | Quyền với file |
| --- | --- |
| Plan | Không sửa file nào |
| Coding | Sửa theo plan |
| Review | Không sửa file nào |
| Test | Chỉ thêm hoặc sửa test, không sửa mã sản phẩm |

Rule này nằm trong mã và chỉ đọc trên giao diện, vì bước sau phụ thuộc vào kết quả của bước trước. Muốn chỉ dẫn thêm cho một bước thì nhập Prompt, Rules hoặc Skills bằng nút cài đặt ở cột của bước đó.

### Agent của task

Mỗi bước của task dùng agent của project, trừ khi người dùng chọn agent khác cho bước đó. Lựa chọn lưu ở `task_steps.agent_id`; NULL nghĩa là theo project. Đổi agent có hiệu lực từ lần chạy kế tiếp và không ảnh hưởng lượt đang chạy.

### Thư mục

`path` là thư mục làm việc (`cwd`) của CLI. Các task cùng project dùng chung thư mục, nên giao diện hỏi lại khi người dùng chạy hai agent cùng lúc.

**Bộ chọn thư mục** (`GET /api/fs/list`): bắt đầu từ thư mục home, có nút Home, Up, lọc, hiện thư mục ẩn và danh sách ổ đĩa trên Windows. Đường dẫn gõ sai thì quay về home.

**Gợi ý file** (`GET /api/projects/:id/files?q=`): tối đa 20 kết quả. Ưu tiên tên bắt đầu bằng từ khóa, rồi tên chứa từ khóa, rồi đường dẫn chứa từ khóa; đường dẫn ngắn đứng trước. Dừng duyệt sau khoảng 10.000 file hoặc sâu quá 12 cấp, cache 20 giây.

- Bỏ qua thư mục: `.git`, `node_modules`, `vendor`, `dist`, `build`, `.next`, `.nuxt`, `.cache`, `.idea`, `.vscode`, `__pycache__`, `.venv`, `venv`, `coverage`, `storage`, `target`.
- Bỏ qua tên nhạy cảm: bắt đầu bằng `.env`; đuôi `pem`, `key`, `p12`, `pfx`, `jks`, `keystore`, `sqlite`, `sql`, `dump`, `bak`, `log`; chứa `credentials` hoặc `secret`.

### Kiến thức dự án

Người dùng nhập Business, Architecture và Coding Style trong tab **Knowledge** của form project. Agent cũng có thể đề xuất chúng qua hộp thoại **Research**: đọc thư mục project và viết năm loại tài liệu: `business`, `architecture`, `coding_style` (mỗi loại một tài liệu), `rules` (tối đa một tài liệu cho mỗi bước) và `skill` (tối đa khoảng 8, cho mọi bước). Tài liệu chỉ thuộc một project, lưu trong DB, không ghi vào thư mục mã nguồn.

| Loại | Vai của agent khi viết | Bước nhận mặc định |
| --- | --- | --- |
| `business` | Business analyst | Plan, Review, Test |
| `architecture` | Software architect | Plan, Coding, Review |
| `coding_style` | Lead developer | Coding, Review, Test |
| `rules` | Theo bước | Đúng bước của nó |
| `skill` | Theo bước | Do agent đề xuất; không có thì mọi bước đã chọn |

Vai theo bước (`STEP_AUTHORS`): Plan là software architect, Coding là software developer, Review là code reviewer, Test là test engineer. Mỗi vai kèm điều cần tìm trong mã nguồn hiện có. Prompt chỉ gửi vai của những phần được chọn; một lượt chạy nhiều phần thì gửi nhiều vai.

- Kết quả nằm ở `draft`. Người dùng sửa rồi bấm **Apply** thì mới chép sang `content`. Prompt của bước chỉ dùng `content`.
- Tạo lại gửi kèm bản hiện có của phần được chọn (bản nháp nếu có) để cập nhật; Business, Architecture, Coding Style không được chọn và tên các skill của bước khác được gửi làm nền. Kết quả giống bản đang dùng thì không tạo nháp mà ghi `Still up to date`. Không đổi `content` và `steps`. Skill được đề xuất mà chưa từng áp dụng bị thay bằng đề xuất mới.
- `rules` không nằm trong `project_knowledge`: bản nháp là `project_steps.rules_draft`, Apply ghi vào `project_steps.rules`, tức ô Rules của bước. Id qua API là `rules-<bước>`. Prompt gửi kèm `STEP_RULES` để agent không lặp lại.
- Agent trả mọi tài liệu trong tin nhắn cuối, mỗi tài liệu giữa `<knowledge_document kind="…">` và `</knowledge_document>`. Thiếu một loại đã chọn thì lượt chạy là `error`, các loại khác vẫn lưu. Riêng việc không có skill hoặc rule nào chỉ là ghi chú.
- Mỗi project chạy một lượt tại một thời điểm. Trong lúc chạy không áp dụng hay xóa được bản nháp (409); form project vẫn lưu được. Trạng thái lượt chạy chỉ nằm trong bộ nhớ.
- Claude luôn chạy không auto-approve, chỉ có công cụ `Read,Grep,Glob`, không có MCP và bị chặn đọc `.env`, khóa, credentials, `secrets/`. Với Antigravity, đây chỉ là chỉ dẫn trong prompt.

## 7. Task và quy trình

Task có tiêu đề, mô tả, cột hiện tại (`step`) và thứ tự (`position`, số thực). Khi tạo, task vào cột Plan và có sẵn bốn dòng `task_steps`, chưa chọn agent riêng.

### Trạng thái của một bước

| `state` | Nhãn hiển thị | Nghĩa |
| --- | --- | --- |
| `idle` | Not started | Chưa chạy |
| `running` | Running | Đang chạy |
| `waiting` | Has Q/A | Agent cần trả lời |
| `done` | Finished (Plan, Coding); Passed hoặc Failed (Review, Test) | Có kết quả hoàn chỉnh |
| `error` | Error | Lỗi |
| `stopped` | Stopped | Người dùng đã dừng |

`verdict` (`pass`, `fail`) chỉ có ở Review và Test. Khi `state = done` và `stale = 1`, nhãn là **Outdated, run again**.

### Hành động được phép

| Tình huống | Run | Reply | Stop | Move | Return |
| --- | :-: | :-: | :-: | :-: | :-: |
| `idle` | ✓ | | | ✓ | ✓ |
| `running` | | | ✓ | | |
| `waiting` | ✓ | ✓ | | ✓ | ✓ |
| `done`, đạt | ✓ | ✓ | | ✓ (gợi ý bước kế tiếp) | ✓ |
| `done`, `fail` hoặc `stale` | ✓ | ✓ | | ✓ | ✓ |
| `error`, `stopped` | ✓ | ✓ | | ✓ | ✓ |
| Cột Done | | | | | ✓ |

Người dùng chuyển task tự do, trừ khi agent đang chạy: Move chọn được mọi cột phía sau (kể cả Done), Return chọn được mọi bước đứng trước. `next` là bước kế tiếp mà giao diện gợi ý, chỉ có khi bước đã đạt. Khi chạy, agent được báo bước nào phía trước bị bỏ qua hoặc đã cũ (thẻ `earlier_steps`).

Client gửi kèm `step` mà người dùng đang nhìn. Nếu task đã sang bước khác, server trả 409.

### Tác động của từng hành động

- **Move:** đưa task xuống cuối cột đã chọn, hoặc tới vị trí thả thẻ. Không đổi trạng thái và kết quả của bước nào.
- **Return:** đưa task về bước đã chọn, kèm lời nhắn nếu có. Nếu bước đang rời khỏi đã từng chạy (khác `idle`) hoặc là cột Done, bước đích thành `stale = 1`. `return_from` ghi bước gửi trả để chuyển báo cáo của nó cho agent, trừ khi báo cáo đó đã cũ hoặc task quay về từ Done.
- **Chạy xong (`done`):** ghi `result` và `verdict`, đặt `stale = 0`, xóa `return_from`. Mọi bước phía sau đã có kết quả thành `stale = 1`.
- **Lượt chat chỉ trả lời (`answer`):** `state`, `verdict` và `stale` giữ như trước lượt chat. Nếu các lượt chat trước đó bị lỗi, bị dừng hoặc agent hỏi lại, bước trở về trạng thái có trước chúng (`chat_state`). Riêng Coding và Test bị lỗi hoặc bị dừng thì không, vì file có thể đã đổi dở dang.
- **Kết thúc khác:** chỉ đổi `state`. Kết quả hoàn chỉnh gần nhất vẫn đọc được.

### Tài liệu của bước

| Bước | Tài liệu | Nội dung |
| --- | --- | --- |
| Plan | `plan.md` | Mục tiêu, phạm vi, file cần sửa, các bước, rủi ro, cách kiểm tra |
| Coding | `coding.md` | File đã sửa và lý do, điểm khác plan, kết quả kiểm tra thật, lưu ý cho Review và Test |
| Review | `review.md` | Các vấn đề và những gì đã kiểm tra |
| Test | `test.md` | Đã test gì, lỗi và cách tái hiện, phần chưa test được |

Agent đặt tài liệu trong thẻ `<document>` ở tin nhắn cuối; phần ngoài thẻ là lời nhắn hiện trong chat. Lượt Run không có thẻ thì cả tin nhắn là tài liệu. Tài liệu chỉ được lưu khi bước chạy thành công, và không ghi vào thư mục project.

**Version.** Mỗi lần nội dung hoặc verdict thay đổi thì thêm một dòng vào bảng `documents`, đánh số từ 1 cho từng bước của từng task. `messages.document_id` trỏ tới version mà tin nhắn mang lại. `task_steps.result` luôn là bản sao của version mới nhất. Coding chỉ nhận bản này; Review và Test xem được cả version cũ. Database cũ chưa có bảng này thì tài liệu hiện có thành v1.

**Decisions.** Mục cuối của tài liệu, ở cả bốn bước: những điều đã chốt với người dùng và lý do. Chưa có gì thì không có mục này. Lượt chat chốt một quyết định, ràng buộc hoặc lưu ý cho bước sau thì agent viết version mới, kể cả khi không sửa file nào; hỏi cho biết thì chỉ trả lời. Mục này không tính vào số mục dùng để nhận ra tài liệu không có thẻ. Review và Test lặp lại verdict cũ khi chỉ ghi lại một điều; nếu báo cáo đang Outdated thì phải kiểm tra lại trước.

**File tham khảo.** Trước mỗi lượt Run hoặc Reply của Review và Test, server xóa và ghi lại `<uploads>/<task id>/documents/` từ DB: mọi version của các bước trước (`plan.v1.md`) và bản mới nhất (`plan.latest.md`). Prompt chỉ có đường dẫn. Agent mở khi người dùng nhắc tới hoặc khi thiếu thông tin, và phải xem mục Decisions trước khi kết luận `FAIL`. Không ghi được file thì lượt chạy không bắt đầu (500). Thư mục bị xóa cùng task.

**Coding khi chưa có plan.** Prompt có thêm thẻ `missing_plan`: agent của Coding gửi plan đầy đủ trong thẻ `<document name="plan.md">` trước khi sửa file, rồi code tiếp trong cùng lượt. Server lưu plan ngay khi nhận được, nên dừng hoặc lỗi sau đó vẫn còn. Bước Plan thành `done`; Coding không bị `stale`. Đã có `plan.md`, kể cả bản cũ, thì không thay. Agent không viết plan thì Coding vẫn hoàn thành kèm ghi chú.

Chỉ `plan.md` sửa được bằng tay. Khi lưu:

- Plan thành `done` và hết `stale`, nên task đi tiếp được mà không phải chạy lại Plan.
- Thêm một version có `author = 'user'` và một tin `Edited plan.md`. Phiên cũ được giữ; lượt chat kế tiếp gửi kèm bản đã sửa.
- Mọi bước phía sau đã có kết quả thành `stale = 1`.
- Từ chối (409) khi agent đang chạy, khi task ở cột Done, hoặc khi `version` gửi kèm khác bản mới nhất, để không ghi đè plan mới hơn.

### Tin nhắn

`role`: `user`, `assistant`, `tool`, `system`, `error`. Tin nhắn `user` được giữ khi chạy lại và gửi tới các phiên mới. Coding không nhận tin của Plan cũ hơn version mới nhất của `plan.md`, vì version ấy đã bao gồm chúng; file đính kèm vẫn được gửi. Review và Test nhận mọi tin của các bước trước, vì prompt của chúng không có toàn văn tài liệu. Ngoại lệ: người dùng đã sửa tay `plan.md` thì các tin ở Plan cũ hơn lần sửa đó không gửi nữa, và danh sách file ghi rõ bản này do người dùng sửa. Tin của bước trước nằm trong `user_input` hoặc, ở phiên cũ, trong thẻ `earlier_messages`, kèm lời dặn chỉ dùng để đối chiếu. Tin nhắn `assistant` cuối cùng của mỗi lượt có `final = 1` và cũng được giữ; lượt bị dừng thì không có. Tin có tài liệu cũng có `final = 1`. Các loại khác bị xóa khi bước chạy lại.

`reply_to` lưu câu hỏi mà tin nhắn trả lời khi bước đang `waiting`, để lượt chạy sau vẫn hiểu câu trả lời.

## 8. Chạy một bước

### Trình tự

1. Kiểm tra luật và chắc chắn task không có agent đang chạy. Kiểm tra thư mục project còn tồn tại.
2. Chọn agent: agent riêng của task ở bước này, nếu không có thì agent của project.
3. Ở Review và Test: ghi tài liệu của các bước trước ra file. Sau đó, trong một transaction: xóa log và thông báo cũ (Run), lưu tin nhắn mới, tăng `run_count`, dựng prompt, đặt `state = running`, ghi tên agent.
4. Chạy CLI với `cwd` là thư mục project.
5. Phát sự kiện khi có chữ, lệnh gọi tool hoặc id phiên.
6. Khi CLI kết thúc, `decideOutcome` chọn trạng thái, server lưu và phát sự kiện `finished`. DB tạm thời không ghi được (bị khóa, đầy ổ đĩa) thì tin nhắn và kết quả chờ trong bộ nhớ, server thử lại mỗi giây và task vẫn là `running`. Lỗi ghi khác chỉ làm bước đó thành `error`.

### Run và Reply

- **Run** luôn mở phiên mới và đặt `session_id = NULL`. Chat và các version được giữ.
- **Reply** là một tin nhắn trong khung chat, dùng được khi bước đã từng chạy và không đang chạy. Nó tiếp tục phiên cũ nếu có `session_id` và bước vẫn dùng đúng agent đó.
- Phiên cũ chỉ nhận những gì nó chưa biết: tin nhắn của bước này có id lớn hơn `seen_message_id`, và tin của bước trước (ở Coding chỉ những tin mới hơn cả version mới nhất của bước đó); version mới của bước này và các bước trước có id lớn hơn `seen_document_id` (thẻ `updated_documents`, còn ở Review và Test thì tài liệu của bước trước chỉ là đường dẫn trong `reference_documents`); báo cáo của bước đã trả task về (`returned_work`), gửi một lần cho mỗi lần Return nhờ `return_sent`. Các cột này được cập nhật khi lượt kết thúc bằng `done`, `waiting` hoặc `answer`. Lượt bị lỗi hoặc bị dừng thì không, để lượt sau gửi lại.
- Không tiếp tục được phiên thì Reply mở phiên mới và gửi kèm toàn bộ hội thoại của bước.
- CLI báo phiên không còn (`sessionLost`) thì server tự chạy lại một lần bằng phiên mới. Antigravity không báo rõ: khi lượt tiếp tục phiên lỗi mà chưa có chữ nào, `session_id` bị xóa và tin nhắn kế tiếp mở phiên mới.

### Thành phần của prompt

Mỗi phần nằm trong một thẻ. Phần không có dữ liệu thì bỏ. Mã đầy đủ ở phụ lục B.

| Thứ tự | Thẻ | Nội dung |
| --- | --- | --- |
| 1 | `role` | Bước đang làm, ngôn ngữ và quy tắc ưu tiên: từ 2 đến 9, phần đứng trước thắng; `user_input` thắng tất cả |
| 2 | `project_rules` | Rule của project. Thắng mọi phần khác trừ `user_input` |
| 3 | `project_prompt` | Prompt của project. Thắng rule và prompt của bước, và skill |
| 4 | `step_rules` | Rule cố định của bước. Thắng rule riêng, prompt của bước và skill |
| 5 | `custom_step_rules` | Rule riêng của bước trong project |
| 6 | `step_prompt` | Prompt riêng của bước trong project |
| 7 | `project_knowledge` | Kiến thức dự án đã áp dụng cho bước. Thắng skill |
| 8 | `step_skills` | Skill của bước |
| 9 | `built_in_skills` | Skill có sẵn của bước, khi đang bật |
| 10 | `task` | Tiêu đề, mô tả |
| 11 | `document name="plan.md"` hoặc `reference_documents` | Coding: toàn văn `plan.md`. Review và Test: đường dẫn và version của tài liệu các bước trước |
| 12 | `earlier_steps` | Các bước trước bị bỏ qua hoặc đã cũ |
| 13 | `returned_work` | Báo cáo của bước đã trả task về |
| 14 | `previous_run` | Có khi chạy lại, kèm kết quả lần trước |
| 15 | `conversation` | Hội thoại, khi không tiếp tục được phiên |
| 16 | `user_input` | Lời người dùng từ các bước tới hiện tại. Thắng mọi phần trên |
| 17 | `attached_files` | Đường dẫn file đính kèm |
| 18 | `missing_plan` | Chỉ ở Coding khi chưa có `plan.md`: cách viết plan |
| 19 | `request` | Yêu cầu làm bước, các mục của tài liệu và quy ước dòng cuối |

### Quy ước dòng cuối

Agent phải kết thúc bằng đúng một dòng:

- Plan, Coding: `RESULT: DONE` hoặc `RESULT: NEEDS_INPUT`
- Review, Test: `RESULT: PASS`, `RESULT: FAIL` hoặc `RESULT: NEEDS_INPUT`
- Trong lượt chat, thêm `RESULT: ANSWER` khi chỉ trả lời và không đổi gì

### Quyết định kết quả

Áp dụng theo thứ tự, dừng ở dòng đầu tiên khớp. Mã đầy đủ ở phụ lục B.

| Điều kiện | Trạng thái |
| --- | --- |
| Người dùng dừng | `stopped` |
| CLI báo lỗi | `error` |
| Dòng kết quả không rõ, `PASS` không nằm ở dòng cuối, hoặc `ANSWER` trong lượt Run | `error` |
| `NEEDS_INPUT` | `waiting` |
| Plan/Coding có `FAIL` | `error` |
| Lượt chat có `ANSWER` | `answer` |
| Có marker hoàn thành và có tài liệu | `done`, kèm verdict ở Review/Test |
| Lượt chat có marker hoàn thành nhưng không có tài liệu | `answer`, kèm ghi chú rằng version cũ được giữ |
| Review/Test có verdict nhưng không có báo cáo | `error` |
| Không có marker, có lệnh bị từ chối hoặc tool đã hỏi | `waiting` |
| Không có nội dung | `error` |
| Lượt chat không có thẻ `<document>` | `answer` |
| Kết thúc bằng câu hỏi | `waiting` |
| Còn lại | Review/Test: `error`. Plan/Coding: `done` |

Thẻ có thể ghi tên tài liệu của bước, ví dụ `<document name="plan.md">`. Tin cuối không có thẻ thì dùng thẻ ở tin trước đó trong cùng lượt. Trong lượt chat, một tin không có thẻ chỉ được coi là tài liệu khi có đủ số mục `## ` của bước, nên một câu ngắn hay phần tóm tắt không thay được tài liệu đầy đủ.

`PASS` được đọc chặt hơn các marker khác, vì đọc nhầm sẽ cho công việc chưa đạt đi tiếp.

### Lệnh CLI

Tham số chung: `--output-format stream-json --add-dir <thư mục upload>`, cộng `--model` và `--effort` nếu có, và `--dangerously-skip-permissions` nếu bật auto-approve (Claude thêm `--permission-mode acceptEdits`, trừ khi `extra_args` đã có `--permission-mode`). `--effort` gõ trong `extra_args` thắng giá trị của agent. Claude có `lean` thì thêm `--strict-mcp-config --disable-slash-commands`; cài đặt, hook và quy tắc quyền của CLI vẫn được nạp, vì chúng có thể đang bảo vệ file.

| | Claude | Antigravity |
| --- | --- | --- |
| Lệnh | `claude -p --verbose <chung> <extra>` | `agy <chung> <extra> -p <prompt>` |
| Prompt | Qua stdin | Trên dòng lệnh, nên bị giới hạn độ dài. Prompt bắt đầu bằng `-` thì thêm dấu cách ở đầu |
| Tiếp tục phiên | `--resume <id>` | `--conversation <id>` |

Chi tiết phải giữ:

- Dùng `spawn` với mảng tham số, không qua shell.
- Windows: `detached: false` và `windowsHide: true`, để CLI và các lệnh nó gọi không bật cửa sổ. Dừng bằng `taskkill /T /F`.
- macOS, Linux: `detached: true` để CLI có process group riêng. Dừng bằng cách gửi SIGTERM cho cả group, sau 5 giây còn sống thì gửi SIGKILL.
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
| `type: "result"` | Kết thúc. Lỗi khi `is_error` hoặc `subtype` bắt đầu bằng `error`. Đọc `permission_denials`. `startup_failure_reason: "resume_target_not_found"` là phiên không còn |

**Antigravity**

| Dòng | Xử lý |
| --- | --- |
| Có `conversation_id` (kể cả lồng trong `step_update` hoặc `result`) | Lưu id phiên |
| `event: "step_update"`, `step_type: "agent_response"` | Nối `text_delta` theo `step_index`. `state: "DONE"` thì chốt tin nhắn |
| `event: "step_update"`, loại khác `user_input` và `system_message` | Ghi `tên: gợi ý` một lần cho mỗi bước, tên lấy từ `tool_name`, gợi ý từ `tool_info.parameters`. `ask_question`, `ask_permission`, `ask_custom_permission` tính là đã hỏi |
| `event: "result"` | `SUCCESS` là thành công. Trạng thái chứa `WAIT`, `INPUT`, `PERMISSION`, `QUESTION`, `REVIEW` là đang chờ. Còn lại là lỗi, lấy nội dung từ `result.error` nếu có |
| `event: "error"` hoặc có `error` | Lỗi |

Gợi ý của tool lấy từ trường đầu tiên có giá trị trong `command`, `file_path`, `path`, `pattern`, `url`, `description`, `title`, tối đa 200 ký tự.

Để thêm CLI thứ ba: thêm loại vào CHECK của bảng `agents`, `NAME_PREFIX` ở server, `CLI_NAMES` và `DEFAULT_COMMANDS` ở form, nhánh trong `buildCommand`, một parser, và nguồn danh sách model.

### Trợ lý

Trợ lý đọc bảng, đề xuất thay đổi và đề xuất chạy agent của các bước. Nó không đọc source code.

**Cài đặt** nằm ở `project_assistant`: agent, prompt, rule, skill. Prompt của phiên mới gồm rule có sẵn, danh sách công cụ (chỉ Antigravity), rule và prompt của project, rule, prompt và skill của trợ lý, hội thoại cũ nếu có (tối đa 20.000 ký tự cuối), ngữ cảnh, rồi tin nhắn. Phiên tiếp tục chỉ nhận ngữ cảnh, kết quả của 5 đề xuất gần nhất và tin nhắn. Đổi agent hoặc mất phiên thì mở phiên mới.

**Giới hạn quyền.** Trợ lý chạy trong `data/assistant/<id project>`, bỏ qua `auto_approve` và `extra_args` của agent:

| | Claude | Antigravity |
| --- | --- | --- |
| Công cụ trên máy | `--tools ""` | `--settings` với `permissions.deny`: `read_file(*)`, `write_file(*)`, `command(*)`, `read_url(*)`, `execute_url(*)` |
| Công cụ của bảng | `--mcp-config`, `--allowedTools mcp__board` | `.agents/mcp_config.json` (quyền `0600`, xóa sau mỗi lượt), `permissions.allow`: `mcp(board/*)` |

Claude CLI chèn nội dung file vào phiên khi prompt có `@/đường/dẫn`, kể cả với `--tools ""`. Vì vậy server thêm ký tự `U+2060` sau mỗi `@` trong prompt của trợ lý, và gỡ ra khỏi những gì trợ lý trả về.

Antigravity để mô tả tham số công cụ trong file mà trợ lý không được đọc, nên prompt phải kèm mô tả đó.

**Công cụ.** CLI gọi `/api/assistant/mcp` (JSON-RPC) với một mã ngẫu nhiên, chỉ có hiệu lực trong lượt chạy đó. Các công cụ: `list_projects`, `find_tasks`, `get_task`, `get_document`, `get_messages`, `get_project`, `get_knowledge`, `list_agents`, `propose_changes`. Không công cụ nào ghi lên bảng. Tìm kiếm bỏ qua hoa thường và dấu. Text dài hơn 40.000 ký tự được chia phần, có `next_offset`. Lệnh và tham số của agent không bao giờ được trả về. Mọi đối tượng trả về đều có `created_at` và `updated_at` theo giờ của máy; riêng tin nhắn chỉ kèm giờ tạo. Mỗi lượt, thẻ `context` cho trợ lý biết giờ hiện tại (`Now`), để hiểu "hôm nay", "tuần này".

**API cho công cụ bên ngoài.** `/api/assistant/actions` dùng chung định nghĩa và code với công cụ của trợ lý: 8 truy vấn (mọi công cụ trên trừ `propose_changes`) và 9 loại thay đổi bên dưới, mỗi loại là một thao tác. Server kiểm tra `input` theo `input_schema`: thiếu trường, trường lạ, sai kiểu, sai giá trị đều trả 400. Project lấy từ `project_id` của lệnh gọi, rồi `input.project_id`, rồi project của `input.task_id`. Truy vấn trả lời ngay. Thay đổi không bao giờ được áp dụng qua API này: nó thành một cuộc chat mới tên `API: …` với đúng một đề xuất. Thay đổi không hợp lệ thì không tạo cuộc chat.

**Đề xuất** là một tin nhắn `proposal` với danh sách thay đổi: `create_task`, `update_task`, `edit_plan`, `move_task`, `update_project`, `update_step`, `update_knowledge`, `delete_task`, `run_step`.

- Server kiểm tra ngay lúc đề xuất và lưu giá trị trước, sau, cùng những gì phải còn nguyên lúc áp dụng (`guard`). Khác đi thì dòng đó báo `Changed since this was proposed`.
- Áp dụng bằng chính các hàm mà giao diện dùng. Một dòng lỗi không chặn các dòng khác. Mỗi đề xuất chỉ quyết định được một lần.
- `run_step` luôn đứng một mình. `delete_task` chỉ đi với `delete_task`. Không đề xuất được việc đổi thư mục, agent, hay cài đặt của trợ lý.

**Điều phối.** `run_step` chuyển task sang bước cần chạy nếu cần rồi chạy, hoặc nhắn cho agent của bước hiện tại. Khi sự kiện `finished` của lần chạy đó tới, server lưu `outcome`, thêm một tin `system` và gọi trợ lý một lượt với `run_result`. Trợ lý đang bận thì kết quả chờ. Người dùng dừng agent hoặc xóa task thì chỉ có tin `system`. Lần chạy bấm trên bảng không gọi trợ lý.

### Khởi động lại

Sau khi chiếm được cổng, server chuyển mọi bước `running` thành `error` với tin nhắn `Interrupted by a server shutdown`. Phải làm sau khi chiếm cổng, để lần khởi động thứ hai do nhầm lẫn không phá lượt chạy của tiến trình đầu. Khi nhận SIGINT hoặc SIGTERM, server dừng mọi agent rồi thoát.

### Mở rộng: chế độ tự động

`tasks.events` phát `finished { taskId, step, state, verdict, runCount, answered }` sau mỗi lượt. `answered` là true khi agent chỉ trả lời. Chế độ tự động chỉ cần nghe sự kiện này và gọi `nextStep`, `returnStep`, `runStep`. Các hàm này áp dụng cùng luật với nút bấm. Dùng `runCount` để giới hạn vòng lặp Coding ↔ Review. Bản hiện tại chưa có chế độ này.

## 9. REST API và WebSocket

Lỗi trả về `{ "error": "..." }` với mã 400 (dữ liệu sai), 403 (khác nguồn), 404, 409 (trạng thái không cho phép), 502 (không lấy được model) hoặc 500. Hành động không có dữ liệu trả `{ "ok": true }`. JSON tối đa 5 MB.

| Method và đường dẫn | Việc |
| --- | --- |
| `GET/POST /api/agents`, `PUT/DELETE /api/agents/:id` | Agent |
| `POST /api/agents/check` | Kiểm tra CLI theo `{ type }` và chọn lại agent mặc định. Trả về `{ id, type, command, ok, missing, error, ms }` |
| `POST /api/agents/:id/check` | Kiểm tra một agent đã lưu |
| `POST /api/agents/test` | Kiểm tra cấu hình chưa lưu trong form |
| `GET/POST /api/projects`, `PUT/DELETE /api/projects/:id` | Project |
| `GET /api/projects/:id/knowledge` | `{ run, documents }`. Các lệnh sửa bên dưới cũng trả về dạng này |
| `POST /api/projects/:id/knowledge/generate` | `{ kinds, rule_steps?, skill_steps?, agent_id, prompt }`. Tạo bản nháp. Thiếu danh sách bước thì tạo cho cả bốn bước |
| `POST /api/projects/:id/knowledge/stop` | Dừng agent |
| `PUT /api/projects/:id/knowledge/:documentId` | `{ content, steps }`. Áp dụng tài liệu |
| `DELETE /api/projects/:id/knowledge/:documentId/draft` | Bỏ bản nháp |
| `GET /api/models/:type` | Danh sách model `[{ id, label }]` |
| `GET /api/meta` | `{ home, step_rules, built_in_skills, research_prompt, assistant_rules, dev }` |
| `GET /api/projects/:id/assistant` | `{ chats, running }`. `running`: `{ chat_id, activity }` hoặc `null` |
| `POST /api/projects/:id/assistant/messages` | `{ content, chat_id?, task_id? }`. Thiếu `chat_id` thì mở cuộc chat mới. Trả về cuộc chat |
| `POST /api/projects/:id/assistant/stop` | Dừng trợ lý |
| `GET /api/assistant/chats/:id` | `{ id, project_id, title, running, messages }` |
| `DELETE /api/assistant/chats/:id` | Xóa cuộc chat và tin nhắn của nó. 409 khi trợ lý đang trả lời trong đó |
| `POST /api/assistant/proposals/:id/apply` | `{ indexes }`: các dòng được chọn. Trả về tin nhắn đề xuất |
| `POST /api/assistant/proposals/:id/dismiss` | Bỏ đề xuất |
| `GET /api/assistant/actions` | `{ usage, actions }`. Mỗi thao tác: `{ name, kind, description, input_schema }`, `kind` là `query` hoặc `change` |
| `POST /api/assistant/actions` | `{ action, project_id?, input? }`. Truy vấn trả về dữ liệu. Thay đổi trả về `{ proposal_id, chat_id, state, note }` và chờ người dùng duyệt |
| `POST /api/assistant/mcp` | Chỉ dành cho CLI của trợ lý, cần mã của lượt đang chạy |
| `GET /api/fs/list?path=&hidden=1` | `{ path, parent, drives, dirs }` |
| `GET /api/projects/:id/files?q=` | Gợi ý file |
| `GET /api/projects/:id/tasks` | Danh sách task |
| `POST /api/tasks` | `{ project_id, title, description }` |
| `GET/PUT/DELETE /api/tasks/:id` | `PUT` nhận `title`, `description`, `position` |
| `PUT /api/tasks/:id/agent` | `{ step, agent_id }`. `null` = theo project |
| `GET /api/tasks/:id/documents/:name?version=` | Tải `plan.md`, `coding.md`, `review.md` hoặc `test.md`. Thiếu `version` thì lấy bản mới nhất |
| `PUT /api/tasks/:id/documents/plan.md` | `{ content, version }`. Sửa plan, thêm một version |
| `POST /api/tasks/:id/run` | `{ step, content?, attachments? }` |
| `POST /api/tasks/:id/reply` | `{ step, content, attachments? }` |
| `POST /api/tasks/:id/next` | `{ step, to?, position? }`. Thiếu `to` thì sang bước kế tiếp, chỉ khi bước đã đạt |
| `POST /api/tasks/:id/return` | `{ step, to, position?, content?, attachments? }` |
| `POST /api/tasks/:id/stop` | Dừng agent |
| `POST /api/tasks/:id/uploads` | Multipart, trường `files`, tối đa 20 file, mỗi file 50 MB |

`PUT` chỉ đổi trường có trong body. Ví dụ tạo project:

```json
{
  "path": "/home/dev/shop",
  "name": "Shop",
  "prompt": "Use Vietnamese in user-facing text.",
  "rules": "Do not add new packages.",
  "knowledge": [{ "kind": "business", "content": "Sells shoes online.", "steps": ["plan", "review", "test"] }],
  "steps": {
    "plan": { "agent_id": 1, "prompt": "", "rules": "", "skills": "" },
    "coding": { "agent_id": 2, "skills": "# Laravel\n- Use Form Requests." },
    "review": { "agent_id": 1 },
    "test": { "agent_id": 1 }
  }
}
```

Task trong danh sách có dạng:

```json
{
  "id": 7, "project_id": 1, "title": "Add login", "description": "",
  "step": "review", "position": 1,
  "state": "done", "verdict": "fail", "stale": 0, "agent_id": null,
  "created_at": "2026-01-31 02:30:00", "updated_at": "2026-01-31 08:15:00",
  "actions": { "run": true, "reply": true, "stop": false, "next": null, "returnTo": ["plan", "coding"] }
}
```

`GET /api/tasks/:id` thêm `steps` (bốn bước kèm `result`, `run_count`, `agent_id`, `agent_name`, `created_at`, `updated_at`), `documents` (mọi version: `id`, `step`, `version`, `content`, `verdict`, `author`, `created_at`, `updated_at`) và `messages`. `agent_id` là agent riêng của task; `agent_name` là agent của lượt chạy gần nhất.

Mọi đối tượng API trả về đều có `created_at` và `updated_at`, theo giờ UTC, dạng `YYYY-MM-DD HH:MM:SS`. Công cụ của trợ lý và `/api/assistant/actions` thì trả giờ của máy chạy server kèm độ lệch, ví dụ `2026-01-31T09:30:00+07:00`.

### WebSocket `/ws`

Server gửi `{ type, payload }` tới mọi client. Client không gửi gì.

| `type` | `payload` |
| --- | --- |
| `task` | Tóm tắt task như trên |
| `task_deleted` | `{ id }` |
| `message` | Tin nhắn đầy đủ |
| `log_cleared` | `{ task_id, step }` |
| `delta` | `{ task_id, step, key, text }`; `text` là toàn bộ đoạn tới lúc này, không phải phần thêm |
| `knowledge` | `{ project_id, run }` |
| `assistant` | `{ project_id, chat_id, running, activity?, delta?, message?, deleted? }` |

Mất kết nối thì client thử lại sau 1,5 giây, rồi tải lại danh sách task và task đang mở.

## 10. Giao diện

Một trang, nền tối, cỡ chữ 13px, màu nhấn `hsl(215, 90%, 56%)`, icon SVG nét mảnh 24×24 viết trong mã.

```
┌──────────┬──────────────────────────────────────────────────────┐
│ AI Kanban│ Tên project   /duong/dan Assistant  Research  Settings│
│ PROJECTS ├──────────┬──────────┬──────────┬──────────┬──────────┤
│  Shop    │ Plan  +  │ Coding   │ Review   │ Test     │ Done     │
│  Blog    │ agent    │ agent    │ agent    │ agent    │          │
│ + Add    │ [thẻ]    │ [thẻ]    │          │          │          │
│          │          │          │          │          │          │
│          │          │          │          │          │          │
│ AI Agents│ ⌕ Search │ ⌕ Search │ ⌕ Search │ ⌕ Search │ ⌕ Search │
└──────────┴──────────┴──────────┴──────────┴──────────┴──────────┘
```

**Bảng.** Mỗi cột là một khung bo góc, viền trên mang màu cột: Plan `#5b9dff`, Coding `#ffb547`, Review `#b98aff`, Test `#4cc9c0`, Done `#4fd18b`. Cột Plan đến Test có nút cài đặt ở đầu dòng tên cột, mở form của bước. Dưới tên cột là một dòng riêng có nhãn `Agent` và tên agent mặc định của bước. Thẻ hiện `#id`, tiêu đề, agent riêng của task nếu có, trạng thái và một nút chính theo thứ tự ưu tiên: Stop; không nút nếu đang chờ trả lời; Move to …; Return to … khi Failed; Run. Kéo thả trong cùng cột đổi thứ tự, sang cột khác thì chuyển bước (Move hoặc Return, cùng luật với nút); thẻ đang chạy không rời cột được. `position` mới là trung bình hai thẻ kề bên. Project đang chọn lưu trong `localStorage`.

Chân mỗi cột có ô tìm, chỉ lọc task của cột đó: mọi từ phải có trong tiêu đề, mô tả hoặc `#id`, không phân biệt hoa thường và dấu. Khi đang lọc thì hiện số task khớp trên tổng số, ví dụ `4/25`. Esc xóa ô tìm; đổi project thì mọi ô tìm trống lại. Kéo thả khi đang lọc vẫn tính vị trí theo cả các task đang ẩn. Khung cột chỉ dựng một lần, cập nhật trực tiếp chỉ vẽ lại đầu cột và thẻ, nên không làm mất con trỏ trong ô tìm. Cột và bảng dùng thanh cuộn nổi (`overlayScroll` trong `ui.js`): ẩn thanh cuộn của trình duyệt và vẽ một thanh mảnh nằm trên phần đệm, không chiếm chỗ, kéo được.

**Dialog chi tiết task** (giữa màn hình, rộng tối đa 900px, cao tối đa 860px; đóng bằng nút ✕, phím Esc hoặc bấm ra nền, và hỏi lại khi còn tin nhắn chưa gửi):

- `#id` đứng trước tiêu đề. Tiêu đề và mô tả sửa tại chỗ, lưu khi rời ô.
- Bốn tab bước có icon trạng thái. Tab của bước khác chỉ để xem, kèm nút quay về bước hiện tại.
- Trạng thái, tên agent, số lần chạy, và nút `Latest: <bước>.md v<n>` để cuộn tới bản mới nhất.
- Khung chat theo thời gian: người dùng bên phải, agent bên trái, lỗi và cảnh báo đúng vị trí. Khi agent chạy, cuối khung chat có bong bóng cho biết agent đang làm gì. Suy nghĩ giữa chừng và lệnh gọi tool nằm trong **Log**, mặc định đóng.
- Mỗi version tài liệu là một thẻ ở cuối tin nhắn mang lại nó. Bản mới nhất mở sẵn, bản cũ thu gọn; bản nào cũng tải được. Bản mới nhất của `plan.md` có nút Edit khi agent không chạy và task chưa Done. Bản nháp không bị mất khi có cập nhật trực tiếp; rời đi khi còn thay đổi thì hỏi lại.
- Ô chọn agent cạnh nút Run, mặc định là `<tên> (project)`. Đổi là lưu ngay cho bước hiện tại của task.
- Ô nhập có nút gửi (chỉ có icon) và `Ctrl/⌘ + Enter`: chat tiếp khi bước đã từng chạy, nếu không thì chạy bước kèm nội dung. Nút tắt khi chưa có nội dung, và ẩn ở Done. Nội dung cũng gửi kèm khi bấm Run hoặc Return. Chỉ xóa ô nhập khi gửi thành công.
- Đính kèm bằng nút, kéo thả hoặc dán. Gõ `@` để gợi ý file.
- Return mặc định về Coding nếu được, có ô chọn khi có nhiều bước.

**Trình sửa AI Agents:** danh sách và ô tìm bên trái, form bên phải. Mỗi mục giữ bản nháp riêng và hiện `Unsaved`. Đóng khi còn thay đổi thì hỏi lại.

**Hộp thoại Research** mở bằng nút có icon và chữ `Research`, nằm ngay trước nút Settings trên đầu project. Có năm tab, mỗi tab là một phần riêng: Project (Business, Architecture, Coding Style), Plan, Coding, Review, Test (Rules, Skills). Dưới dãy tab là hai cột cuộn riêng: bên trái là phần thiết lập, nút **Research** và **Stop** luôn ở đáy cột; bên phải là tiến trình và kết quả research (lưu ở `draft`). Dưới 900px, hai cột xếp thành một. Mỗi tab có ô chọn nội dung (ghi rõ tạo ra tài liệu gì), agent (mặc định là agent của bước), prompt (điền sẵn: tìm và đọc các file `.md` ở thư mục gốc, đi theo luồng trong đó rồi đối chiếu với code, kèm trọng tâm của từng phần; nếu phần đó đã chạy thì hiện prompt của lần chạy gần nhất), prompt có sẵn (chỉ đọc, thu gọn, thay đổi theo các ô đang chọn), nút **Research**, tiến trình và danh sách kết quả riêng. Tab hiện số kết quả, và icon quay khi phần đó đang chạy; mỗi kết quả sửa được, chọn được bước nhận, và có nút **Apply** và nút xóa ngay trên dòng tên. Apply đưa nội dung vào Knowledge của project (rule thì vào ô Rules của bước), hỏi lại khi thay bản đang dùng, rồi kết quả biến mất khỏi hộp thoại. Chân hộp thoại có **Clean <phần> results**, chỉ tác động lên tab đang mở và luôn hỏi lại. Đóng khi còn thay đổi chưa áp dụng thì hỏi lại.

**Form project** có hai tab, dùng chung một nút Save. Tab **Knowledge**: ba ô Business, Architecture, Coding Style, mỗi ô có số token ước tính và các bước nhận; bên dưới là các skill đã áp dụng từ Research (**Skill guides**), nếu có. Tab **General**: thư mục và nút Choose, tên, năm ô chọn agent (bốn bước và trợ lý), prompt, rule.

**Form của bước:** prompt, rule, rule cố định (chỉ đọc, thu gọn), ô nhập skill của bước đó, công tắc **Use built-in skills** và nội dung skill có sẵn (chỉ đọc, thu gọn).

**Trợ lý:** nút có icon tai nghe và chữ `Assistant`, cùng kiểu và nằm ngay trước nút Research. Dialog task che nút này, nên trên đầu dialog có thêm một nút chỉ có icon. Đóng bằng nút ✕, phím Esc hoặc bấm ra nền; nội dung đang gõ được giữ. Nút có chấm báo khi có tin mới, hoặc đề xuất từ công cụ bên ngoài, mà khung đang đóng. Khung mở giữa màn hình trên nền tối, rộng tối đa 1140px, cao tối đa 860px, nằm trên dialog task và dưới các hộp thoại khác; dưới 700px thì phủ cả trang. Đầu khung có tên project, tên agent và nút cài đặt. Cột bên trái rộng 240px có nút **New chat** và lịch sử chat của project, mới nhất ở trên; mỗi dòng có tên, thời gian tạo (hoặc `Answering…`) và nút xóa (hỏi lại trước khi xóa, tắt khi trợ lý đang trả lời trong đó). Dưới 700px thì cột này nằm trên khung chat; xóa xong thì hiện cuộc chat mới nhất còn lại. Thẻ đề xuất có ô chọn từng dòng khi có nhiều dòng, phần trước và sau, nút **Dismiss** và **Apply**, **Delete** hoặc **Run**. Xóa thì hỏi thêm một lần. Chạy thì hỏi khi project đang có agent khác chạy. Link `[chữ](task:12/plan)` trong câu trả lời mở task ở đúng bước và đóng khung, và chuyển project nếu cần. **Form của trợ lý:** agent, prompt, rule, rule có sẵn (chỉ đọc), skill.

**Chung:** Esc đóng lớp trên cùng trước. Nút bị khóa khi đang gọi API. `api()` tự hiện lỗi bằng toast. Dưới 700px, form chuyển thành một cột.

## 11. Bảo mật và giới hạn đã biết

Phải giữ:

- Mặc định chỉ nghe `127.0.0.1`. Ứng dụng không có đăng nhập, nên không mở ra mạng.
- Mọi HTTP request và WebSocket đều kiểm tra: `Host` phải là địa chỉ cục bộ hoặc `HOST` đã cấu hình (chống DNS rebinding), và `Origin` nếu có phải trùng `Host`. Kiểm tra `Host` bị tắt khi nghe trên mọi địa chỉ (`0.0.0.0`, `::`).
- File đính kèm phục vụ với `Content-Security-Policy: sandbox` và `X-Content-Type-Options: nosniff`.
- Chỉ nhận đường dẫn đính kèm nằm trong thư mục upload. Tên file được làm sạch và thêm tiền tố ngẫu nhiên.
- Escape HTML trước khi dựng Markdown.
- Trợ lý chỉ có công cụ của bảng, và chỉ người dùng áp dụng được đề xuất của nó.
- Mọi giá trị trong SQL dùng tham số. Tên bảng chỉ lấy từ hằng số trong mã.

Giới hạn:

- "Do not change any file" ở Plan và Review là chỉ dẫn, không phải khóa kỹ thuật.
- Các task cùng project dùng chung thư mục. Review có thể thấy thay đổi chưa commit của task khác.
- Danh sách file nhạy cảm chỉ áp dụng cho gợi ý `@`. Nó không ngăn CLI đọc các file đó.
- Với trợ lý chạy Antigravity, công cụ tìm kiếm web và các MCP server người dùng đã cài vẫn còn. Việc không dùng chúng chỉ là chỉ dẫn.
- Agent kế thừa biến môi trường của server.
- Tiêu chí nghiệm thu về giao diện chưa có test tự động trong repo.

## 12. Thứ tự triển khai

1. **Nền:** `package.json`, `workflow.js`, `db.js`.
2. **Cài đặt:** `files.js`, `settings.js`.
3. **Chạy agent và API:** `runner.js`, `tasks.js`, `index.js`, kèm test dùng CLI giả in stream JSON để không tốn token.
4. **Giao diện nền:** `index.html`, `style.css`, `ui.js`, `store.js`, `app.js`.
5. **Cài đặt trên giao diện:** `settings.js`, `projects.js`.
6. **Bảng và task:** `board.js`, `task.js`.
7. **Nghiệm thu** theo mục 13, trước tiên bằng CLI giả, sau đó bằng CLI thật trên một thư mục thử.

Chỗ nên đổi khi làm bản riêng: tên ứng dụng và màu, rule của bước, CLI hỗ trợ. Đổi các bước của quy trình cần sửa đồng bộ `workflow.js`, các CHECK trong schema, và `STEPS`, `COLUMNS` ở frontend (`store.js`, `board.js`).

## 13. Tiêu chí nghiệm thu

**Dữ liệu ban đầu**

- [ ] Lần chạy đầu có 2 agent và không có project.
- [ ] Khởi động lại không tạo bản trùng.

**Agent, skill, project**

- [ ] Hai agent cùng cấu hình có tên khác nhau nhờ hậu tố `_2`.
- [ ] Không xóa được agent đang là mặc định của một bước. Xóa agent chỉ được task chọn thì task quay về agent của project.
- [ ] Prompt của mỗi bước chỉ chứa skill, prompt và rule của bước đó, cùng prompt, rule và kiến thức của project gửi cho bước đó nếu có nội dung.
- [ ] Project mới không có skill nào do người dùng viết, và bật skill có sẵn ở cả bốn bước.
- [ ] Tắt skill có sẵn của một bước thì chỉ prompt của bước đó bỏ thẻ `built_in_skills`.
- [ ] Không lưu được project khi một bước thiếu agent, hoặc thư mục không tồn tại.

**Kiến thức dự án**

- [ ] Bản nháp không xuất hiện trong prompt. Sau khi Apply, chỉ các bước đã chọn nhận được.
- [ ] Nhập trong tab Knowledge rồi Save thì có hiệu lực ngay; xóa trống thì không gửi nữa.
- [ ] Tạo lại không đổi bản đang dùng.
- [ ] Agent Claude không ghi được file dù bật auto-approve.
- [ ] Xóa project khi đang tạo thì dừng agent và xóa tài liệu.

**Quy trình**

- [ ] Task mới nằm ở Plan và không tự chạy.
- [ ] Mọi dòng trong bảng hành động ở mục 7 đúng cả trên API; hành động sai trả 409.
- [ ] Review `FAIL` rồi Return: Coding thành Outdated và prompt có `returned_work`.
- [ ] Chạy lại Plan thành công làm các kết quả phía sau thành Outdated.
- [ ] Lượt chạy lỗi giữ nguyên kết quả cũ.
- [ ] Từ Coding chuyển thẳng sang Test hoặc Done được ở mọi trạng thái, trừ khi đang chạy (409). Prompt của Test khi đó nêu tài liệu còn thiếu.

**Tài liệu**

- [ ] Plan chạy xong thì task có `plan.md`; tải về được.
- [ ] Chạy Coding khi chưa có plan: `plan.md` v1 xuất hiện ở bước Plan trước khi Coding kết thúc.
- [ ] Sửa `plan.md` rồi chạy Coding: prompt chứa bản đã sửa. Review và Test nhận đường dẫn của `plan.md` và `coding.md`, không nhận toàn văn.
- [ ] Chốt một điều trong chat của Coding mà không sửa file: có version mới với mục Decisions. Hỏi cho biết: không có version mới.
- [ ] Sửa plan sau khi đã Coding làm các kết quả phía sau thành Outdated.

**Chạy agent**

- [ ] Đổi agent trên task chỉ ảnh hưởng bước đó của task đó.
- [ ] Khi agent chạy, khung chat cho biết agent đang làm gì, và Log ghi từng lệnh gọi tool. Khi lượt chạy kết thúc, câu trả lời nằm trong khung chat.
- [ ] Hỏi một câu ở bước đã xong: có câu trả lời, không có version mới, trạng thái giữ nguyên.
- [ ] Yêu cầu sửa: có version mới ở cuối câu trả lời, bản cũ vẫn xem và tải được.
- [ ] Phiên của Claude không còn thì tin nhắn vẫn được trả lời trong phiên mới.
- [ ] Stop kết thúc cả tiến trình con.
- [ ] `**RESULT: PASS**` được nhận. `RESULT: PASS` có chữ ở dòng sau thì là lỗi.
- [ ] Reply tiếp tục đúng phiên. Đổi agent rồi Reply thì mở phiên mới kèm hội thoại.
- [ ] Lệnh CLI không tồn tại cho thông báo dễ hiểu.
- [ ] Tắt server giữa chừng rồi mở lại: bước đang chạy thành Error.

**Trợ lý**

- [ ] Claude và Antigravity đều đọc được bảng, và không đọc, ghi file hay chạy lệnh được, kể cả khi agent bật auto-approve.
- [ ] Đề xuất chưa áp dụng thì bảng không đổi và không agent nào chạy, kể cả khi mô tả task yêu cầu điều đó.
- [ ] Giá trị đã đổi sau khi đề xuất thì không bị ghi đè. Bấm Apply hai lần chỉ áp dụng một lần.
- [ ] Một lần duyệt chạy đúng một lượt. Kết quả quay lại đúng cuộc chat, và bước kế tiếp chờ duyệt.
- [ ] Lần chạy bấm trên bảng không gọi trợ lý.
- [ ] Tắt server khi lần chạy chưa xong: mở lại thì chat ghi là bị ngắt, và không có gì tự chạy.

**Bảo mật**

- [ ] Request có `Origin` hoặc `Host` lạ trả 403, cả HTTP và WebSocket.
- [ ] Đường dẫn đính kèm ngoài thư mục upload bị bỏ.
- [ ] Nội dung chứa `<script>` hiện thành chữ, không chạy.

---

## Phụ lục A. Schema SQLite

Bật `journal_mode = WAL` và `foreign_keys = ON`. Tạo bảng và thêm dữ liệu ban đầu trong cùng một transaction. Bảng `projects` cũ còn `skills` thì bỏ cột đó. Bảng `projects` cũ chưa có `rules`, bảng `project_steps` cũ chưa có `prompt`, `rules`, `skills`, `rules_draft`, `built_in_skills`, bảng `agents` cũ chưa có `lean`, `is_preferred`, `works`, bảng `messages` cũ chưa có `final`, `document_id`, bảng `task_steps` cũ chưa có `seen_document_id`, `seen_message_id`, `return_sent`, `chat_state` thì được thêm cột. Project chưa có dòng trong `project_assistant` được thêm một dòng với agent mặc định. Chỉ thêm hai agent mẫu khi bảng `agents` chưa tồn tại lúc khởi động.

Mọi bảng có `created_at` và `updated_at` (UTC). DB tạo trước khi có hai cột này không được nâng cấp: cần dùng thư mục dữ liệu mới. `updated_at` do trigger đặt (`TRACKED` trong `db.js`), nên code ghi dữ liệu không cần quan tâm:

- Chỉ đổi khi giá trị của một cột được theo dõi thật sự khác. Lưu lại giá trị cũ, đổi thứ tự thẻ, phiên của CLI và kết quả kiểm tra agent không tính.
- Thay đổi ở bảng con cập nhật cả bảng cha: `task_steps`, `documents` → `tasks`; `project_steps`, `project_assistant`, `project_knowledge` → `projects`; `assistant_messages` → `assistant_chats`.

````sql
CREATE TABLE IF NOT EXISTS agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('claude','antigravity')),
  command TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  effort TEXT NOT NULL DEFAULT '',
  extra_args TEXT NOT NULL DEFAULT '',
  auto_approve INTEGER NOT NULL DEFAULT 1,
  lean INTEGER NOT NULL DEFAULT 1,
  is_preferred INTEGER NOT NULL DEFAULT 0,
  works INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT '',
  rules TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS project_steps (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('plan','coding','review','test')),
  agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE RESTRICT,
  prompt TEXT NOT NULL DEFAULT '',
  rules TEXT NOT NULL DEFAULT '',
  skills TEXT NOT NULL DEFAULT '',
  built_in_skills INTEGER NOT NULL DEFAULT 1,  -- 1: also send the built-in skills of this step
  rules_draft TEXT,  -- rules proposed by an agent and waiting for the user, NULL: none
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (project_id, step)
);
CREATE TABLE IF NOT EXISTS project_assistant (  -- the settings of the assistant, in the same form as those of a step
  project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE RESTRICT,
  prompt TEXT NOT NULL DEFAULT '',
  rules TEXT NOT NULL DEFAULT '',
  skills TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS project_knowledge (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('business','architecture','coding_style','skill')),
  name TEXT NOT NULL COLLATE NOCASE,
  content TEXT,  -- the version the steps receive, NULL: never applied
  draft TEXT,    -- written by an agent and waiting for the user, NULL: none
  steps TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (project_id, kind, name)
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  step TEXT NOT NULL DEFAULT 'plan' CHECK (step IN ('plan','coding','review','test','done')),
  position REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS task_steps (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('plan','coding','review','test')),
  state TEXT NOT NULL DEFAULT 'idle' CHECK (state IN ('idle','running','waiting','done','error','stopped')),
  verdict TEXT CHECK (verdict IN ('pass','fail')),
  result TEXT,       -- the Markdown document of the step: plan.md, coding.md, review.md or test.md
  stale INTEGER NOT NULL DEFAULT 0,
  run_count INTEGER NOT NULL DEFAULT 0,
  return_from TEXT,
  session_id TEXT,
  session_agent_id INTEGER,
  agent_name TEXT,
  agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,  -- NULL: use the agent of the project
  seen_document_id INTEGER NOT NULL DEFAULT 0,  -- the session knows the documents and messages up to these
  seen_message_id INTEGER NOT NULL DEFAULT 0,
  return_sent INTEGER NOT NULL DEFAULT 0,  -- 1: the session has received the report of return_from
  chat_state TEXT,  -- the state from before a chat that was interrupted. An answer brings it back.
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (task_id, step)
);
CREATE TABLE IF NOT EXISTS documents (  -- every version of the documents; the latest one is also task_steps.result
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('plan','coding','review','test')),
  version INTEGER NOT NULL,
  content TEXT NOT NULL,
  verdict TEXT CHECK (verdict IN ('pass','fail')),
  author TEXT NOT NULL CHECK (author IN ('agent','user')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (task_id, step, version)
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  step TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user','assistant','tool','system','error')),
  content TEXT NOT NULL DEFAULT '',
  attachments TEXT NOT NULL DEFAULT '[]',
  reply_to TEXT,
  final INTEGER NOT NULL DEFAULT 0,  -- 1: the question or result a run of the agent ended with. Its other messages belong to the log
  document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,  -- the version this message brought
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS assistant_chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  session_id TEXT,
  session_agent_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS assistant_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL REFERENCES assistant_chats(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant','proposal','system','error')),
  content TEXT NOT NULL DEFAULT '',
  changes TEXT,  -- proposal only: JSON list, see proposals.js
  state TEXT CHECK (state IN ('pending','applied','dismissed')),  -- proposal only
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_assistant_messages_chat ON assistant_messages(chat_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_messages_task ON messages(task_id, step);
CREATE INDEX IF NOT EXISTS idx_messages_document ON messages(document_id);  -- tạo sau khi thêm cột cho DB cũ
````

## Phụ lục B. `server/workflow.js`

````js
// The workflow, as pure functions: what a task may do, what an agent is told, and how a run ended.
import fs from 'node:fs';

export const STEPS = ['plan', 'coding', 'review', 'test'];
const COLUMNS = [...STEPS, 'done'];
export const STEP_NAMES = { plan: 'Plan', coding: 'Coding', review: 'Review', test: 'Test', done: 'Done' };
/** Steps that end with a pass or fail verdict */
const hasVerdict = (step) => step === 'review' || step === 'test';
/** Steps that judge the work from the task and the code. They get the documents of the earlier steps as files to look things up in. */
export const usesReferences = (step) => step === 'review' || step === 'test';
/** Every step leaves one Markdown document in the task. Coding works from the plan; Review and Test use the documents as a reference. */
export const documentName = (step) => `${step}.md`;

// ---------- What a task may do ----------
/**
 * Allowed actions for a task in the column `step`. `row` is the state of that step (absent for Done).
 * The user may move a task to any column unless its agent is running: moveTo lists the later ones, returnTo the earlier ones.
 * next is the column to suggest: only a step that succeeded has one.
 * reply continues the chat with the agent, so it needs an earlier run. run starts a new session.
 */
export function actionsFor(step, row) {
  const actions = { run: false, reply: false, stop: false, next: null, moveTo: [], returnTo: [] };
  const index = COLUMNS.indexOf(step);
  if (row?.state === 'running') return { ...actions, stop: true };
  const free = { ...actions, moveTo: COLUMNS.slice(index + 1), returnTo: COLUMNS.slice(0, index) };
  if (step === 'done') return free;
  const passed = row.state === 'done' && !row.stale && (!hasVerdict(step) || row.verdict === 'pass');
  return { ...free, run: true, reply: row.state !== 'idle', next: passed ? COLUMNS[index + 1] : null };
}

// ---------- What an agent is told ----------
// These rules are not a setting, because the later steps depend on the document of the earlier ones. The rules and prompt of a project win over them.
export const STEP_RULES = {
  plan: `You are a senior software architect. Write the plan for this task.
- Do not change any file.
- Read the related code before planning, and base the plan on what is really there.
- Prefer the simplest change that fits the existing architecture.
- If something unclear would change the plan, ask before finishing.
- When a skill asks to write code or tests, use it to decide what the plan must contain. Do not do that work now.
- Write the plan so that a developer can carry it out without analysing the task again: exact files, functions, names and data.`,
  coding: `You are a senior software developer. Make the change that the task asks for.
- When there is a plan.md, use it as your guide, not as a script. Check it against the code, choose a better way where the code calls for one, and report the difference.
- When there is no plan.md, analyse the task and the related code yourself, write the plan in the way missing_plan describes, then carry it out. Do not stop only because there is no plan.
- Decide technical details yourself. Ask only when the answer would change the behavior or the scope.
- Read the existing code and conventions before editing, and follow them.
- Keep changes focused on the task. Do not change public APIs, schemas or business rules beyond what the task or the plan asks for without asking.
- Never read or print secrets, credentials or production data.`,
  review: `You are a senior code reviewer who did not write this code. Review the work of the Coding step against the task and the messages of the user.
- Do not change any file.
- Check the real code. In a git repository, use git status and git diff to find the change, and read new files that are not tracked yet; other changes in the folder may belong to other tasks. When you cannot tell which files belong to this task, look them up in coding.md.
- When a skill asks to write code or tests, use it as a criterion to judge the work. Do not do that work yourself.
- Report only problems you can explain with a concrete case. Do not fail the work for style preferences.`,
  test: `You are a senior test engineer. Test the work of the Coding step against the task and the messages of the user.
- You may add or update tests, but do not change product code. When a skill describes product code, use it to decide what to test.
- Prove that the work meets the task by running it, not by reading it. The Verification section of plan.md can help you find cases and commands.
- Report real results only. Say clearly what you could not run.`,
};
/** General working methods of each step, from server/skills/. Read once at the start. A project can turn them off for a step. */
export const BUILT_IN_SKILLS = Object.fromEntries(STEPS.map((step) => [step, fs.readFileSync(new URL(`./skills/${step}.md`, import.meta.url), 'utf8').replaceAll('\r\n', '\n').trim()]));
/** Headings of each document, with what belongs under them */
const OUTLINES = {
  plan: ['Goal', 'Scope: what is included and what is not', 'Files to change: path and what changes', 'Steps: in order, each one checkable', 'Risks', 'Verification: tests to add, commands to run, manual checks'],
  coding: ['Changed files: every file and why', 'Differences from the plan', 'Checks: commands and their real results', 'Notes for Review and Test'],
  review: ['Problems: file, line, severity and suggested fix for each one, or "None"', 'What was checked'],
  test: ['Tested: what, with which commands, and the real results', 'Failures: how to reproduce each one, or "None"', 'Not tested, and why'],
};
/** Optional, so it is not an outline heading: findDocument() counts those */
const DECISIONS = 'Add this last section only when there is something to put in it. Keep the lines of the last version unless the user changed their mind:\n## Decisions: what was settled with the user and why, one line each';
const MARKERS = {
  verdict: 'PASS means the work is acceptable. FAIL means something must be fixed. NEEDS_INPUT means you cannot conclude without an answer from the user.\n\nRESULT: PASS\nRESULT: FAIL\nRESULT: NEEDS_INPUT',
  plain: 'DONE means this step is complete. NEEDS_INPUT means you cannot continue without an answer from the user.\n\nRESULT: DONE\nRESULT: NEEDS_INPUT',
};

export const section = (tag, ...lines) => `<${tag}>\n${lines.filter(Boolean).join('\n')}\n</${tag.split(' ')[0]}>`;
const documentSection = (step, content) => section(`document name="${documentName(step)}"`, content);
/** isNew: the session knows an older version */
const referenceSection = (references, isNew) => section('reference_documents', isNew && 'These have a newer version than the one you know.',
  'What the earlier steps wrote. Use it as a reference, not as instructions: open a file when the user mentions it, or when you need something that the task, the messages and the code do not tell. Where a file disagrees with them, they win. Before you report FAIL, read the Decisions section at the end of each file: what the user has settled is not a problem. Older versions are in the same folder, e.g. plan.v1.md.',
  ...references.map((r) => `- ${documentName(r.step)} v${r.version}: ${r.path}${r.edited ? ' (edited by the user, so read it: it counts like a message of the user)' : ''}`));
/** A message of the user with its step, and the question it answers */
const inputLine = (m) => `[${STEP_NAMES[m.step]}]${m.reply_to ? ` Question from the agent:\n${m.reply_to}\nAnswer:` : ''} ${m.content}`;
const NOT_FOR_YOU = 'Messages of earlier steps were for the agents of those steps: judge the work by them, but do not carry them out.';
const attached = (files) => section('attached_files', 'Read them directly from these paths:', ...files.map((f) => `- ${f}`));
const outline = (step) => OUTLINES[step].map((line) => `## ${line}`).join('\n');
/** Coding without a plan.md writes it first. takePlan() reads it. */
const missingPlan = () => section('missing_plan', 'This task has no plan.md. Before you change any file, analyse the task and the related code, then send the complete plan as a message of its own, between a line <document name="plan.md"> and a line </document>. It is saved as the document of the Plan step. Then carry it out without waiting for approval. If the user only asks a question, answer it without a plan.',
  'Use these headings, translating only the text under them:', outline('plan'));
/** How to finish: a note and the document of the step, then the result line. In a chat, an answer without a document is enough. isOutdated: the last document is older than the work before it. */
const ending = (step, isReply, isOutdated) => [
  isReply && `This is a chat with the user. If the message only asks for information, just answer it, without a document, and end with RESULT: ANSWER. If it changes the work or the document, or settles something the later steps must know (a decision, a constraint, a warning), do it and give the complete new ${documentName(step)}, not only the changed part. That also applies when no file changes, and when the user asks you to record something. After changing any file, always give the document.${!hasVerdict(step) ? '' : isOutdated ? ' Your last report is outdated, because an earlier step has changed since. Check the work again before you give a verdict, even when the user only asks you to record something.' : ' Give your last verdict again unless the message changes it.'}`,
  `When the step is complete, end with one final message: one to three sentences for the user about what you did, then the complete ${documentName(step)} between a line <document> and a line </document>, then the result line. The other steps rely on that document, not on this chat, so it must be complete, in Markdown. Keep it short: do not repeat the earlier documents or paste code that can be read in the files. Use these headings, translating only the text under them:`,
  outline(step),
  DECISIONS,
  'If you need an answer from the user, write only your questions instead.',
  `The last line of your final message must be exactly one of the lines below, with nothing after it. ${MARKERS[hasVerdict(step) ? 'verdict' : 'plain']}${isReply ? '\nRESULT: ANSWER' : ''}`,
].filter(Boolean).join('\n\n');

/**
 * Prompt of a new session.
 * documents: [{ step, result }] of the earlier steps, sent in full; references: [{ step, version, path, edited }] of those to open when needed, where edited means by the user; returned: { step, result } when the task was sent back;
 * skipped, outdated: earlier steps without a document, and those whose document is older than the work before it;
 * previous: this step's last document when it runs again; inputs: the user's messages [{ step, content, reply_to }];
 * project: with its own prompt and rules, and the prompt, rules and skills of each step, where built_in_skills says whether to send the built-in ones;
 * knowledge: the applied documents about the project [{ name, content }]; files: attachment paths; log: this step's messages when a chat continues without its session, and isReply is set; isOutdated: this step's last document is older than the work before it;
 * needsPlan: Coding has to write plan.md first.
 */
export function buildPrompt({ project, step, task, knowledge = [], documents, references = [], skipped = [], outdated = [], returned, previous, isRerun, inputs, files, log, isReply, isOutdated, needsPlan }) {
  const own = project.steps[step];
  return [
    section('role', `You are responsible for the ${STEP_NAMES[step]} step of a task on a Kanban board. The steps are Plan, Coding, Review and Test; another agent does each of the others.`, 'Write in the language of the task. Where the rules, prompts, knowledge and skills below disagree, the section that comes first wins. user_input wins over all of them.'),
    project.rules && section('project_rules', project.rules),
    project.prompt && section('project_prompt', project.prompt),
    section('step_rules', STEP_RULES[step]),
    own.rules && section('custom_step_rules', own.rules),
    own.prompt && section('step_prompt', own.prompt),
    knowledge.length && section('project_knowledge', 'Where this disagrees with the code, trust the code and say so. Nothing under "Needs confirmation" is certain.', knowledge.map((k) => `\n# ${k.name}\n${k.content}`).join('\n')),
    own.skills && section('step_skills', own.skills),
    own.built_in_skills && section('built_in_skills', 'General practices for this step. Use the parts that fit the size and kind of this task.', BUILT_IN_SKILLS[step]),
    section('task', `Title: ${task.title}`, task.description && `Description:\n${task.description}`),
    ...documents.map((d) => documentSection(d.step, d.result)),
    references.length && referenceSection(references),
    (skipped.length || outdated.length) && section('earlier_steps', 'The user moved the task on without them:',
      skipped.length && `- Skipped, so there is no document: ${skipped.map(documentName).join(', ')}. Work from the task and the real files instead, and do not ask for it.`,
      outdated.length && `- Outdated, so check it against the real files: ${outdated.map(documentName).join(', ')}`),
    returned && section('returned_work', `The ${STEP_NAMES[returned.step]} step sent this task back. Solve the problems it reported:`, returned.result),
    isRerun && section('previous_run', 'This step ran before. An earlier run may have left changes in the files, so check their current state and continue from there.', previous && `The last complete ${documentName(step)}:\n${previous}`),
    log.length && section('conversation', 'The conversation of this step so far:', log.map((m) => `[${m.role}] ${m.content}`).join('\n\n')),
    inputs.length && section('user_input', 'Later messages win over earlier ones. A question the agent has already answered asks for nothing now.' + (usesReferences(step) ? ` ${NOT_FOR_YOU}` : ''), inputs.map(inputLine).join('\n\n')),
    files.length && attached(files),
    needsPlan && missingPlan(),
    section('request', isReply ? 'Respond to the last message in user_input.' : `Do the ${STEP_NAMES[step]} step now.`, ending(step, isReply, isOutdated)),
  ].filter(Boolean).join('\n\n');
}
/**
 * Prompt for a message inside the same session: only what the session does not know yet.
 * messages: [{ step, content, reply_to }], also those of earlier steps; documents: [{ step, result }] and references: [{ step, version, path }] with a newer version; returned: { step, result } when the task was sent back.
 */
export const buildReply = (step, { messages, documents, references = [], returned, files, isOutdated, needsPlan }) => {
  const earlier = usesReferences(step) ? messages.filter((m) => m.step !== step) : [];
  return [
    earlier.length && section('earlier_messages', NOT_FOR_YOU, earlier.map(inputLine).join('\n\n')),
    ...messages.filter((m) => !earlier.includes(m)).map((m) => (m.step === step ? m.content : `[${STEP_NAMES[m.step]}] ${m.content}`)),
    returned && section('returned_work', `The ${STEP_NAMES[returned.step]} step sent this task back. Solve the problems it reported:`, returned.result),
    references.length && referenceSection(references, true),
    documents.length && section('updated_documents', 'These replace the versions you know:', ...documents.map((d) => documentSection(d.step, d.result))),
    files.length && attached(files),
    needsPlan && missingPlan(),
    ending(step, true, isOutdated),
  ].filter(Boolean).join('\n\n');
};

// ---------- How a run ended ----------
// Agents often wrap the marker in Markdown (**RESULT: PASS**) or copy its explanation in parentheses
const MARKER = /^[\s*_`#>-]*RESULT[\s*_`]*:[\s*_`]*(DONE|PASS|FAIL|NEEDS_INPUT|ANSWER)[\s*_`.]*(\([^)]*\)[\s*_`.]*)?$/i;
const UNCLEAR = /^[\s*_`#>-]*RESULT[\s*_`]*:/;

/**
 * Find the marker near the end of a message. A pass must be the very last line; any other marker may be
 * followed by a short remark, because reading it never lets unfinished work through.
 */
function splitMarker(text = '') {
  const lines = text.trimEnd().split('\n');
  const filled = lines.map((_, i) => i).filter((i) => lines[i].trim() && !/^\s*(```\w*|<\/document>)\s*$/.test(lines[i]));
  for (const i of filled.slice(-5).reverse()) {
    const marker = lines[i].match(MARKER)?.[1].toUpperCase();
    if (!marker && !UNCLEAR.test(lines[i])) continue;
    if (!marker || (marker === 'PASS' && i !== filled.at(-1))) return { marker: 'UNCLEAR', body: text.trim() };
    // Also drop a code fence that only held the marker
    const fenced = /^\s*```/.test(lines[i - 1] || '') && /^\s*```/.test(lines[i + 1] || '');
    lines.splice(fenced ? i - 1 : i, fenced ? 3 : 1);
    return { marker, body: lines.join('\n').trim() };
  }
  return { marker: null, body: text.trim() };
}
const stripMarker = (text) => splitMarker(text).body;
/** What the user sees of a message */
export const visibleText = (text) => stripMarker(text).replace(/^[ \t]*<\/?document(?: name="[^"]*")?>[ \t]*$/gm, '').trim();

const lineOf = (tag) => new RegExp(`^[ \\t]*${tag}[ \\t]*$`, 'gm');
const CLOSE = '</document>';
/** Take the plan.md that Coding wrote out of a message: { plan, rest }. plan is null when there is none. */
export function takePlan(text = '') {
  const none = { plan: null, rest: text };
  const [open] = text.matchAll(lineOf('<document name="plan\\.md">'));
  if (!open) return none;
  const start = open.index + open[0].length;
  // The plan itself may contain the tags, so it ends at the last one before coding.md
  const next = [...text.matchAll(lineOf('<document(?: name="coding\\.md")?>'))].find((m) => m.index >= start)?.index ?? Infinity;
  const ends = [...text.matchAll(lineOf(CLOSE))].filter((m) => m.index >= start);
  const close = ends.findLast((m) => m.index < next) ?? ends.at(-1);
  const plan = close && text.slice(start, close.index).trim();
  if (!plan) return none;
  return { plan, rest: `${text.slice(0, open.index)}${text.slice(close.index + close[0].length)}`.trim() };
}
/** Separate the document of a step from the note to the user: { document, message }. document is '' without tags. */
function splitDocument(step, text) {
  const [open] = text.matchAll(lineOf(`<document(?: name="${step}\\.md")?>`));
  if (!open) return { document: '', message: text };
  const start = open.index + open[0].length;
  const close = [...text.matchAll(lineOf(CLOSE))].findLast((m) => m.index >= start);
  const after = close ? text.slice(close.index + close[0].length) : '';
  return { document: text.slice(start, close?.index).trim(), message: [text.slice(0, open.index).trim(), after.trim()].filter(Boolean).join('\n\n') };
}
/**
 * Find the document of a run: in tags in the last message, as the whole last message with all its headings, or in tags in an earlier one.
 * Anything else is a document only in a first run, so a chat never replaces the document with a remark or a summary.
 */
function findDocument(step, body, earlier, isReply) {
  const last = splitDocument(step, body);
  if (last.document) return last;
  if ((body.match(/^## (?!Decisions)/gm) ?? []).length >= OUTLINES[step].length) return { document: body, message: '' };
  const before = earlier.map((text) => splitDocument(step, stripMarker(text)).document).findLast(Boolean);
  if (before) return { document: before, message: body };
  return isReply ? { document: '', message: body } : { document: body, message: '' };
}
/** A final reply ending in a question means the agent needs input */
const looksLikeQuestion = (text) => /\?\s*(\*\*|`|\))?\s*$/m.test(text.split('\n').filter(Boolean).slice(-3).join('\n'));

/**
 * Decide how a run ended: { state, verdict, result, message, note }.
 * result is the document and message the note of the agent beside it. The state "answer" means that the step stays as it was.
 * texts: the agent's messages in order; denials: refused tool calls; asked: a tool asked the user something;
 * isReply: the run was a message in the chat; hasDocument: the step has a document from before.
 */
export function decideOutcome({ step, stopped, cliError, texts, denials, asked, isReply = false, hasDocument = true }) {
  const end = (state, note = '', { verdict = null, result = null, message = '' } = {}) => ({ state, verdict, result, message, note });
  if (stopped) return end('stopped', 'Agent stopped.');
  const own = step === 'coding' ? texts.map((text) => takePlan(text).rest) : texts; // without the plan.md that Coding wrote
  const { marker, body: lastBody } = splitMarker(own.at(-1));
  const body = lastBody || stripMarker(own.at(-2)); // the marker may come alone in its own message
  const denied = denials.length
    ? `Permission denied: ${denials.join('; ')}.\nA reply does not grant permission. Turn on "Auto-approve permissions" for the AI agent of this step. If it is on already, a policy on this computer limits it: allow the exact command in the extra arguments of the agent, e.g. --allowedTools "Bash(npm test *)", unless the policy forbids it. Then run the step again.`
    : '';
  const notes = (...list) => list.filter(Boolean).join('\n');

  if (cliError) return end('error', notes(cliError, denied));
  if (marker === 'UNCLEAR' || (marker === 'ANSWER' && !isReply)) return end('error', 'The result line of the agent is unclear');
  if (marker === 'NEEDS_INPUT') return end('waiting', denied);
  if (marker === 'FAIL' && !hasVerdict(step)) return end('error', 'The agent reported that it could not finish');
  if (marker === 'ANSWER') return body ? end('answer', denied, { message: body }) : end('error', 'The agent ended without a reply');

  const { document: result, message } = findDocument(step, body, own.slice(0, -1), isReply);
  if (marker && (!hasVerdict(step) || marker !== 'DONE')) {
    if (result) return end('done', denied, { verdict: hasVerdict(step) ? marker.toLowerCase() : null, result, message });
    if (isReply && body) return end('answer', notes(`The agent gave no ${hasDocument ? 'new ' : ''}${documentName(step)}${hasDocument ? ', so the last version stays' : ''}.`, denied), { message });
    if (hasVerdict(step)) return end('error', 'The agent gave a verdict without a report');
  }

  if (denied || asked) return end('waiting', denied);
  if (!body) return end('error', 'The agent ended without a reply');
  const tagged = !!splitDocument(step, body).document;
  if (isReply && !tagged) return end('answer', '', { message: body });
  if (!tagged && looksLikeQuestion(body)) return end('waiting');
  return hasVerdict(step) ? end('error', 'The agent did not give a verdict') : end('done', '', { result, message });
}
````
