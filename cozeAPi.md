执行工作流（流式响应）
执行已发布的工作流，响应方式为流式响应。​
接口说明​
调用 API 执行工作流时，对于支持流式输出的工作流，往往需要使用流式响应方式接收响应数据，例如实时展示工作流的输出信息、呈现打字机效果等。​
在流式响应中，服务端不会一次性发送所有数据，而是以数据流的形式逐条发送数据给客户端，数据流中包含工作流执行过程中触发的各种事件（event），直至处理完毕或处理中断。处理结束后，服务端会通过 event: Done 事件提示工作流执行完毕。各个事件的说明可参考​返回结果。​
目前支持流式响应的工作流节点包括输出节点、问答节点和开启了流式输出的结束节点。对于不包含这些节点的工作流，可以使用​执行工作流接口一次性接收响应数据。​
​
限制说明​
通过 API 方式执行工作流前，应确认此工作流已发布，执行从未发布过的工作流时会返回错误码 4200。创建并发布工作流的操作可参考​使用低代码工作流。​
调用此 API 之前，应先在扣子编程中试运行此工作流。​
如果试运行时需要关联智能体，则调用此 API 执行工作流时，也需要指定 bot_id。通常情况下，执行存在数据库节点、变量节点等节点的工作流需要关联智能体。​
执行应用中的工作流时，需要指定 app_id。​
请勿同时指定 bot_id 和 app_id，否则 API 会报错 4000，表示请求参数错误。​
此接口为同步接口，如果工作流整体或某些节点运行超时，智能体可能无法提供符合预期的回复，建议将工作流的执行时间控制在 5 分钟以内。同步执行时，工作流整体超时时间限制可参考​低代码工作流使用限制。​
工作流支持的请求大小上限为 20MB，包括输入参数以及运行期间产生的消息历史等所有相关数据。​
基础信息​
​
请求方式​
POST​
请求地址​
​
https://api.coze.cn/v1/workflow/stream_run​
​
权限​
run​
确保调用该接口使用的访问令牌开通了 run 权限，详细信息参考​鉴权方式概述。​
接口说明​
执行已发布的工作流，响应方式为流式响应。​
​
Header​
​
参数​
取值​
说明​
Authorization​
Bearer $Access_Token​
用于验证客户端身份的访问令牌。你可以在扣子编程中生成访问令牌，详细信息，参考​准备工作。​
Content-Type​
application/json​
解释请求正文的方式。​
​
​
​
Body​
​
参数​
类型​
是否必选​
说明​
workflow_id​
String ​
必选​
待执行的 Workflow ID，此工作流应已发布。​
进入 Workflow 编排页面，在页面 URL 中，workflow 参数后的数字就是 Workflow ID。例如 https://www.coze.com/work_flow?space_id=42463***&workflow_id=73505836754923***，Workflow ID 为 73505836754923***。​
parameters​
map[String]Any​
可选​
工作流开始节点的输入参数及取值，你可以在指定工作流的编排页面查看参数列表。​
如果工作流输入参数为 Image 等类型的文件，你可以传入文件 URL 或调用上传文件 API 获取 file_id 后传入 file_id。示例：​
上传文件并传入 file_id：​
单个文件示例："parameters": { "image": "{\"file_id\":\"1122334455\"}" }​
文件数组示例："parameters": { "image": [ "{\"file_id\":\"1122334455\"}" ] }。​
传入文件 URL：​
“parameters” :{"input":"请总结图片内容", "image": "https://example.com/tos-cn-i-mdko3gqilj/example.png" } ​
bot_id​
​
String ​
​
可选​
​
需要关联的智能体ID。 部分工作流执行时需要指定关联的智能体，例如存在数据库节点、变量节点等节点的工作流。​
​
​​

图片​
​
进入智能体的开发页面，开发页面 URL 中 bot 参数后的数字就是智能体ID。例如 https://www.coze.com/space/341****/bot/73428668*****，Bot ID 为 73428668*****。 ​
确保调用该接口使用的令牌开通了此智能体所在空间的权限。​
确保该智能体已发布为 API 服务。​
​
ext​
Map[String][String]​
​
可选​
用于指定一些额外的字段，以 Map[String][String] 格式传入。例如某些插件会隐式用到的经纬度等字段。​
目前仅支持以下字段：​
latitude：String 类型，表示纬度。​
longitude：String 类型，表示经度。​
user_id：String 类型，表示用户 ID。​
app_id​
String​
可选​
工作流所在的应用 ID。​
你可以通过应用的业务编排页面 URL 中获取应用 ID，也就是 URL 中 project-ide 参数后的一串字符，例如 https://www.coze.cn/space/739174157340921****/project-ide/743996105122521****/workflow/744102227704147**** 中，应用的 ID 为 743996105122521****。​
仅运行扣子应用中的工作流时，才需要设置 app_id。智能体绑定的工作流、空间资源库中的工作流无需设置 app_id。​
​
workflow_version​
​
​
String​
​
可选​
​
工作流的版本号，仅当运行的工作流属于资源库工作流时有效。未指定版本号时默认执行最新版本的工作流。​
connector_id​
String​
​
可选​
​
渠道 ID，用于配置该工作流在什么渠道执行。​
当智能体或扣子应用发布到某个渠道后，可以通过该参数指定工作流在对应的渠道执行。​
扣子编程的渠道 ID 包括：​
1024（默认值）：API 渠道。​
999：Chat SDK。​
998：WebSDK。​
10000122：扣子商店。​
10000113：微信客服。​
10000120：微信服务号。​
10000121：微信订阅号。​
10000126：抖音小程序。​
10000127：微信小程序。​
10000011：飞书。​
10000128：飞书多维表格。​
10000117：掘金。​
自定义渠道 ID。自定义渠道 ID 的获取方式如下：在扣子编程左下角单击头像，在账号设置 > 发布渠道 > 企业自定义渠道管理页面查看渠道 ID。​
不同渠道的用户数据、会话记录等相互隔离，进行数据分析统计时，不支持跨渠道数据调用。​
​
​
返回结果​
​
在流式响应中，开发者需要注意是否存在丢包现象。​
事件 ID（id）默认从 0 开始计数，以包含 event: Done 的事件为结束标志。开发者应根据 id 确认响应消息整体无丢包现象。​
Message 事件的消息 ID 默认从 0 开始计数，以包含 node_is_finish : true 的事件为结束标志。开发者应根据 node_seq_id 确认 Message 事件中每条消息均完整返回，无丢包现象。​
​
​
参数名​
参数类型​
参数描述​
id​
Integer​
此消息在接口响应中的事件 ID。以 0 为开始。​
event​
String ​
当前流式返回的数据包事件。包括以下类型：​
Message：工作流节点输出消息，例如输出节点、结束节点的输出消息。可以在 data 中查看具体的消息内容。​
Error：报错。可以在 data 中查看 error_code 和 error_message，排查问题。​
Done：结束。表示工作流执行结束，此时 data 中包含 debug URL。​
Interrupt：中断。表示工作流中断，此时 data 字段中包含具体的中断信息。​
PING：心跳信号。表示工作流执行中，消息内容为空，用于维持连接。​
data​
Object​
事件内容。各个 event 类型的事件内容格式不同。​
​
Message 事件​
Message 事件中，data 的结构如下：​
​
参数名​
参数类型​
参数描述​
content​
String ​
流式输出的消息内容。​
node_title​
String​
输出消息的节点名称，例如输出节点、结束节点。​
node_seq_id​
String​
此消息在节点中的消息 ID，从 0 开始计数，例如输出节点的第 5 条消息。​
node_is_finish​
Boolean​
当前消息是否为此节点的最后一个数据包。​
ext​
Map[String]String​
额外字段。​
usage​
Object of ​Usage​
资源使用情况，包含本次 API 调用消耗的 Token 数量等信息。​
node_id​
String​
输出消息的节点 ID。​
node_execute_uuid​
String​
节点每次执行的 ID，用于追踪和识别工作流中特定节点的单次执行情况。​
​
usage​
​
参数​
类型​
示例​
说明​
input_count​
​
​
Integer​
​
50​
​
输入内容所消耗的 Token 数，包含对话上下文、系统提示词、用户当前输入等所有输入类的 Token 消耗。​
output_count​
​
​
Integer​
​
100​
​
大模型输出的内容所消耗的 Token 数。​
​
​
token_count​
​
​
Integer​
​
150​
​
本次 API 调用消耗的 Token 总量，包括输入和输出两部分的消耗。​
​
​
​
Interrupt 事件​
Interrupt 事件中，data 的结构如下：​
​
参数名​
参数类型​
参数描述​
interrupt_data​
Object​
中断控制内容。​
interrupt_data.event_id​
String​
工作流中断事件 ID，恢复运行时应回传此字段，具体请参见​流式恢复运行工作流。​
interrupt_data.type​
Integer​
工作流中断类型，恢复运行时应回传此字段，具体请参见​流式恢复运行工作流。​
interrupt_data.required_parameters​
map<String,WorkflowParameter>​
工作流中断时需要补充的参数信息，采用键值对（key-value）结构：key为参数名称，value为该参数的值。​
​
node_title​
String​
输出消息的节点名称，例如“问答”。​
​
Error 事件​
Error 事件中，data 的结构如下：​
​
参数名​
参数类型​
参数描述​
error_code​
Integer​
调用状态码。 ​
0 表示调用成功。 ​
其他值表示调用失败。你可以通过 error_message 字段判断详细的错误原因。​
error_message​
String ​
状态信息。API 调用失败时可通过此字段查看详细错误信息。​
​
​
​
示例​
请求示例​
​
curl --location --request POST 'https://api.coze.cn/v1/workflow/stream_run' \​
--header 'Authorization: Bearer pat_fhwefweuk****' \​
--header 'Content-Type: application/json' \​
--data-raw '{​
    "workflow_id": "73664689170551*****",​
    "parameters": {​
        "user_name":"George"​
    }​
}'​
​
响应示例​
​
id: 0​
event: Message​
data: {"content":"msg","node_is_finish":false,"node_seq_id":"0","node_title":"Message"}​
​
id: 1​
event: Message​
data: {"content":"为","node_is_finish":false,"node_seq_id":"1","node_title":"Message"}​
​
id: 2​
event: Message​
data: {"content":"什么小明要带一把尺子去看电影？\n因","node_is_finish":false,"node_seq_id":"2","node_title":"Message"}​
​
id: 3​
event: Message​
data: {"content":"为他听说电影很长，怕","node_is_finish":false,"node_seq_id":"3","node_title":"Message"}​
​
id: 4​
event: Message​
data: {"content":"坐不下！","node_is_finish":true,"node_seq_id":"4","node_title":"Message"}​
​
id: 5​
event: Message​
data: {"content":"{\"output\":\"为什么小明要带一把尺子去看电影？\\n因为他听说电影很长，怕坐不下！\"}","cost":"0.00","node_is_finish":true,"node_seq_id":"0","node_title":"","token":0}​
​
id: 6​
event: Done​
data: {}​
​
​
错误码​
如果成功调用扣子编程的 API，返回信息中 code 字段为 0。如果状态码为其他值，则表示接口调用失败。此时 msg 字段中包含详细错误信息，你可以参考​错误码文档查看对应的解决方法。



流式恢复运行已中断的工作流。
接口说明
执行包含问答节点的工作流时，智能体会以指定问题向用户提问，并等待用户回答。此时工作流为中断状态，开发者需要调用此接口回答问题，并恢复运行工作流。如果用户的响应和智能体预期提取的信息不匹配，例如缺少必选的字段，或字段数据类型不一致，工作流会再次中断并追问。如果询问 3 次仍未收到符合预期的回复，则判定为工作流执行失败。
恢复运行工作流（流式响应）和恢复运行工作流 的区别如下：
如果调用执行工作流（流式响应）API，中断恢复时需要使用恢复运行工作流（流式响应） API，该 API 通过流式返回执行结果。
如果调用执行工作流 API，中断恢复时需要使用恢复运行工作流  API，该 API 支持同步运行或异步运行返回执行结果。
限制说明
最多调用此接口恢复运行 3 次，如果第三次恢复运行时智能体仍未收到符合预期的回复，则判定为工作流执行失败。
恢复运行后，index 和节点 index 都会重置。
恢复运行工作流也会产生 token 消耗，且与执行工作流（流式响应）时消耗的 token 数量相同。
基础信息
请求方式
POST
请求地址
https://api.coze.cn/v1/workflow/stream_resume

权限
run
确保调用该接口使用的访问令牌开通了 run 权限，详细信息参考鉴权方式。
接口说明
恢复运行已中断的工作流。

请求参数
Header
参数
取值
说明
Authorization
Bearer $Access_Token
用于验证客户端身份的访问令牌。你可以在扣子编程中生成访问令牌，详细信息，参考准备工作。
Content-Type
application/json
解释请求正文的方式。

Body
参数
类型
是否必选
示例
说明
workflow_id
String
必选
73505836754923***
待执行的 Workflow ID，此工作流应已发布。
进入 Workflow 编排页面，在页面 URL 中，workflow 参数后的数字就是 Workflow ID。例如 https://www.coze.com/work_flow?space_id=42463***&workflow_id=73505836754923***，Workflow ID 为 73505836754923***。
event_id
String
必选
74048319882025***
工作流执行中断事件 ID。你可以从执行工作流（流式响应）的响应信息中获得中断事件 ID。
interrupt_type
Integer
必选
2
工作流执行中断的类型，用于标识导致工作流中断的具体原因，你可以从执行工作流 的响应信息中获得中断事件的中断类型。枚举值：
6：端插件触发中断。
2：问答节点触发中断。
5：输入节点触发中断。
7：OAuth 插件触发中断。
resume_data
String
必选
杭州，2024-08-20
恢复执行时，用户对智能体指定问题的回复。
如果是问答节点导致的中断，回复中应包含问答节点中的必选参数，否则工作流会再次中断并提问。
如果要传入 Image 等类型的文件，可以调用上传文件上传文件API 获取 file_id，在调用此 API 时在 resume_data 中以序列化之后的 JSON 格式传入 file_id。例如 “resume_data” : "{\"file_id\": \"1456234***\"}"。

返回参数

在流式响应中，开发者需要注意是否存在丢包现象。
事件 ID（id）默认从 0 开始计数，以包含 event: Done 的事件为结束标志。开发者应根据 id 确认响应消息整体无丢包现象。
Message 事件的消息 ID 默认从 0 开始计数，以包含 node_is_finish : true 的事件为结束标志。开发者应根据 node_seq_id 确认 Message 事件中每条消息均完整返回，无丢包现象。

参数
类型
示例
说明
id
String
0
此消息在接口响应中的事件 ID。以 0 为开始。
event
String
Message
当前流式返回的数据包事件。包括以下类型：
Message：工作流节点输出消息，例如输出节点、结束节点的输出消息。可以在 data 中查看具体的消息内容。
Error：报错。可以在 data 中查看 error_code 和 error_message，排查问题。
Done：结束。表示工作流执行结束，此时 data 中包含。
Interrupt：中断。表示工作流中断，此时 data 字段中包含具体的中断信息。
node_seq_id
String
0
此消息在节点中的消息 ID，从 0 开始计数，例如输出节点的第 5 条消息。
node_title
String
End
输出消息的节点名称，例如输出节点、结束节点。
content
String
请问你想查看哪个城市、哪一天的天气呢
流式输出的消息内容。
node_is_finish
Boolean
true
当前消息是否为此节点的最后一个数据包。
interrupt_data
Object of Interrupt
{"data":"","event_id":"7404831988202520614/6302059919516746633","type":2}
content type为interrupt时传输，中断协议
cost
String
0
预留字段，无需关注。
error_code
Long
0
调用状态码。 
0 表示调用成功。 
其他值表示调用失败。你可以通过 error_message 字段判断详细的错误原因。
error_message
String
""
状态信息。API 调用失败时可通过此字段查看详细错误信息。
usage
Object of Usage

资源使用情况。
detail
Object of ResponseDetail
20241210152726467C48D89D6DB2****
响应详情。
code
Long
0
调用状态码。0 表示调用成功，其他值表示调用失败，你可以通过 msg 字段判断详细的错误原因。
msg
String
""
状态信息。API 调用失败时可通过此字段查看详细错误信息。
状态码为 0 时，msg 默认为空。

Interrupt
参数
类型
示例
说明
data
String
{\"content_type\":\"text\",\"content\":\"[{\\\"type\\\":\\\"string\\\",\\\"name\\\":\\\"img\\\",\\\"required\\\":true,\\\"assistType\\\":2}]\"}
中断控制内容，用于在工作流中断时传递控制信息。当工作流需要用户输入或执行特定操作时，通过此字段传递相关信息。
type
Integer
2
工作流中断类型，调用恢复运行工作流 API 恢复运行时应回传此字段。
枚举值：
6：端插件触发中断。
2：问答节点触发中断。
5：输入节点触发中断。
7：OAuth 插件触发中断。
event_id
String
740483198820252***
工作流中断事件 ID，调用恢复运行工作流 API 恢复运行时应回传此字段。
required_parameters
JSON Map
{ "img": { "required": true, "type": "image" } }
工作流中断时需要补充的参数信息，采用键值对（key-value）结构，其中 key 为输入节点对应的参数名称，value 为该参数的定义信息（包含类型、是否必填等属性）。

RequiredParameters
参数
类型
示例
说明
type
String
string
该参数的类型。
items
Object of OpenAPIParameter
{"type":"image"}
当参数类型为 array 时，该字段用于定义数组元素的子类型。
required
Boolean
true
标识输入参数是否为必填项。
true：该参数为必填项。
false：该参数为可选项。
properties
JSON Map
{ "arr_obj_num": { "required": false, "type": "number" } }
当参数类型为 object时，该字段用于定义对象类型的子参数信息，采用键值对（key-value）结构，其中 key 为子参数的名称，value 为该子参数的定义信息（包含类型、是否必填等属性）。
description
String
上传的图片。
该参数的描述信息。
default_value
String
-
该参数配置的默认值。

Usage
参数
类型
示例
说明
input_count
Integer
50
输入内容所消耗的 Token 数，包含对话上下文、系统提示词、用户当前输入等所有输入类的 Token 消耗。
output_count
Integer
100
大模型输出的内容所消耗的 Token 数。
token_count
Integer
150
本次 API 调用消耗的 Token 总量，包括输入和输出两部分的消耗。

ResponseDetail
参数
类型
示例
说明
logid
String
20241210152726467C48D89D6DB2****
本次请求的日志 ID。如果遇到异常报错场景，且反复重试仍然报错，可以根据此 logid 及错误码联系扣子团队获取帮助。详细说明可参考获取帮助和技术支持。

示例
请求示例
curl --location 'https://api.coze.cn/v1/workflow/stream_resume' \
--header 'Authorization: Bearer pat_vTG1****' \
--header 'Content-Type: application/json' \
--data '{

    "event_id":"740483727529459****/433802199567434****",

    "interrupt_type":2,

    "resume_data":"杭州，2024-08-20",

    "workflow_id":"739739507914235****"

}'
返回示例
id: 0

event: Message

data: {"content":"{\"output\":[{\"condition\":\"中到大雨\",\"humidity\":72,\"predict_date\":\"2024-08-20\",\"temp_high\":35,\"temp_low\":26,\"weather_day\":\"中到大雨\",\"wind_dir_day\":\"西风\",\"wind_dir_night\":\"西风\",\"wind_level_day\":\"3\",\"wind_level_night\":\"3\"}]}","content_type":"text","cost":"0","node_is_finish":true,"node_seq_id":"0","node_title":"End","token":386}

id: 1

event: Done

data: {}
错误码
如果成功调用扣子编程的 API，返回信息中 code 字段为 0。如果状态码为其他值，则表示接口调用失败。此时 msg 字段中包含详细错误信息，你可以参考错误码文档查看对应的解决方法。

工作流异步运行后，查看执行结果。
接口说明
调用执行工作流或恢复运行工作流 API 时，如果选择异步运行工作流，响应信息中会返回 execute_id，开发者可以通过本 API 查询指定事件的执行结果。
限制说明
本 API 的流控限制请参见 API 介绍。
工作流的输出节点的输出数据最多保存 24 小时，结束节点为 7 天。
输出节点的输出内容超过 1MB 时，无法保证返回内容的完整性。
基础信息
请求方式
GET请求地址
https://api.coze.cn/v1/workflows/:workflow_id/run_histories/:execute_id
权限
listRunHistory
确保调用该接口使用的访问令牌开通了 listRunHistory 权限，详细信息参考鉴权方式。
接口说明
工作流异步运行后，查看执行结果。

请求参数
Header
参数
取值
说明
Authorization
Bearer $Access_Token
用于验证客户端身份的访问令牌。你可以在扣子编程中生成访问令牌，详细信息，参考准备工作。
Content-Type
application/json
解释请求正文的方式。

Path
参数
类型
是否必选
示例
说明
workflow_id
String
可选
73505836754923***
待执行的 Workflow ID，此工作流应已发布。
进入 Workflow 编排页面，在页面 URL 中，workflow 参数后的数字就是 Workflow ID。例如 https://www.coze.com/work_flow?space_id=42463***&workflow_id=73505836754923***，Workflow ID 为 73505836754923***。
execute_id
String
可选
743104097880585****
工作流执行 ID。调用接口执行工作流，如果选择异步执行工作流，响应信息中会返回 execute_id。

返回参数
参数
类型
示例
说明
code
Long
0
调用状态码。0 表示调用成功，其他值表示调用失败，你可以通过 msg 字段判断详细的错误原因。
msg
String
""
状态信息。API 调用失败时可通过此字段查看详细错误信息。
状态码为 0 时，msg 默认为空。
data
Array of WorkflowExecuteHistory
\
异步工作流的执行结果。
每次只能查询一个异步事件的执行结果，所以此数组只有一个对象。
detail
Object of ResponseDetail
{"logid":"20241210152726467C48D89D6DB2****"}
本次请求的执行详情。

WorkflowExecuteHistory
参数
类型
示例
说明
execute_id
String
743104097880585****
工作流执行 ID。
execute_status
String
Success
执行状态。
Success：执行成功。
Running：执行中。
Fail：执行失败。
bot_id
String
75049216555930****
执行工作流时指定的 Agent ID。返回 0 表示未指定智能体 ID。
connector_id
String
1024
智能体的发布渠道 ID，默认仅显示 Agent as API 渠道，渠道 ID 为 1024。
connector_uid
String
123
用户 UID，执行工作流时通过 ext 字段指定的 user_id。如果未指定，则返回 Token 申请人的扣子用户 UID。
run_mode
Integer
0
工作流的运行方式：
0：同步运行。
1：流式运行。
2：异步运行。
output
String
{\"Output\":\"{\\\"content_type\\\":1,\\\"data\\\":\\\"来找姐姐有什么事呀\\\",\\\"original_result\\\":null,\\\"type_for_model\\\":2}\"}
工作流的输出，通常为 JSON 序列化字符串，也有可能是非 JSON 结构的字符串。
工作流输出的内容包括：
输出节点的输出。
结束节点的输出。在扣子编程代码中，结束节点的输出是通过键（key）Output 来标识。
工作流输出的结构如下所示：
{
  "Output": "结束节点的输出内容",
  "输出节点_1": "输出节点_1的输出内容",
  "输出节点_2": "输出节点_2的输出内容"
}

create_time
Long
1730174063
工作流运行开始时间，Unixtime 时间戳格式，单位为秒。
update_time
Long
1730174063
工作流的恢复运行时间，Unixtime 时间戳格式，单位为秒。
node_execute_status
JSON Map
\
输出节点的运行情况。字段的格式为：key:node_status,value:map[node_title]*nodeExecuteStatus{}。
key为节点的名称，如果节点运行了多次，则会随机生成节点名称。
当输出节点的输出内容超过 1MB 时，调用本 API 会导致返回内容不完整，建议通过查询工作流节点的输出 API 逐一查询各节点的输出内容。

error_code
String
""
执行失败调用状态码。0 表示调用成功。其他值表示调用失败。你可以通过 error_message 字段判断详细的错误原因。
debug_url
String
https://www.coze.cn/work_flow?execute_id=743104097880585****&space_id=730976060439760****&workflow_id=742963539464539****
工作流试运行调试页面。访问此页面可查看每个工作流节点的运行结果、输入输出等信息。
debug_url 的访问有效期为 7 天，过期后将无法访问。

usage
Object of Usage
{"input_count":50,"token_count":150,"output_count":100}
本次 API 调用消耗的 Token 数量。
此处大模型返回的消耗 Token 仅供参考，以火山引擎账单实际为准。
is_output_trimmed
Boolean
false
标识工作流的输出内容是否因过大而不完整。
true：输出内容因过大被截断。
false：输出内容完整。
logid
String
20241210152726467C48D89D6DB2****
本次请求的日志 ID。如果遇到异常报错场景，且反复重试仍然报错，可以根据此 logid 及错误码联系扣子团队获取帮助。详细说明可参考获取帮助和技术支持。
error_message
String
""
状态信息。API 调用失败时可通过此字段查看详细错误信息。
interrupt_data
Object of Interrupt
{"data":"{\"content_type\":\"text\",\"content\":\"请输入您的姓名\"}","type":2,"event_id":"740483198820252***","required_parameters":{"name":{"type":"string","required":true}}}
中断事件的详细信息，包含中断控制内容、中断类型和事件 ID 等信息。

NodeExecuteStatus
参数
类型
示例
说明
node_id
String
node_123
工作流中的节点 ID。
is_finish
Boolean
true
工作流中的节点是否已经运行结束。
loop_index
Long
2
当前节点在循环节点中的循环次数。
第一次循环时值为 0。
仅当节点为循环节点，且未嵌套子工作流时，才会返回该参数。

batch_index
Long
3
当前节点在批处理节点中的执行次数。
第一次执行时值为 0。
仅当节点为批处理节点，且未嵌套子工作流时，才会返回该参数。

update_time
Long
1730174063
工作流上次运行的时间，采用 Unix 时间戳格式，单位为秒。
sub_execute_id
String
743104097880585****
子工作流执行的 ID。
node_execute_uuid
String
78923456777*****
节点每次执行的 ID，用于追踪和识别工作流中特定节点的单次执行情况。

Usage
参数
类型
示例
说明
input_count
Integer
50
输入内容所消耗的 Token 数，包含对话上下文、系统提示词、用户当前输入等所有输入类的 Token 消耗。
output_count
Integer
100
大模型输出的内容所消耗的 Token 数。
token_count
Integer
150
本次 API 调用消耗的 Token 总量，包括输入和输出两部分的消耗。

Interrupt
参数
类型
示例
说明
data
String
{\"content_type\":\"text\",\"content\":\"[{\\\"type\\\":\\\"string\\\",\\\"name\\\":\\\"img\\\",\\\"required\\\":true,\\\"assistType\\\":2}]\"}
中断控制内容，用于在工作流中断时传递控制信息。当工作流需要用户输入或执行特定操作时，通过此字段传递相关信息。
type
Integer
2
工作流中断类型，调用恢复运行工作流 API 恢复运行时应回传此字段。
枚举值：
6：端插件触发中断。
2：问答节点触发中断。
5：输入节点触发中断。
7：OAuth 插件触发中断。
event_id
String
740483198820252***
工作流中断事件 ID，调用恢复运行工作流 API 恢复运行时应回传此字段。
required_parameters
JSON Map
{ "img": { "required": true, "type": "image" } }
工作流中断时需要补充的参数信息，采用键值对（key-value）结构，其中 key 为输入节点对应的参数名称，value 为该参数的定义信息（包含类型、是否必填等属性）。

RequiredParameters
参数
类型
示例
说明
type
String
string
该参数的类型。
items
Object of OpenAPIParameter
{"type":"image"}
当参数类型为 array 时，该字段用于定义数组元素的子类型。
required
Boolean
true
标识输入参数是否为必填项。
true：该参数为必填项。
false：该参数为可选项。
properties
JSON Map
{ "arr_obj_num": { "required": false, "type": "number" } }
当参数类型为 object时，该字段用于定义对象类型的子参数信息，采用键值对（key-value）结构，其中 key 为子参数的名称，value 为该子参数的定义信息（包含类型、是否必填等属性）。
description
String
上传的图片。
该参数的描述信息。
default_value
String
-
该参数配置的默认值。

ResponseDetail
参数
类型
示例
说明
logid
String
20241210152726467C48D89D6DB2****
本次请求的日志 ID。如果遇到异常报错场景，且反复重试仍然报错，可以根据此 logid 及错误码联系扣子团队获取帮助。详细说明可参考获取帮助和技术支持。

示例
请求示例
curl --location --request GET 'https://api.coze.cn/v1/workflows/742963539464539****/run_histories/743104097880585****' \
--header 'Authorization: Bearer pat_xitq9LWlowpX3qGCih1lwpAdzvXNqgmpfhpV28HLWFypY37xR5Uaj2GioN****' \
--header 'Content-Type: application/json'

返回示例
{
  "detail": {
    "logid": "20241029152003BC531DC784F1897B****"
  },
  "code": 0,
  "msg": "",
  "data": [
    {
      "update_time": 1730174065,
      "usage": {
        "input_count": 50,
        "token_count": 150,
        "output_count": 100
      },
      "output": "{\"Output\":\"{\\\"content_type\\\":1,\\\"data\\\":\\\"来找姐姐有什么事呀\\\",\\\"original_result\\\":null,\\\"type_for_model\\\":2}\"}",
      "bot_id": "742963486232569****",
      "token": "0",
      "execute_status": "Success",
      "connector_uid": "223687073464****",
      "run_mode": 0,
      "connector_id": "1024",
      "logid": "20241029115423ED85C3401395715F726E",
      "debug_url": "https://www.coze.cn/work_flow?execute_id=743104097880585****&space_id=730976060439760****&workflow_id=742963539464539****",
      "error_code": "",
      "error_message": "",
      "execute_id": "743104097880585****",
      "create_time": 1730174063
    }
  ]
}
错误码
如果成功调用扣子编程的 API，返回信息中 code 字段为 0。如果状态码为其他值，则表示接口调用失败。此时 

查询指定工作空间中的工作流列表及其基本信息。
你可以查询某个工作空间中的所有工作流或对话流、某个应用关联的工作流或对话流。
基础信息
请求方式
GET
请求地址
https://api.coze.cn/v1/workflows

权限
listWorkflow
确保调用该接口使用的访问令牌开通了 listWorkflow 权限，详细信息参考鉴权方式。
接口说明
查询指定工作空间中的工作流列表及其基本信息。


请求参数
Header
参数
取值
说明
Authorization
Bearer $Access_Token
用于验证客户端身份的访问令牌。你可以在扣子编程中生成访问令牌，详细信息，参考准备工作。
Content-Type
application/json
解释请求正文的方式。

Query
参数
类型
是否必选
示例
说明
workspace_id
String
必选
736163827687053****
工作空间 ID，用于指定要查询的工作空间。
进入指定空间，空间页面 URL 中 w 参数后的数字就是 工作空间 ID。例如https://code.coze.cn/w/75814654762959***/projects，工作空间 ID 为 75814654762959***。
page_num
Integer
必选
1
查询结果分页展示时，此参数用于设置查看的页码。最小值为 1。
page_size
Integer
可选
20
查询结果分页展示时，此参数用于设置每页返回的数据量。取值范围为 1 ~ 30，默认为 10。
workflow_mode
String
可选
workflow
工作流类型，默认为空，即查询所有工作流类型。枚举值：
workflow：工作流。
chatflow：对话流。
app_id
String
可选
744208683**
扣子应用 ID，用于查询指定应用关联的工作流。默认为空，即不指定应用。
进入应用开发界面，开发页面 URL 中的 project-ide 参数后的数字就是 AppID，例如https://www.coze.cn/space/74421656*****/project-ide/744208683** ，扣子应用 ID 为744208683**。
publish_status
String
可选
all
工作流的发布状态，用于筛选不同发布状态的版本。枚举值：
all ：所有状态。
published_online ：（默认值）已发布的正式版。
unpublished_draft ：草稿状态。


返回参数

参数
类型
示例
说明
data
Object of OpenAPIWorkflowList
{"items":[{"app_id":"744208683**","creator":{"id":"2478774393***","name":"user41833***"},"icon_url":"https://example.com/icon/workflow_123.png","created_at":"1700000000","updated_at":"1701234567","description":"工作流测试","workflow_id":"73505836754923***","workflow_name":"workflow_example"}],"has_more":false}
工作流列表及其详细信息。
code
Long
0
调用状态码。0 表示调用成功，其他值表示调用失败，你可以通过 msg 字段判断详细的错误原因。
msg
String
""
状态信息。API 调用失败时可通过此字段查看详细错误信息。
状态码为 0 时，msg 默认为空。
detail
Object of ResponseDetail
{"logid":"20241210152726467C48D89D6DB2****"}
包含请求的详细信息的对象，主要用于记录请求的日志 ID 以便于排查问题。

OpenAPIWorkflowList
参数
类型
示例
说明
items
Array of OpenAPIWorkflowBasic
[{"app_id":"744208683**","creator":{"id":"2478774393***","name":"user41833***"},"icon_url":"https://example.com/icon/workflow_123.png","created_at":"1700000000","updated_at":"1701234567","description":"工作流测试","workflow_id":"73505836754923***","workflow_name":"workflow_example"}]
工作流的基础信息。
has_more
Boolean
false
标识当前返回的工作流列表是否还有更多数据未返回。
true ：还有更多未返回的回调应用。
false：已返回所有数据。

OpenAPIWorkflowBasic
参数
类型
示例
说明
app_id
String
744208683**
工作流关联的应用 ID。若工作流未关联任何应用，则该字段值为 0。creator
Object of OpenAPIUserInfo
{"id":"2478774393***","name":"user41833***"}
工作流创建者的信息，包含创建者的用户 ID 和用户名。icon_url
String
https://example.com/icon/workflow_123.png
工作流图标的 URL 地址。
created_at
String
1752060786
工作流的创建时间，以 Unix 时间戳表示，单位为秒。updated_at
String
1752060827
工作流的最后更新时间，以 Unix 时间戳表示，单位为秒。description
String
生成音乐的工作流
工作流的描述。
workflow_id
String
73505836754923***
工作流 ID。
workflow_name
String
workflow_example
工作流名称。

OpenAPIUserInfo
参数
类型
示例
说明
id
String
2478774393***
工作流创建者的扣子用户 UID。
name
String
user41833***
工作流创建者的扣子用户名。

ResponseDetail
参数
类型
示例
说明
logid
String
20241210152726467C48D89D6DB2****
本次请求的日志 ID。如果遇到异常报错场景，且反复重试仍然报错，可以根据此 logid 及错误码联系扣子团队获取帮助。详细说明可参考获取帮助和技术支持。



示例
请求示例
curl --location --request GET 'https://api.coze.cn/v1/workflows?page_num=1&workspace_id=74496******2844844' \
--header 'authorization: Bearer pat_hBHquB***' \
--header 'Content-Type: application/json'

返回示例
{
  "data": {
    "has_more": true,
    "items": [
      {
        "updated_at": "1752060827",
        "workflow_id": "7524966*******",
        "description": "Description",
        "app_id": "0",
        "created_at": "1752060786",
        "icon_url": "https://tosv.****/workflow.png",
        "creator": {
          "id": "26150****",
          "name": "alan"
        },
        "workflow_name": "workflow_Name"
      }
    ]
  },
  "code": 0,
  "msg": "",
  "detail": {
    "logid": "20250716215828******"
  }
}
错误码
如果成功调用扣子编程的 API，返回信息中 code 字段为 0。如果状态码为其他值，则表示接口调用失败。此时 msg 字段中包含详细错误信息，你可以参考错误码文档查看对应的解决方法。
