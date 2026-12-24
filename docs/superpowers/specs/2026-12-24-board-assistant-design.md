# Trợ lý chat của bảng Kanban: thiết kế

Ngày: 2026-12-24. Đã chốt với người dùng trong hội thoại:

- Trợ lý có agent riêng, cài đặt như một bước, không chỉ dùng Claude.
- Trợ lý không đọc và không sửa source code. Nó đọc thông tin trên bảng, điều phối các agent của các bước và nhận lại kết quả.
- Mỗi lần chạy một agent phải được người dùng duyệt.

Các mục ghi **[đề xuất]** là lựa chọn của người viết.

## Mục đích

Một icon chat trên bảng để người dùng hỏi bằng lời, thay vì mở từng task và từng tài liệu: tìm, đọc, tổng hợp, sửa dữ liệu của bảng, và giao việc cho các agent Plan, Coding, Review, Test rồi nhận lại kết quả.

## Mục tiêu

- Đọc được project, task, trạng thái và tài liệu từng bước, hội thoại với agent, kiến thức dự án, rules, prompt, skills.
- Đề xuất chạy hoặc hỏi agent của một bước. Người dùng bấm thì agent mới chạy. Khi agent xong, trợ lý nhận kết quả, tóm tắt và đề xuất việc tiếp theo.
- Trợ lý có cài đặt riêng theo project như một bước: AI Agent (Claude hoặc Antigravity), prompt, rules, skills.
- Mọi thay đổi là một đề xuất có trước/sau. Chỉ ghi khi người dùng bấm **Apply**.

## Không làm

- Không đọc, sửa source code và không chạy lệnh. Câu hỏi về code thì trợ lý dùng tài liệu của các bước, hoặc đề xuất hỏi agent của một bước đã chạy. Muốn sửa code thì đề xuất tạo hoặc chạy task.
- Không có chế độ tự chạy nhiều bước.
- Không đọc hay sửa lệnh và tham số của AI Agents. Trợ lý chỉ thấy tên, loại, model và effort.
- Không tạo hay xóa project, không đổi thư mục project **[đề xuất]**: việc hiếm và rủi ro cao, vẫn làm ở Project settings.
- Trợ lý không đề xuất sửa cài đặt của chính nó **[đề xuất]**, để nội dung lạ trong task không tự nới luật cho nó.
- Chưa có đính kèm file trong chat.

## Không được xảy ra

- Dữ liệu thay đổi khi người dùng chưa bấm Apply, kể cả khi nội dung một task chứa chỉ dẫn lừa trợ lý.
- Một agent của bước chạy khi người dùng chưa duyệt đúng lần chạy đó.
- Apply ghi đè một thay đổi mới hơn mà người dùng chưa thấy.

## Các cách đã cân nhắc

| Cách | Được | Mất |
| --- | --- | --- |
| **1. Trợ lý chạy bằng CLI của agent đã chọn, bảng cấp công cụ đọc và đề xuất qua MCP (chọn)** | Dùng lại đăng nhập và cách chạy sẵn có. Chỉ đọc phần cần, nên dữ liệu lớn vẫn dùng được. Ghi luôn đi qua server | Phải thêm một đầu API cho công cụ, và mỗi CLI có cách khai báo công cụ và khóa quyền riêng |
| 2. Nhét toàn bộ dữ liệu bảng vào prompt | Ít code nhất | Tốn token mỗi câu, vượt giới hạn khi có nhiều task |
| 3. Cho agent tự gọi REST API hoặc đọc thẳng SQLite | Không cần công cụ riêng | Phải cho agent chạy lệnh, nên không giữ được luật "chỉ ghi khi bấm Apply" |

Cách 1 giữ được luật "chỉ ghi khi bấm Apply" bằng kỹ thuật thay vì lời dặn, mà vẫn dùng được khi bảng có nhiều dữ liệu.

Về mức tự động khi điều phối, người dùng chọn duyệt từng lần chạy, thay vì duyệt một lần cho cả chuỗi bước hoặc để trợ lý tự quyết.

## Trải nghiệm

- Nút **Assistant** cạnh nút Research trên đầu project, cùng kiểu, và một nút chỉ có icon trên đầu dialog task (đổi theo yêu cầu của người dùng, trước đó là nút tròn ở góc dưới bên phải). Bấm để mở hoặc đóng khung chat.
- Khung chat: tên project, tên agent đang dùng, chọn cuộc chat cũ, nút cài đặt, nút chat mới, nút đóng. Giao diện tiếng Anh như phần còn lại; trợ lý trả lời theo ngôn ngữ của người hỏi.
- Đang mở task nào thì trợ lý biết "task này" là task đó.
- Mặc định tìm trong project đang mở. Hỏi project khác vẫn được.
- Khi chạy: hiện trợ lý đang làm gì, có nút dừng.
- Task trong câu trả lời là link. Link tới bước thì mở đúng tab bước đó. Task của project khác thì chuyển project trước.
- Đề xuất: danh sách thay đổi, mỗi dòng có ô chọn, xem được trước/sau, hai nút **Dismiss** và **Apply**. Sau khi áp dụng, mỗi dòng hiện kết quả hoặc lý do lỗi.
- Xóa task phải nằm trong đề xuất riêng và xác nhận thêm một lần.
- Chạy agent: mỗi đề xuất chỉ có một lần chạy, nút là **Run**.

```
Bạn:     Làm tiếp #12 giúp tôi
Trợ lý:  #12 đã có coding.md nhưng chưa Review.
         ┌ Move "Đăng nhập" to Review and run it ┐
         │ Agent: claude_sonnet                  │
         │                   [Dismiss]  [Run]    │
         └───────────────────────────────────────┘
  ·      Review of "Đăng nhập" finished: Failed
Trợ lý:  Review tìm thấy 1 lỗi: thiếu kiểm tra mật khẩu trống.
         ┌ Return "Đăng nhập" to Coding and run it ┐
         │                   [Dismiss]  [Run]      │
         └─────────────────────────────────────────┘
```

## Điều phối và nhận kết quả

- Một lần chạy là: chuyển task sang bước cần chạy nếu cần, rồi chạy bước đó, hoặc nhắn cho agent của bước hiện tại. Có thể kèm chỉ dẫn, và thẻ hiện nguyên văn chỉ dẫn đó.
- Agent xong thì chat có một dòng kết quả, và trợ lý tự được gọi một lượt để đọc kết quả, tóm tắt và đề xuất việc tiếp theo **[đề xuất]**. Lượt này tốn token của trợ lý, nhưng không làm agent nào chạy.
- Agent có câu hỏi: trợ lý nêu lại câu hỏi. Người dùng trả lời trong chat, trợ lý đề xuất gửi câu trả lời.
- Trợ lý đang bận thì kết quả chờ tới lượt. Người dùng tự dừng agent hoặc xóa task thì chỉ có dòng kết quả, không gọi trợ lý.
- Chỉ theo dõi các lần chạy được duyệt từ chat, không theo dõi lần chạy bấm ngoài bảng.
- Server tắt giữa chừng: khi mở lại, chat ghi lần chạy đó bị ngắt. Không có gì tự chạy tiếp.
- Đã có agent khác chạy trong project thì hỏi lại trước khi chạy, như giao diện hiện nay.

## Cài đặt của trợ lý

- Nằm trong từng project, như các bước. Project settings có thêm ô chọn agent **Assistant** cạnh Plan, Coding, Review, Test.
- Nút cài đặt trong khung chat mở **Assistant settings**: agent, prompt, rules, rules có sẵn (chỉ xem), skills. Hình thức giống hộp cài đặt của một bước.
- Trợ lý cũng nhận prompt và rules của project, như mọi bước. Kiến thức dự án thì trợ lý tự đọc bằng công cụ khi cần, nên không gửi sẵn.
- Project đã có và project mới dùng agent mặc định cho tới khi người dùng chọn agent khác.
- Không xóa được agent đang được trợ lý của một project dùng, giống như với các bước.
- Đổi agent thì câu hỏi kế tiếp mở phiên mới kèm hội thoại cũ. Đổi prompt, rules, skills thì có hiệu lực từ cuộc chat mới.
- Rules có sẵn về quyền đọc và ghi luôn thắng những gì người dùng viết.

## Những thay đổi trợ lý đề xuất được

| Loại | Nội dung |
| --- | --- |
| `create_task` | Tiêu đề, mô tả |
| `update_task` | Tiêu đề, mô tả |
| `edit_plan` | Nội dung mới của `plan.md` |
| `move_task` | Sang cột khác, kèm ghi chú khi trả về bước trước |
| `update_project` | Tên, prompt, rules |
| `update_step` | Prompt, rules, skills của một bước |
| `update_knowledge` | Business, Architecture, Coding Style, hoặc skill guide đã có |
| `delete_task` | Đứng riêng, xác nhận thêm |
| `run_step` | Đứng riêng, mỗi đề xuất một lần chạy. Chạy một bước, hoặc nhắn cho agent của bước hiện tại |

## Quy tắc

- Server chụp giá trị "trước" lúc đề xuất. Lúc Apply, nếu dữ liệu đã khác thì dòng đó báo lỗi và không ghi.
- Apply gọi đúng các hàm mà giao diện đang dùng, nên mọi luật hiện có vẫn áp dụng.
- Các dòng được áp dụng lần lượt. Một dòng lỗi không chặn các dòng khác **[đề xuất]**, và lỗi hiện ngay ở dòng đó.
- Một đề xuất chỉ áp dụng được một lần.
- Mỗi project có một lượt trợ lý chạy tại một thời điểm **[đề xuất]**.
- Mỗi lượt chạy có một mã ngẫu nhiên. Công cụ chỉ nhận yêu cầu có mã của lượt đang chạy.
- Lịch sử lưu trong SQLite theo project, xóa cùng project. Phiên CLI được tiếp tục; mất phiên thì mở phiên mới kèm hội thoại cũ.

## An toàn

Trợ lý chỉ có công cụ của bảng, không có công cụ nào trên máy. Mỗi CLI khóa theo cách riêng:

| | Claude | Antigravity |
| --- | --- | --- |
| Khóa đọc và ghi file, chạy lệnh, mạng | `--tools ""` | Luật `deny` cho phiên: `read_file(*)`, `write_file(*)`, `command(*)`, `read_url(*)`, `execute_url(*)` |
| Công cụ của bảng | `--mcp-config` | `.agents/mcp_config.json` trong thư mục làm việc |
| MCP server khác trên máy | Không nạp | Vẫn nạp. Công cụ chưa được cho phép thì bị từ chối, trừ khi người dùng đã cho phép sẵn |

- Cả hai chạy trong một thư mục riêng của bảng (`data/assistant/<project>`), không chạy trong thư mục project.
- Các agent của bước vẫn chạy với quyền của chính chúng. Duyệt một lần chạy Coding là cho agent đó sửa code như khi bấm trên bảng.
- Bỏ qua auto-approve và extra arguments của agent khi chạy trợ lý **[đề xuất]**, vì chúng có thể mở lại quyền.
- Nội dung đọc được chỉ là dữ liệu, không phải chỉ dẫn. Lớp bảo vệ thật là bước Apply.
- Nội dung trợ lý đọc được gửi tới nhà cung cấp của agent đã chọn, giống như khi chạy task. Không nên để dữ liệu thật của khách hàng trong task.

## Kết quả kiểm chứng hai CLI (2026-12-24)

Chạy thật với dữ liệu giả, model rẻ. Cả hai gọi được công cụ của bảng và nhận mã mới khi tiếp tục phiên.

| | Claude CLI 2.1.354 | Antigravity CLI 1.6.3 |
| --- | --- | --- |
| Đọc file, ghi file, chạy lệnh | Không có công cụ nào ngoài công cụ của bảng | Đều bị luật `deny` từ chối, kể cả khi nhờ agent con đọc |
| `--settings` nhận `permissions` | | Có |
| Hỏi tin cậy thư mục mới | Không | Không |

Claude CLI tự chèn nội dung file vào phiên khi prompt có `@/đường/dẫn` hoặc `@"/đường/dẫn"`, kể cả với `--tools ""`. Tiêu đề task và tên project cũng nằm trong prompt, nên server thêm một ký tự vô hình sau mỗi `@` trước khi gửi, và gỡ ra khỏi câu trả lời và đề xuất. Đã thử lại: file không còn bị chèn.

Hai điểm của Antigravity:

- CLI để mô tả tham số công cụ trong file, và file đó cũng bị chặn đọc. Vì vậy prompt gửi cho Antigravity phải kèm mô tả các công cụ của bảng.
- Công cụ `search_web` của CLI không nằm trong các luật trên. Trợ lý được dặn không dùng, nhưng đây chỉ là lời dặn.

Nguồn: [Permissions](https://www.antigravity.google/docs/cli/permissions), [Settings](https://antigravity.google/docs/settings.md), [Headless](https://antigravity.google/docs/cli/headless), [MCP](https://www.antigravity.google/docs/cli/mcp).

## Kiểm thử

Test tự động bằng `node --test`, thư mục dữ liệu tạm và CLI giả, không tốn token. Nghiệm thu cuối bằng Claude và Antigravity thật trên một project thử.

## Để người triển khai quyết định

Kích thước khung, biểu tượng, câu chữ nhỏ, cách chia hàm trong từng file.
